from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from app.api.deps import bearer_scheme, get_current_user
from app.core.config import settings
from app.core.database import get_db
from app.core.security import decode_access_token, hash_password, verify_password
from app.models.user import User
from app.repositories.user_repository import UserRepository
from app.schemas.auth import TokenResponse, UserLogin, UserOut, UserRegister
from app.services.auth_service import (
    CSRF_HEADER,
    REFRESH_COOKIE_NAME,
    REFRESH_COOKIE_PATH,
    AuthService,
    IssuedTokens,
    SessionInvalidError,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])

# Equalise login timing for unknown emails so responses don't reveal which accounts exist.
_DUMMY_HASH = hash_password("timing-equaliser-not-a-real-password")


def _set_refresh_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=token,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 3600,
        httponly=True,
        secure=not settings.is_development,
        samesite="strict",
        path=REFRESH_COOKIE_PATH,
    )


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        path=REFRESH_COOKIE_PATH,
        httponly=True,
        secure=not settings.is_development,
        samesite="strict",
    )


def _token_response(response: Response, issued: IssuedTokens) -> TokenResponse:
    if issued.refresh_token:
        _set_refresh_cookie(response, issued.refresh_token)
    return TokenResponse(
        access_token=issued.access_token,
        expires_in=issued.expires_in,
        user=UserOut.model_validate(issued.user),
    )


def _require_csrf_header(request: Request) -> None:
    # Cookie-authenticated endpoints need a custom header: browsers won't send one
    # cross-site without a CORS preflight, which our CORS policy refuses.
    if request.headers.get(CSRF_HEADER) != "1":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Missing CSRF header.")


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(
    payload: UserRegister, request: Request, response: Response, db: Session = Depends(get_db)
):
    repo = UserRepository(db)
    if repo.get_by_email(payload.email):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )
    user = repo.create(
        email=payload.email,
        full_name=payload.full_name,
        hashed_password=hash_password(payload.password),
    )
    issued = AuthService(db).start_session(user, request.headers.get("user-agent"))
    return _token_response(response, issued)


@router.post("/login", response_model=TokenResponse)
def login(payload: UserLogin, request: Request, response: Response, db: Session = Depends(get_db)):
    user = UserRepository(db).get_by_email(payload.email)
    password_ok = verify_password(payload.password, user.hashed_password if user else _DUMMY_HASH)
    if not user or not password_ok:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    issued = AuthService(db).start_session(user, request.headers.get("user-agent"))
    return _token_response(response, issued)


@router.post("/refresh", response_model=TokenResponse)
def refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    _require_csrf_header(request)
    try:
        issued = AuthService(db).refresh(request.cookies.get(REFRESH_COOKIE_NAME))
    except SessionInvalidError as exc:
        _clear_refresh_cookie(response)
        # Return the 401 with the cookie-clearing header attached.
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your session has ended. Please sign in again.",
            headers={"set-cookie": response.headers.get("set-cookie", "")},
        ) from exc
    return _token_response(response, issued)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    request: Request,
    response: Response,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
):
    _require_csrf_header(request)
    service = AuthService(db)
    service.revoke_by_refresh(request.cookies.get(REFRESH_COOKIE_NAME))
    if credentials is not None:
        payload = decode_access_token(credentials.credentials)
        if payload and payload.get("sid"):
            service.revoke_by_id(payload["sid"], payload.get("sub", ""))
    _clear_refresh_cookie(response)
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return UserOut.model_validate(current_user)
