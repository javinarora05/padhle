"""Refresh-cookie sessions: rotation, reuse detection, logout revocation, CSRF guard."""

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.database import SessionLocal
from app.core.security import create_access_token
from app.models.auth_session import AuthSession
from app.services.auth_service import REFRESH_COOKIE_NAME

CSRF = {"X-Padhle-CSRF": "1"}


def _use_cookie(client: TestClient, value: str) -> None:
    """Replace (not add to) the refresh cookie the test client will send."""
    client.cookies.clear()
    client.cookies.set(REFRESH_COOKIE_NAME, value)


def _register(client: TestClient, email: str = "session@example.com") -> dict:
    res = client.post(
        "/api/auth/register",
        json={"email": email, "full_name": "Session User", "password": "StrongPassword123!"},
    )
    assert res.status_code == 201, res.text
    return res.json()


def test_login_sets_httponly_refresh_cookie_and_short_access_token(client: TestClient):
    body = _register(client)
    assert body["expires_in"] == settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60
    cookie_header = client.post(
        "/api/auth/login",
        json={"email": "session@example.com", "password": "StrongPassword123!"},
    ).headers["set-cookie"]
    assert f"{REFRESH_COOKIE_NAME}=" in cookie_header
    assert "HttpOnly" in cookie_header
    assert "Path=/api/auth" in cookie_header
    assert "SameSite=strict" in cookie_header.replace("Strict", "strict")


def test_refresh_rotates_cookie_and_issues_working_token(client: TestClient):
    _register(client)
    old_cookie = client.cookies.get(REFRESH_COOKIE_NAME)
    res = client.post("/api/auth/refresh", headers=CSRF)
    assert res.status_code == 200, res.text
    new_cookie = client.cookies.get(REFRESH_COOKIE_NAME)
    assert new_cookie and new_cookie != old_cookie
    me = client.get(
        "/api/auth/me", headers={"Authorization": f"Bearer {res.json()['access_token']}"}
    )
    assert me.status_code == 200


def test_refresh_requires_csrf_header(client: TestClient):
    _register(client)
    assert client.post("/api/auth/refresh").status_code == 403


def test_refresh_without_cookie_is_401(client: TestClient):
    assert client.post("/api/auth/refresh", headers=CSRF).status_code == 401


def test_logout_revokes_access_token_immediately(client: TestClient):
    token = _register(client)["access_token"]
    auth = {"Authorization": f"Bearer {token}"}
    assert client.get("/api/auth/me", headers=auth).status_code == 200

    assert client.post("/api/auth/logout", headers={**auth, **CSRF}).status_code == 204
    assert client.get("/api/auth/me", headers=auth).status_code == 401
    # The refresh cookie is cleared and the session can't be resumed.
    assert client.post("/api/auth/refresh", headers=CSRF).status_code == 401


def test_stolen_old_refresh_token_revokes_session(client: TestClient, monkeypatch):
    monkeypatch.setattr(settings, "REFRESH_REUSE_GRACE_SECONDS", 0)
    _register(client)
    stolen = client.cookies.get(REFRESH_COOKIE_NAME)
    assert client.post("/api/auth/refresh", headers=CSRF).status_code == 200
    legit = client.cookies.get(REFRESH_COOKIE_NAME)

    # Make the rotation look old so the grace window doesn't apply.
    with SessionLocal() as db:
        for s in db.query(AuthSession).all():
            s.rotated_at = datetime.now(UTC) - timedelta(minutes=5)
        db.commit()

    _use_cookie(client, stolen)
    assert client.post("/api/auth/refresh", headers=CSRF).status_code == 401
    # The legitimate holder is logged out too: the whole session is revoked.
    _use_cookie(client, legit)
    assert client.post("/api/auth/refresh", headers=CSRF).status_code == 401


def test_concurrent_tab_refresh_within_grace_is_tolerated(client: TestClient):
    _register(client)
    first = client.cookies.get(REFRESH_COOKIE_NAME)
    assert client.post("/api/auth/refresh", headers=CSRF).status_code == 200
    rotated = client.cookies.get(REFRESH_COOKIE_NAME)

    # Second tab still sends the pre-rotation cookie a moment later.
    _use_cookie(client, first)
    res = client.post("/api/auth/refresh", headers=CSRF)
    assert res.status_code == 200
    assert "set-cookie" not in res.headers  # doesn't clobber the newer cookie
    _use_cookie(client, rotated)
    assert client.post("/api/auth/refresh", headers=CSRF).status_code == 200


def test_tokens_without_session_id_are_rejected(client: TestClient):
    _register(client)
    me = client.post(
        "/api/auth/login",
        json={"email": "session@example.com", "password": "StrongPassword123!"},
    ).json()["user"]
    legacy = create_access_token(subject=me["id"])  # old-style token, no `sid`
    res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {legacy}"})
    assert res.status_code == 401


def test_expired_session_cannot_refresh(client: TestClient):
    _register(client)
    with SessionLocal() as db:
        for s in db.query(AuthSession).all():
            s.expires_at = datetime.now(UTC) - timedelta(seconds=1)
        db.commit()
    assert client.post("/api/auth/refresh", headers=CSRF).status_code == 401
