import hashlib
import hmac
import os
import secrets
import time

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from database import get_db
from models import LoginSession, User
from schemas import AccountOut, Login, Register

router = APIRouter(prefix="/api/auth", tags=["Аккаунт"])
COOKIE = "timeline_session"
SESSION_SECONDS = 7 * 24 * 60 * 60
SECURE_COOKIE = os.getenv("TIMELINE_SECURE_COOKIE") == "1"


def password_digest(password: str, salt: str) -> str:
    return hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 600_000).hex()


def verify_password(password: str, stored: str) -> bool:
    salt, separator, digest = stored.partition("$")
    try:
        actual = password_digest(password, salt if separator else "0" * 32)
    except ValueError:
        return False
    return hmac.compare_digest(actual, digest)


def token_digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def current_user(
    db: Session = Depends(get_db),
    token: str | None = Cookie(default=None, alias=COOKIE),
) -> User:
    user = None
    if token:
        user = db.scalar(
            select(User).join(LoginSession, LoginSession.user_id == User.id).where(
                LoginSession.token_hash == token_digest(token),
                LoginSession.expires_at > int(time.time()),
            )
        )
    if user is None:
        raise HTTPException(401, "Войдите в свой аккаунт.")
    return user


def start_session(db: Session, response: Response, user: User, previous: str | None):
    now = int(time.time())
    db.execute(delete(LoginSession).where(LoginSession.expires_at <= now))
    if previous:
        db.execute(delete(LoginSession).where(LoginSession.token_hash == token_digest(previous)))
    token = secrets.token_urlsafe(32)
    db.add(LoginSession(token_hash=token_digest(token), user_id=user.id, expires_at=now + SESSION_SECONDS))
    db.commit()
    response.set_cookie(
        COOKIE, token, max_age=SESSION_SECONDS, httponly=True,
        secure=SECURE_COOKIE, samesite="strict",
    )
    return user


@router.post("/register", response_model=AccountOut, status_code=201)
def register(
    payload: Register, response: Response, db: Session = Depends(get_db),
    token: str | None = Cookie(default=None, alias=COOKIE),
):
    username, email = payload.username.casefold(), payload.email.casefold()
    if len(username) > 50 or len(email) > 100:
        raise HTTPException(422, "Имя или почта слишком длинные.")
    salt = secrets.token_hex(16)
    user = User(
        username=username, email=email,
        password_hash=f"{salt}${password_digest(payload.password, salt)}",
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError as error:
        raise HTTPException(409, "Имя или почта уже зарегистрированы.") from error
    return start_session(db, response, user, token)


@router.post("/login", response_model=AccountOut)
def login(
    payload: Login, response: Response, db: Session = Depends(get_db),
    token: str | None = Cookie(default=None, alias=COOKIE),
):
    user = db.scalar(select(User).where(User.username == payload.username.casefold()))
    if not verify_password(payload.password, user.password_hash if user else "") or user is None:
        raise HTTPException(401, "Неверное имя пользователя или пароль.")
    return start_session(db, response, user, token)


@router.post("/logout", status_code=204)
def logout(
    db: Session = Depends(get_db),
    token: str | None = Cookie(default=None, alias=COOKIE),
):
    if token:
        db.execute(delete(LoginSession).where(LoginSession.token_hash == token_digest(token)))
        db.commit()
    response = Response(status_code=204)
    response.delete_cookie(COOKIE, httponly=True, secure=SECURE_COOKIE, samesite="strict")
    return response


@router.get("/me", response_model=AccountOut)
def me(user: User = Depends(current_user)):
    return user
