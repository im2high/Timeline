from uuid import uuid4

from fastapi.testclient import TestClient

from main import app


def register(client):
    username = f"user-{uuid4().hex[:10]}"
    payload = {"username": username, "email": f"{username}@example.test", "password": "plot-weaver-2173"}
    response = client.post("/api/auth/register", json=payload)
    assert response.status_code == 201
    assert "HttpOnly" in response.headers["set-cookie"]
    return payload


def world(client, title="Архипелаг"):
    response = client.post("/api/universes/", json={"title": title})
    assert response.status_code == 200
    assert response.json()["title"] == title.strip()
    return response.json()["id"]


def character(client, universe_id, name):
    response = client.post("/api/characters/", json={"universe_id": universe_id, "name": name})
    assert response.status_code == 200
    return response.json()["id"]


def test_register_login_logout(client):
    assert client.get("/api/universes/").status_code == 401
    payload = register(client)
    assert client.post("/api/auth/register", json=payload).status_code == 409
    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/auth/me").status_code == 401
    login = {"username": payload["username"], "password": payload["password"]}
    assert client.post("/api/auth/login", json={**login, "password": "wrong-password"}).status_code == 401
    assert client.post("/api/auth/login", json=login).status_code == 200


def test_owner_isolation_and_origin(client):
    register(client)
    universe_id = world(client)
    item = character(client, universe_id, "Лира")
    assert client.post("/api/universes/", json={"title": "Запрос"}, headers={"Origin": "https://other.example"}).status_code == 403
    with TestClient(app) as stranger:
        register(stranger)
        assert stranger.get("/api/universes/").json() == []
        assert stranger.get(f"/api/universes/{universe_id}/workspace").status_code == 404
        assert stranger.put(f"/api/characters/{item}", json={"name": "Другое имя"}).status_code == 404
        assert stranger.delete(f"/api/universes/{universe_id}").status_code == 404


def test_timeline_order_cache_and_edit(client):
    register(client)
    universe_id = world(client, " Карта мира ")
    url = f"/api/universes/{universe_id}/workspace"
    response = client.get(url)
    tag = response.headers["etag"]
    assert client.get(url, headers={"If-None-Match": tag}).status_code == 304
    for title, day in [("Без даты", None), ("Позже", "2170-01-01"), ("Раньше", "2100-01-01")]:
        assert client.post("/api/events/", json={"universe_id": universe_id, "title": title, "event_date": day}).status_code == 200
    response = client.get(url, headers={"If-None-Match": tag})
    assert response.status_code == 200
    event_list = response.json()["events"]
    assert [row["title"] for row in event_list] == ["Раньше", "Позже", "Без даты"]
    event_id = event_list[2]["id"]
    assert client.put(f"/api/events/{event_id}", json={"title": "Датировано", "event_date": "2001-01-01"}).status_code == 200
    assert client.get(url).json()["events"][0]["title"] == "Датировано"
    assert client.post("/api/events/", json={"universe_id": universe_id, "title": "  "}).status_code == 422


def test_character_relation_validation_and_cascade(client):
    register(client)
    universe_id = world(client)
    other_world = world(client, "Чужая для узлов")
    source = character(client, universe_id, "Лира")
    target = character(client, universe_id, "Мира")
    outsider = character(client, other_world, "Рен")
    relation = {
        "universe_id": universe_id, "source_type": "character", "source_id": source,
        "target_type": "character", "target_id": target, "relation_type": "Союзники",
    }
    assert client.post("/api/relations/", json={**relation, "target_id": source}).status_code == 422
    assert client.post("/api/relations/", json={**relation, "target_id": outsider}).status_code == 422
    created = client.post("/api/relations/", json=relation)
    assert created.status_code == 201
    assert client.post("/api/relations/", json={**relation, "relation_type": "СОЮЗНИКИ"}).status_code == 409
    relation_id = created.json()["id"]
    assert client.put(f"/api/relations/{relation_id}", json={**relation, "relation_type": "Команда"}).status_code == 200
    assert client.delete(f"/api/characters/{source}").status_code == 204
    assert client.get(f"/api/universes/{universe_id}/relations/").json() == []
    assert client.delete(f"/api/universes/{universe_id}").status_code == 204
    assert client.get(f"/api/universes/{universe_id}/characters/").status_code == 404


def test_demo_feedback_and_service_status(client):
    register(client)
    response = client.post("/api/demo")
    assert response.status_code == 201
    universe_id = response.json()["id"]
    assert client.get(f"/universe/{universe_id}/relations").status_code == 200
    assert client.get("/api/activity").json() == {"universes":1, "characters":4, "events":4, "relations":6, "feedback":0}
    assert client.post("/api/feedback", json={"message": "Нужен поиск персонажей"}).status_code == 201
    assert client.get("/api/feedback").json()[0]["message"] == "Нужен поиск персонажей"
    assert client.get("/api/activity").json()["feedback"] == 1
    assert client.get("/healthz").json() == {"status":"ok"}
    assert client.get("/readyz").json() == {"status":"ready"}
    assert client.get("/metrics").json()["requests"] > 0
    assert "/api/relations/" in client.get("/openapi.json").json()["paths"]


def test_password_hash():
    from auth import password_digest, verify_password

    password = "sample-password"
    salt = "0123456789abcdef" * 2
    stored = f"{salt}${password_digest(password, salt)}"
    assert verify_password(password, stored)
    assert not verify_password("another-password", stored)
    assert not verify_password(password, "bad-salt$bad-digest")
