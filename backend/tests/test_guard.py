import pytest
from fastapi.testclient import TestClient

from app import guard
from app.cases import get_all_cases
from app.main import app
from app.models import MAX_STATEMENT_CHARS

client = TestClient(app)


@pytest.fixture(autouse=True)
def fresh_counters():
    guard.reset()
    yield
    guard.reset()


def test_window_limit_returns_429_with_retry_after():
    limit, _ = guard.WINDOW_LIMITS["/api/benchmark"]
    for _ in range(limit):
        assert guard.check("/api/benchmark", "1.2.3.4", now=1000.0) is None
    blocked = guard.check("/api/benchmark", "1.2.3.4", now=1001.0)
    assert blocked is not None and blocked.status_code == 429
    assert int(blocked.headers["Retry-After"]) >= 1
    # Another client keeps its own budget, and the window slides.
    assert guard.check("/api/benchmark", "5.6.7.8", now=1001.0) is None
    assert guard.check("/api/benchmark", "1.2.3.4", now=1061.0) is None


def test_daily_cap_spans_paid_endpoints(monkeypatch):
    monkeypatch.setattr(guard, "DAILY_PAID_CAP", 2)
    assert guard.check("/api/intake", "a", now=5000.0) is None
    assert guard.check("/api/scene", "b", now=5001.0) is None
    blocked = guard.check("/api/cross-examine", "c", now=5002.0)
    assert blocked is not None and blocked.status_code == 429
    # The budget resets on the next UTC day.
    assert guard.check("/api/intake", "a", now=5000.0 + 86400) is None


def test_unlisted_paths_are_not_limited():
    for _ in range(50):
        assert guard.check("/api/analyze", "1.2.3.4") is None


def test_middleware_blocks_over_limit_requests(monkeypatch):
    from app import scenes

    def offline_lookup(query):
        raise ValueError("no network in tests")

    monkeypatch.setattr(scenes, "lookup", offline_lookup)
    limit, _ = guard.WINDOW_LIMITS["/api/scene"]
    for _ in range(limit):
        client.post("/api/scene", json={"query": "", "floorplan": False})
    res = client.post("/api/scene", json={"query": "", "floorplan": False})
    assert res.status_code == 429
    assert "Try again" in res.json()["detail"]


def test_oversized_statement_is_rejected_before_any_provider_call():
    case = get_all_cases()[0].model_dump()
    res = client.post(
        "/api/extract",
        json={"case": case, "statement_text": "x" * (MAX_STATEMENT_CHARS + 1)},
    )
    assert res.status_code == 422
