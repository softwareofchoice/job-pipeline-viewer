"""Endpoints against a fake Athena that answers by which table a query reads."""
import pytest
from fastapi.testclient import TestClient

from viewer_api.main import create_app, list_changes

KEY = "lever:spotify:abc-123"


class FakeAthena:
    def __init__(self):
        self.sql = []

    def query(self, sql):
        self.sql.append(sql)
        s = " ".join(sql.split())
        if s == "select max(dt) as dt from top_matches":
            return [{"dt": "2026-11-27"}]
        if "from posting_scores group by dt" in s:
            return [{"dt": "2026-11-26", "current_postings": 10, "matches": 2},
                    {"dt": "2026-11-27", "current_postings": 11, "matches": 3}]
        if s.startswith("select dt, posting_key from top_matches"):
            return [{"dt": "2026-11-26", "posting_key": "a"}, {"dt": "2026-11-26", "posting_key": "b"},
                    {"dt": "2026-11-27", "posting_key": "b"}, {"dt": "2026-11-27", "posting_key": "c"}]
        if "from board_health b" in s:
            return [{"source": "lever", "company_slug": "spotify", "status": "healthy"}]
        if "with prev as" in s:
            return [{"rank": 1, "posting_key": KEY, "score": 80.0}]
        if "from posting_scores where dt" in s:
            return [{"posting_key": KEY, "score": 80.0}] if KEY in s else []
        if "from posting_features" in s:
            return [{"skills_required": ["sql"]}] if KEY in s else []
        if "from postings_history where dt" in s and "posting_key" in s:
            return [{"version_number": 1, "title": "Data Engineer"}] if KEY in s else []
        if "from posting_scores s left join top_matches" in s:
            return [{"dt": "2026-11-27", "score": 80.0, "rank": 1}]
        if "with h as" in s:
            return [{"day": "2026-11-26", "opened": 10, "closed": 0}]
        raise AssertionError(f"unexpected query: {s}")


@pytest.fixture
def fake():
    return FakeAthena()


@pytest.fixture
def client(fake):
    return TestClient(create_app(client=fake, latest_dt_ttl=600))


def test_matches_defaults_to_latest_dt_and_is_cached(client, fake):
    r = client.get("/api/matches")
    assert r.status_code == 200
    assert r.json()["dt"] == "2026-11-27"
    assert "where m.dt = '2026-11-27'" in fake.sql[-1]
    n = len(fake.sql)
    client.get("/api/matches")
    assert len(fake.sql) == n  # second call: no Athena query at all


def test_matches_for_an_older_dt(client, fake):
    r = client.get("/api/matches", params={"dt": "2026-11-26"})
    assert r.json()["dt"] == "2026-11-26"
    assert "where m.dt = '2026-11-26'" in fake.sql[-1]
    assert "where dt < '2026-11-26'" in fake.sql[-1]


@pytest.mark.parametrize("dt", ["2026-11-26' or '1'='1", "yesterday", "2026-1-1"])
def test_bad_dt_is_rejected_before_athena(client, fake, dt):
    assert client.get("/api/matches", params={"dt": dt}).status_code == 422
    assert not any("or '1'='1" in s for s in fake.sql)


def test_posting_detail_combines_four_queries(client):
    r = client.get(f"/api/postings/{KEY}")
    assert r.status_code == 200
    body = r.json()
    assert body["score"]["score"] == 80.0
    assert body["features"]["skills_required"] == ["sql"]
    assert body["versions"][0]["title"] == "Data Engineer"
    assert body["timeline"][0]["rank"] == 1


def test_unknown_posting_is_404(client):
    assert client.get("/api/postings/lever:spotify:nope").status_code == 404


@pytest.mark.parametrize("key", ["lever:spot'ify:1", "no-colons", "lever:a:b c"])
def test_bad_posting_key_is_422(client, key):
    assert client.get(f"/api/postings/{key}").status_code == 422


def test_board_health(client):
    r = client.get("/api/board-health")
    assert r.json()["boards"][0]["status"] == "healthy"


def test_trends(client):
    body = client.get("/api/trends").json()
    assert [d["dt"] for d in body["days"]] == ["2026-11-26", "2026-11-27"]
    assert body["list_changes"][1] == {"dt": "2026-11-27", "listed": 2, "entered": 1, "left": 1}
    assert body["opened_closed"][0]["opened"] == 10


def test_meta_and_refresh(client, fake):
    assert client.get("/api/meta").json()["dts"] == ["2026-11-26", "2026-11-27"]
    n = len(fake.sql)
    client.post("/api/refresh")
    client.get("/api/meta")
    assert len(fake.sql) > n  # refresh dropped the cache


def test_athena_failure_is_502():
    class Broken:
        def query(self, sql):
            from viewer_api.athena import AthenaError
            raise AthenaError("query q1 FAILED: access denied")
    r = TestClient(create_app(client=Broken())).get("/api/matches")
    assert r.status_code == 502
    assert "access denied" in r.json()["detail"]


def test_list_changes_first_day_has_no_diff():
    out = list_changes([{"dt": "2026-11-26", "posting_key": "a"}])
    assert out == [{"dt": "2026-11-26", "listed": 1, "entered": None, "left": None}]
