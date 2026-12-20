"""Request limits for endpoints that call paid AI providers or third-party map services.

The public demo has no login, so each client IP gets a sliding-window budget per
endpoint, and paid endpoints share a daily cap. Counters live in process memory:
with several uvicorn workers each worker keeps its own counters, so the effective
limits scale with the worker count.
"""

from __future__ import annotations

import json
import os
import threading
import time
from collections import defaultdict, deque

from dotenv import load_dotenv
from fastapi import Request
from fastapi.responses import JSONResponse

# Limits are read at import, which can run before main.py loads .env.
load_dotenv()


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, default))
    except ValueError:
        return default


# path -> (requests per window, window in seconds)
WINDOW_LIMITS: dict[str, tuple[int, int]] = {
    "/api/intake": (_env_int("RATE_INTAKE_PER_MIN", 6), 60),
    "/api/extract": (_env_int("RATE_INTAKE_PER_MIN", 6), 60),
    "/api/cross-examine": (_env_int("RATE_COUNSEL_PER_MIN", 10), 60),
    "/api/scene": (_env_int("RATE_SCENE_PER_MIN", 4), 60),
    "/api/benchmark": (_env_int("RATE_BENCHMARK_PER_MIN", 3), 60),
}
# Endpoints that can reach a paid provider share this daily budget.
PAID_PATHS = {"/api/intake", "/api/extract", "/api/cross-examine", "/api/scene"}
DAILY_PAID_CAP = _env_int("PAID_DAILY_CAP", 300)

_lock = threading.Lock()
_hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)
_day = {"date": "", "count": 0}


def _too_many(detail: str, retry_after: int) -> JSONResponse:
    return JSONResponse(
        {"detail": detail},
        status_code=429,
        headers={"Retry-After": str(max(1, retry_after))},
    )


def _client_ip(request: Request) -> str:
    host = request.client.host if request.client else "unknown"
    # Trust forwarding headers when running behind the local reverse proxy (Caddy/Nginx).
    if host in ("127.0.0.1", "::1", "testclient"):
        forwarded = request.headers.get("x-forwarded-for", "").strip()
        if forwarded:
            first = forwarded.split(",")[0].strip()
            if first:
                return first
        real_ip = request.headers.get("x-real-ip", "").strip()
        if real_ip:
            return real_ip
    return host


async def _is_paid_request(request: Request, path: str) -> bool:
    if path not in PAID_PATHS:
        return False
    if request.method != "POST":
        return True
    try:
        raw = await request.body()
        if not raw:
            return True
        payload = json.loads(raw)
        if not isinstance(payload, dict):
            return True
    except Exception:
        return True

    if path in ("/api/intake", "/api/extract"):
        return payload.get("preferred_provider") != "offline"
    if path == "/api/cross-examine":
        return bool(payload.get("enhance", False))
    if path == "/api/scene":
        # Bundled offline floorplan demo (no image) makes zero paid calls.
        if payload.get("floorplan") and not payload.get("image"):
            return False
    return True


def check(
    path: str,
    client: str,
    now: float | None = None,
    counts_toward_paid: bool | None = None,
) -> JSONResponse | None:
    """Record one request and return a 429 response if it exceeds a limit."""
    rule = WINDOW_LIMITS.get(path)
    if rule is None:
        return None
    limit, window = rule
    now = time.time() if now is None else now
    today = time.strftime("%Y-%m-%d", time.gmtime(now))
    use_paid_cap = (path in PAID_PATHS) if counts_toward_paid is None else counts_toward_paid
    with _lock:
        hits = _hits[(path, client)]
        while hits and hits[0] <= now - window:
            hits.popleft()
        if len(hits) >= limit:
            wait = int(hits[0] + window - now) + 1
            return _too_many(
                f"Too many requests. Try again in {wait} s.", wait
            )
        if use_paid_cap:
            if _day["date"] != today:
                _day.update(date=today, count=0)
            if _day["count"] >= DAILY_PAID_CAP:
                midnight = (int(now) // 86400 + 1) * 86400
                return _too_many(
                    "The demo reached today's AI budget. Offline mode and the built-in cases still work.",
                    midnight - int(now),
                )
            _day["count"] += 1
        hits.append(now)
        # Drop idle clients so the table cannot grow without bound.
        if len(_hits) > 5000:
            for key in [k for k, v in _hits.items() if not v or v[-1] <= now - 600]:
                del _hits[key]
    return None


async def rate_limit(request: Request, call_next):
    # CORS preflights are not counted.
    path = request.url.path
    if request.method != "OPTIONS" and path in WINDOW_LIMITS:
        client = _client_ip(request)
        counts_toward_paid = await _is_paid_request(request, path)
        blocked = check(path, client, counts_toward_paid=counts_toward_paid)
        if blocked is not None:
            return blocked
    return await call_next(request)


def reset() -> None:
    """Clear all counters (used by tests)."""
    with _lock:
        _hits.clear()
        _day.update(date="", count=0)
