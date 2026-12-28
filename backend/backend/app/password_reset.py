"""
Supervisor password-reset and invite token flows.

Endpoints:
  POST /api/auth/forgot-password          {email}                  -> always same reply
  POST /api/auth/set-password             {token, new_password}    -> activate pending account
  POST /api/auth/reset-password           {token, new_password}    -> reset existing password
  POST /api/admin/supervisors             (invite flow, no password)
  POST /api/admin/supervisors/{id}/resend-invite
"""
import hashlib
import os
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .models import AuditLog, AuthToken, Supervisor
from .security import hash_password, now, password_problems
from .email_service import send_invite, send_password_changed, send_reset

TOKEN_TTL_INVITE_HOURS = 48
TOKEN_TTL_RESET_HOURS = 1
MAX_RESET_REQUESTS_PER_HOUR = 3

router = APIRouter(prefix="/api/auth", tags=["password-reset"])


# ── helpers ──────────────────────────────────────────────────────────────────

def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _make_token() -> tuple[str, str]:
    """Return (raw_token, sha256_hex). Store only the hash."""
    raw = secrets.token_urlsafe(32)
    hashed = hashlib.sha256(raw.encode()).hexdigest()
    return raw, hashed


def _find_active_supervisor(db: Session, email: str) -> Supervisor | None:
    return db.scalar(
        select(Supervisor).where(
            Supervisor.email == email.strip().lower(),
            Supervisor.active.is_(True),
        )
    )


def _consume_token(
    db: Session, raw: str, expected_type: str
) -> Supervisor:
    hashed = hashlib.sha256(raw.encode()).hexdigest()
    row = db.scalar(
        select(AuthToken).where(
            AuthToken.token_hash == hashed,
            AuthToken.type == expected_type,
            AuthToken.used_at.is_(None),
        )
    )
    if not row or row.expires_at < _utcnow():
        raise HTTPException(400, "This link is invalid or has expired.")
    sup = db.get(Supervisor, row.supervisor_id)
    if not sup:
        raise HTTPException(400, "Account not found.")
    row.used_at = _utcnow()
    return sup


def _audit(db: Session, sup: Supervisor, event: str, request: Request | None = None) -> None:
    ip = request.client.host if request and request.client else None
    db.add(AuditLog(supervisor_id=sup.id, event=event, ip=ip))


# ── public helpers used by admin.py ──────────────────────────────────────────

def create_invite_token(db: Session, sup: Supervisor) -> str:
    raw, hashed = _make_token()
    db.add(AuthToken(
        supervisor_id=sup.id,
        token_hash=hashed,
        type="invite",
        expires_at=_utcnow() + timedelta(hours=TOKEN_TTL_INVITE_HOURS),
    ))
    db.flush()
    return raw


# ── schemas ───────────────────────────────────────────────────────────────────

class ForgotIn(BaseModel):
    email: str = Field(max_length=160)


class SetPasswordIn(BaseModel):
    token: str = Field(min_length=10, max_length=100)
    new_password: str = Field(min_length=1, max_length=128)


class ResetPasswordIn(BaseModel):
    token: str = Field(min_length=10, max_length=100)
    new_password: str = Field(min_length=1, max_length=128)


# ── routes ────────────────────────────────────────────────────────────────────

@router.post("/forgot-password")
def forgot_password(body: ForgotIn, request: Request, db: Session = Depends(get_db)):
    reply = {"detail": "If that email is registered, a reset link has been sent."}
    sup = _find_active_supervisor(db, body.email)
    if not sup or sup.status == "pending":
        return reply

    # Rate-limit: max 3 reset tokens per hour
    recent = db.scalar(
        select(AuthToken).where(
            AuthToken.supervisor_id == sup.id,
            AuthToken.type == "reset",
            AuthToken.created_at > _utcnow() - timedelta(hours=1),
        ).with_only_columns(AuthToken.id).limit(MAX_RESET_REQUESTS_PER_HOUR)
    )
    # Count via subquery
    from sqlalchemy import func
    count = db.scalar(
        select(func.count()).select_from(AuthToken).where(
            AuthToken.supervisor_id == sup.id,
            AuthToken.type == "reset",
            AuthToken.created_at > _utcnow() - timedelta(hours=1),
        )
    ) or 0
    if count >= MAX_RESET_REQUESTS_PER_HOUR:
        return reply

    raw, hashed = _make_token()
    db.add(AuthToken(
        supervisor_id=sup.id,
        token_hash=hashed,
        type="reset",
        expires_at=_utcnow() + timedelta(hours=TOKEN_TTL_RESET_HOURS),
    ))
    db.commit()

    try:
        send_reset(sup.name, sup.email, raw)
    except Exception:
        pass  # never reveal email errors to the caller

    return reply


@router.post("/set-password")
def set_password(body: SetPasswordIn, request: Request, db: Session = Depends(get_db)):
    """Activate a pending account via invite link."""
    sup = _consume_token(db, body.token, "invite")

    problems = password_problems(body.new_password, sup.email)
    if problems:
        raise HTTPException(422, "The password needs: " + "; ".join(problems) + ".")

    sup.password_hash = hash_password(body.new_password)
    sup.status = "active"
    sup.active = True
    sup.must_change_password = False
    sup.token_version += 1
    _audit(db, sup, "password_set", request)
    db.commit()
    return {"detail": "Password set. You can now sign in."}


@router.post("/reset-password")
def reset_password(body: ResetPasswordIn, request: Request, db: Session = Depends(get_db)):
    """Reset password via forgot-password link."""
    sup = _consume_token(db, body.token, "reset")

    problems = password_problems(body.new_password, sup.email)
    if problems:
        raise HTTPException(422, "The password needs: " + "; ".join(problems) + ".")

    sup.password_hash = hash_password(body.new_password)
    sup.must_change_password = False
    sup.token_version += 1  # invalidate all existing sessions
    _audit(db, sup, "password_reset", request)
    db.commit()

    try:
        send_password_changed(sup.name, sup.email)
    except Exception:
        pass

    return {"detail": "Password changed. You can now sign in."}
