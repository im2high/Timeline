"""Measure reads of 1,000 events on a locally running Timeline test instance."""
import argparse
import json
import statistics
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from time import perf_counter
from uuid import uuid4

import httpx


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8080)
    args = parser.parse_args()
    base = f"http://127.0.0.1:{args.port}"
    username = "load-" + uuid4().hex[:10]
    with httpx.Client(base_url=base, timeout=20) as client:
        client.post("/api/auth/register", json={
            "username": username, "email": f"{username}@example.test", "password": "load-only-2173",
        }).raise_for_status()
        world = client.post("/api/universes/", json={"title": "Нагрузочная проверка"}).raise_for_status().json()
        world_id = world["id"]
        url = f"/api/universes/{world_id}/workspace"
        for number in range(1000):
            client.post("/api/events/", json={
                "universe_id": world_id, "title": f"Событие {number + 1}",
                "event_type": "Проверка",
                "event_date": (date(2100, 1, 1) + timedelta(days=number)).isoformat(),
            }).raise_for_status()

        first = client.get(url).raise_for_status()
        assert len(first.json()["events"]) == 1000
        tag = first.headers["etag"]
        assert client.get(url, headers={"If-None-Match": tag}).status_code == 304

        def read(_):
            start = perf_counter()
            response = client.get(url)
            latency = (perf_counter() - start) * 1000
            assert len(response.raise_for_status().json()["events"]) == 1000
            return latency

        with ThreadPoolExecutor(max_workers=8) as pool:
            times = sorted(pool.map(read, range(64)))
        result = {
            "events": 1000, "requests": len(times), "workers": 8, "failed": 0,
            "median_ms": round(statistics.median(times), 1), "p95_ms": round(times[60], 1),
            "warm_status": first.status_code, "conditional_status": 304,
            "response_bytes": len(first.content),
        }
        client.delete(f"/api/universes/{world_id}").raise_for_status()
        client.post("/api/auth/logout").raise_for_status()
        print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
