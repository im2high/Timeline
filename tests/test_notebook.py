"""Cover timeline editing, graph layout and the explicit publication boundary."""
from base64 import b64decode

from fastapi.testclient import TestClient

from main import app
from test_api import character, register, world


SMALL_WEBP = "UklGRjIAAABXRUJQVlA4ICYAAACQAQCdASoBAAEAAUAmJQBOl0AAcwAA/vKpf4oBSOHO/it9QMegAA=="


def event(client, universe_id, **changes):
    res = client.post("/api/events/", json={"universe_id": universe_id, "title":"Эпизод", **changes})
    assert res.status_code == 200, res.text
    return res.json()


def relation(client, universe_id, source, target, **dates):
    return client.post("/api/relations/", json={
        "universe_id":universe_id, "source_type":"character", "source_id":source,
        "target_type":"character", "target_id":target, "relation_type":"Союзники", **dates,
    })


def test_story_order_lanes_and_ownership(client):
    register(client)
    universe_id = world(client)
    other = world(client, "Другая вселенная")
    track_url = f"/api/universes/{universe_id}/plotlines"
    track = client.post(track_url, json={"title":"Ранние годы","kind":"era"}).json()["id"]
    assert client.post(track_url, json={"title":"РАННИЕ ГОДЫ","kind":"era"}).status_code == 409
    assert client.put(f"/api/plotlines/{track}", json={"title":"Эпоха открытий","kind":"era"}).status_code == 200

    initial = event(client, universe_id, title="Первое", event_date="2110-01-01", end_date="2110-12-01")
    anchored = event(client, universe_id, title="Затем", after_event_id=initial["id"],
                     date_label="После экспедиции", plotline_ids=[track], author_notes="Черновик", place="Порт")
    next_event = event(client, universe_id, title="Следующее", event_date="2112-01-01")
    url = f"/api/universes/{universe_id}/workspace"
    assert [e["id"] for e in client.get(url).json()["events"]] == [initial["id"], anchored["id"], next_event["id"]]
    assert client.put(f'/api/events/{initial["id"]}', json={"title":"Цикл","after_event_id":anchored["id"],"end_date":None}).status_code == 422
    assert client.post("/api/events/", json={"universe_id":other,"title":"Чужая дорожка","plotline_ids":[track]}).status_code == 422
    assert client.post("/api/events/", json={"universe_id":other,"title":"Чужое событие","after_event_id":initial["id"]}).status_code == 422
    assert client.post("/api/events/", json={
        "universe_id":universe_id,"title":"Неверный период","event_date":"2112-01-01","end_date":"2110-01-01",
    }).status_code == 422

    assert client.delete(f'/api/events/{initial["id"]}').status_code == 204
    assert client.delete(f"/api/plotlines/{track}").status_code == 204
    remaining = {entry["id"]: entry for entry in client.get(url).json()["events"]}
    assert remaining[anchored["id"]]["after_event_id"] is None
    assert remaining[anchored["id"]]["plotline_ids"] == []
    assert remaining[anchored["id"]]["author_notes"] == "Черновик"
    assert client.get(f'/universe/{universe_id}/event/{anchored["id"]}').status_code == 200


def test_relationship_periods_and_layout(client):
    register(client)
    universe_id = world(client)
    source = character(client, universe_id, "Мира")
    target = character(client, universe_id, "Лира")
    another_world = world(client, "Другая")
    outsider = character(client, another_world, "Рен")
    assert relation(client, universe_id, source, target, starts_on="2101-01-01", ends_on="2100-01-01").status_code == 422
    assert relation(client, universe_id, source, target, starts_on="2100-01-01", ends_on="2100-12-31").status_code == 201
    assert relation(client, universe_id, source, target, starts_on="2100-12-31").status_code == 409
    assert relation(client, universe_id, source, target, starts_on="2101-01-01").status_code == 201

    url = f"/api/universes/{universe_id}/graph-layout/characters"
    point = {"node_type":"character","node_id":source,"x":0.25,"y":0.75}
    assert client.put(url, json={**point,"node_id":outsider}).status_code == 422
    assert client.put(url, json={**point,"x":2}).status_code == 422
    assert client.put(url, json=point).status_code == 204
    workspace = f"/api/universes/{universe_id}/workspace"
    assert client.get(workspace).json()["layouts"]["characters"][f"character:{source}"] == {"x":0.25,"y":0.75}
    with TestClient(app) as stranger:
        register(stranger)
        assert stranger.put(url, json=point).status_code == 404
    assert client.delete(url).status_code == 204
    assert client.get(workspace).json()["layouts"]["characters"] == {}


def test_selected_read_only_snapshots_and_revocation(client):
    register(client)
    universe_id = world(client)
    first = event(client, universe_id, title="Можно читать", author_notes="Не публиковать", place="Порт")
    second = event(client, universe_id, title="Скрытый эпизод")
    source = character(client, universe_id, "Мира")
    target = character(client, universe_id, "Лира")
    edge = relation(client, universe_id, source, target, starts_on="2100-01-01", ends_on="2101-01-01").json()["id"]
    url = f"/api/universes/{universe_id}/shares"
    payload = {"view":"timeline","title":"Отрывок","event_ids":[first["id"]]}
    share = client.post(url, json=payload).json()
    graph_payload = {"view":"relations","title":"Связи","character_ids":[source], "relation_ids":[edge]}
    assert client.post(url, json=graph_payload).status_code == 422
    graph_payload["character_ids"].append(target)
    assert client.post(url, json={**graph_payload,"as_of":"2099-01-01"}).status_code == 422
    graph = client.post(url, json={**graph_payload,"as_of":"2101-01-01"}).json()
    assert client.put(f'/api/events/{first["id"]}', json={"title":"Изменение в редакторе"}).status_code == 200

    with TestClient(app) as reader:
        public_url = f'/api/share/{share["token"]}'
        snapshot = reader.get(public_url)
        assert snapshot.status_code == 200
        assert snapshot.headers["cache-control"] == "no-store"
        assert "noindex" in snapshot.headers["x-robots-tag"]
        assert snapshot.json()["events"][0]["title"] == "Можно читать"
        assert [row["id"] for row in snapshot.json()["events"]] == [first["id"]]
        assert "author_notes" not in snapshot.json()["events"][0]
        assert "Скрытый эпизод" not in snapshot.text
        assert reader.get(f'/share/{share["token"]}').status_code == 200
        assert reader.get(f'/api/share/{graph["token"]}').json()["relations"][0]["id"] == edge
        assert reader.put(f'/api/events/{second["id"]}', json={"title":"Нет доступа"}).status_code == 401
        assert client.delete(f'/api/shares/{share["id"]}').status_code == 204
        assert reader.get(public_url).status_code == 404
    assert [row["id"] for row in client.get(url).json()] == [graph["id"]]


def test_portrait_is_private_and_replaceable(client):
    register(client)
    universe_id = world(client)
    person_id = character(client, universe_id, "Лира")
    url = f"/api/characters/{person_id}/portrait"
    # A small WebP fixture, supplied as a normal upload from the browser.
    image = SMALL_WEBP
    assert int.from_bytes(b64decode(image)[4:8], "little") == len(b64decode(image)) - 8
    assert client.put(url, json={"content":"A" * 32}).status_code == 422
    assert client.put(url, json={"content":image}).status_code == 204
    assert client.get(url).headers["content-type"] == "image/webp"
    assert client.get(url).content == b64decode(image)
    assert client.get(f"/api/universes/{universe_id}/workspace").json()["portrait_ids"] == [person_id]
    with TestClient(app) as outsider:
        register(outsider)
        assert outsider.get(url).status_code == 404
    assert client.delete(url).status_code == 204
    assert client.get(url).status_code == 404


def test_universe_settings_save_cover_and_default_view_together(client):
    register(client)
    world_id = world(client, "Изначальное название")
    url = f"/api/universes/{world_id}"
    assert client.get(f"/universe/{world_id}/settings").status_code == 200
    original = client.get(url).json()
    assert original["default_view"] == "timeline" and original["has_cover"] is False
    assert client.get(f"{url}/cover").status_code == 404

    payload = {"title":"Атлас", "description":"Рабочая вселенная", "default_view":"relations",
               "cover_content":SMALL_WEBP}
    assert client.put(url, json={**payload, "cover_content":"A" * 32}).status_code == 422
    assert client.get(url).json() == original
    result = client.put(url, json=payload)
    assert result.status_code == 200, result.text
    assert result.json() == {"id":world_id, "title":"Атлас", "description":"Рабочая вселенная",
                             "default_view":"relations", "has_cover":True}
    cover = client.get(f"{url}/cover")
    assert cover.headers["content-type"] == "image/webp" and cover.content == b64decode(SMALL_WEBP)
    assert client.get("/api/universes/").json()[0]["has_cover"] is True
    assert client.get(f"{url}/workspace").json()["universe"]["default_view"] == "relations"
    with TestClient(app) as other:
        register(other)
        assert other.get(f"{url}/cover").status_code == 404
        assert other.put(url, json=payload).status_code == 404

    older_client = client.put(url, json={"title":"Атлас, новая редакция"}).json()
    assert older_client["default_view"] == "relations" and older_client["has_cover"] is True
    removed = client.put(url, json={"title":"Атлас", "cover_content":None}).json()
    assert removed["has_cover"] is False and client.get(f"{url}/cover").status_code == 404
