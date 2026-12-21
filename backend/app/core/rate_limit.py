import time
from collections import defaultdict, deque
from threading import Lock

from fastapi import Request, status
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

_EXEMPT_PATHS = frozenset({"/health", "/api/health", "/api/health/ready", "/docs", "/openapi.json"})
_AUTH_PATHS = frozenset({"/api/auth/login", "/api/auth/register"})


def client_ip(request: Request, trusted_proxies: set[str]) -> str:
    """Resolve the real client IP.

    X-Forwarded-For is only honoured when the direct peer is a configured trusted proxy;
    otherwise any client could spoof it to dodge the limiter.
    """
    peer = request.client.host if request.client else "unknown"
    if peer in trusted_proxies or "*" in trusted_proxies:
        forwarded = request.headers.get("x-forwarded-for", "")
        # Walk right-to-left, skipping our own proxies, to find the first untrusted hop.
        for hop in reversed([h.strip() for h in forwarded.split(",") if h.strip()]):
            if hop not in trusted_proxies:
                return hop
        real_ip = request.headers.get("x-real-ip")
        if real_ip:
            return real_ip.strip()
    return peer


class _SlidingWindow:
    def __init__(self, limit: int, window_seconds: float = 60.0):
        self.limit = limit
        self.window = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()
        self._last_sweep = time.monotonic()

    def hit(self, key: str) -> float | None:
        """Record a hit; return seconds to wait if the limit is exceeded, else None."""
        now = time.monotonic()
        cutoff = now - self.window
        with self._lock:
            if now - self._last_sweep > self.window * 5:
                # Drop idle keys so memory doesn't grow without bound.
                for k in [k for k, q in self._hits.items() if not q or q[-1] < cutoff]:
                    del self._hits[k]
                self._last_sweep = now
            q = self._hits[key]
            while q and q[0] < cutoff:
                q.popleft()
            if len(q) >= self.limit:
                return max(1.0, q[0] + self.window - now)
            q.append(now)
        return None


class RateLimitMiddleware(BaseHTTPMiddleware):
    """In-memory sliding-window limiter keyed by client IP, with a stricter auth bucket.

    State is per-process: run a single worker per container or replace with a shared store
    (e.g. Redis) before scaling horizontally.
    """

    def __init__(
        self,
        app,
        requests_per_minute: int = 120,
        auth_requests_per_minute: int = 10,
        trusted_proxies: set[str] | None = None,
    ):
        super().__init__(app)
        self.general = _SlidingWindow(requests_per_minute)
        self.auth = _SlidingWindow(auth_requests_per_minute)
        self.trusted_proxies = trusted_proxies or set()

    async def dispatch(self, request: Request, call_next):
        path = request.url.path
        if path in _EXEMPT_PATHS or request.method == "OPTIONS":
            return await call_next(request)

        ip = client_ip(request, self.trusted_proxies)
        retry_after = None
        if path in _AUTH_PATHS:
            retry_after = self.auth.hit(ip)
        if retry_after is None:
            retry_after = self.general.hit(ip)
        if retry_after is not None:
            return JSONResponse(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                content={"detail": "Too many requests. Please wait a moment and try again."},
                headers={"Retry-After": str(int(retry_after) + 1)},
            )
        return await call_next(request)
