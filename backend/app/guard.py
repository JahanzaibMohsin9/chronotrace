"""Request limits for endpoints that call paid AI providers or third-party map services.

The public demo has no login, so each client IP gets a sliding-window budget per
endpoint, and paid endpoints share a daily cap. Counters live in process memory:
with several uvicorn workers each worker keeps its own counters, so the effective
limits scale with the worker count.
"""

from __future__ import annotations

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


def check(path: str, client: str, now: float | None = None) -> JSONResponse | None:
    """Record one request and return a 429 response if it exceeds a limit."""
    rule = WINDOW_LIMITS.get(path)
    if rule is None:
        return None
    limit, window = rule
    now = time.time() if now is None else now
    today = time.strftime("%Y-%m-%d", time.gmtime(now))
    with _lock:
        hits = _hits[(path, client)]
        while hits and hits[0] <= now - window:
            hits.popleft()
        if len(hits) >= limit:
            wait = int(hits[0] + window - now) + 1
            return _too_many(
                f"Too many requests. Try again in {wait} s.", wait
            )
        if path in PAID_PATHS:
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
    if request.method != "OPTIONS" and request.url.path in WINDOW_LIMITS:
        client = request.client.host if request.client else "unknown"
        blocked = check(request.url.path, client)
        if blocked is not None:
            return blocked
    return await call_next(request)


def reset() -> None:
    """Clear all counters (used by tests)."""
    with _lock:
        _hits.clear()
        _day.update(date="", count=0)
