"""Login sessions with rotating refresh tokens.

- Access token: short-lived JWT (`sub`, `sid`) kept only in browser memory.
- Refresh token: random opaque string in an HttpOnly, SameSite=Strict cookie scoped to
  /api/auth. Only its SHA-256 hash is stored. Every refresh rotates it.
- Reuse of an already-rotated token outside a short grace window is treated as theft and
  revokes the whole session (all its access tokens stop working at once).
"""

import hashlib
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.logging import get_logger
from app.core.security import create_access_token
from app.models.auth_session import AuthSession
from app.models.user import User

logger = get_logger(__name__)

REFRESH_COOKIE_NAME = "padhle_refresh"
REFRESH_COOKIE_PATH = "/api/auth"
CSRF_HEADER = "x-padhle-csrf"


class SessionInvalidError(Exception):
    """The refresh token is missing, unknown, expired, revoked or was replayed."""


@dataclass
class IssuedTokens:
    access_token: str
    expires_in: int
    refresh_token: str | None  # None when the cookie must be left as-is (grace-window reuse)
    user: User


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _aware(dt: datetime) -> datetime:
    # SQLite returns naive datetimes even for timezone=True columns.
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def _access_for(user: User, session: AuthSession) -> tuple[str, int]:
    token = create_access_token(subject=user.id, extra_claims={"sid": session.id})
    return token, settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60


class AuthService:
    def __init__(self, db: Session):
        self.db = db

    def start_session(self, user: User, user_agent: str | None = None) -> IssuedTokens:
        now = datetime.now(UTC)
        refresh = secrets.token_urlsafe(48)
        session = AuthSession(
            user_id=user.id,
            refresh_token_hash=_hash(refresh),
            expires_at=now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
            user_agent=(user_agent or "")[:255] or None,
            last_used_at=now,
        )
        self.db.add(session)
        self.db.commit()
        access, expires_in = _access_for(user, session)
        return IssuedTokens(access, expires_in, refresh, user)

    def refresh(self, presented: str | None) -> IssuedTokens:
        if not presented:
            raise SessionInvalidError("No session.")
        digest = _hash(presented)
        session = self.db.scalar(
            select(AuthSession).where(
                or_(
                    AuthSession.refresh_token_hash == digest,
                    AuthSession.previous_token_hash == digest,
                )
            )
        )
        now = datetime.now(UTC)
        if session is None or session.revoked_at is not None:
            raise SessionInvalidError("Session not found or revoked.")
        if _aware(session.expires_at) <= now:
            raise SessionInvalidError("Session expired.")
        user = self.db.get(User, session.user_id)
        if user is None:
            raise SessionInvalidError("User no longer exists.")

        if session.refresh_token_hash != digest:
            # An older token was presented.
            rotated = _aware(session.rotated_at) if session.rotated_at else None
            within_grace = rotated is not None and (now - rotated) <= timedelta(
                seconds=settings.REFRESH_REUSE_GRACE_SECONDS
            )
            if not within_grace:
                session.revoked_at = now
                self.db.commit()
                logger.warning("Refresh token reuse detected; revoked session %s", session.id)
                raise SessionInvalidError("Refresh token reuse detected.")
            # Concurrent refresh from another tab: the browser already holds the new cookie.
            access, expires_in = _access_for(user, session)
            return IssuedTokens(access, expires_in, None, user)

        new_refresh = secrets.token_urlsafe(48)
        session.previous_token_hash = digest
        session.refresh_token_hash = _hash(new_refresh)
        session.rotated_at = now
        session.last_used_at = now
        self.db.commit()
        access, expires_in = _access_for(user, session)
        return IssuedTokens(access, expires_in, new_refresh, user)

    def revoke_by_refresh(self, presented: str | None) -> None:
        if not presented:
            return
        digest = _hash(presented)
        session = self.db.scalar(
            select(AuthSession).where(
                or_(
                    AuthSession.refresh_token_hash == digest,
                    AuthSession.previous_token_hash == digest,
                )
            )
        )
        if session and session.revoked_at is None:
            session.revoked_at = datetime.now(UTC)
            self.db.commit()

    def revoke_by_id(self, session_id: str | None, user_id: str) -> None:
        if not session_id:
            return
        session = self.db.get(AuthSession, session_id)
        if session and session.user_id == user_id and session.revoked_at is None:
            session.revoked_at = datetime.now(UTC)
            self.db.commit()

    def is_session_active(self, session_id: str, user_id: str) -> bool:
        session = self.db.get(AuthSession, session_id)
        return bool(
            session
            and session.user_id == user_id
            and session.revoked_at is None
            and _aware(session.expires_at) > datetime.now(UTC)
        )
