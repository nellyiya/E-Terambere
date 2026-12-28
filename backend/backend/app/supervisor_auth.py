
"""
Phase 1 – Supervisor authentication.

Endpoints (all under /api/supervisor):
  POST /login
  GET  /me
  POST /change-password

Admin-side endpoint:
  POST /api/admin/supervisors/{sid}/reset-password

Supervisor report integration:
  - Equipment and materials can reference project register entries.
  - Register references are validated against the report's project.
  - Existing free-text report entries remain supported.
  - Register IDs are returned when reports are read or edited.
"""

import hashlib
import os
import re
import shutil
import uuid
from datetime import date, datetime, timedelta, timezone

import jwt
from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    Header,
    HTTPException,
    Request,
    UploadFile,
)
from fastapi.responses import FileResponse, Response
from pydantic import (
    AliasChoices,
    BaseModel,
    Field,
    field_validator,
    model_validator,
)
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .admin import find_report, log_event
from .db import get_db
from .models import (
    BoqItem,
    CostEntry,
    Project,
    ProjectContractItem,
    ProjectSupervisor,
    Report,
    ReportActivity,
    ReportEquipment,
    ReportEvent,
    ReportMaterial,
    ReportPhoto,
    ReportSubcontractWork,
    ReportWork,
    ReportWorker,
    Site,
    Supervisor,
    ProjectLaborCategory,
    EquipmentRegister,
    MaterialRegister,
)
from .security import (
    hash_password,
    jwt_secret,
    password_problems,
    token_minutes,
    verify_password,
)

_DATE_MIN = date(1900, 1, 1)
_DATE_MAX = date(2100, 12, 31)

SUPERVISOR_ISSUER = "eterambere-supervisor"

router = APIRouter(prefix="/api/supervisor", tags=["supervisor-auth"])


# ---------------------------------------------------------------------
# Legacy password hash support
# ---------------------------------------------------------------------

def _verify_pbkdf2(stored: str, pw: str) -> bool:
    """Verify legacy pbkdf2$<salt_hex>$<hash_hex> hashes."""
    try:
        _, salt_hex, hash_hex = stored.split("$")
        salt = bytes.fromhex(salt_hex)
        expected = hashlib.pbkdf2_hmac(
            "sha256",
            pw.encode(),
            salt,
            200_000,
        ).hex()
        return expected == hash_hex
    except Exception:
        return False


def _verify_any(stored: str | None, pw: str) -> bool:
    """Accept both Argon2id and legacy PBKDF2 hashes."""
    if not stored:
        return False

    if stored.startswith("$argon2"):
        return verify_password(stored, pw)

    if stored.startswith("pbkdf2$"):
        return _verify_pbkdf2(stored, pw)

    return False


# ---------------------------------------------------------------------
# Token helpers
# ---------------------------------------------------------------------

def _create_supervisor_token(
    supervisor_id: int,
    email: str,
    token_version: int,
) -> tuple[str, int]:
    minutes = token_minutes()
    now = datetime.now(timezone.utc)

    token = jwt.encode(
        {
            "sub": str(supervisor_id),
            "email": email,
            "tv": token_version,
            "iss": SUPERVISOR_ISSUER,
            "iat": now,
            "exp": now + timedelta(minutes=minutes),
        },
        jwt_secret(),
        algorithm="HS256",
    )

    return token, minutes * 60


def _decode_supervisor_token(token: str) -> dict:
    return jwt.decode(
        token,
        jwt_secret(),
        algorithms=["HS256"],
        issuer=SUPERVISOR_ISSUER,
        options={"require": ["exp", "sub", "iss"]},
    )


def get_authenticated_supervisor(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> Supervisor:
    """Validate the Bearer token and return the active supervisor."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            401,
            "Please sign in.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        claims = _decode_supervisor_token(authorization[7:].strip())
        supervisor_id = int(claims["sub"])
    except (jwt.PyJWTError, ValueError):
        raise HTTPException(
            401,
            "Your session has ended. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    sup = db.get(Supervisor, supervisor_id)

    if not sup:
        raise HTTPException(
            401,
            "Account not found.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Reject tokens issued before the last password change.
    tv = claims.get("tv")
    if tv is not None and tv != sup.token_version:
        raise HTTPException(
            401,
            "Your session has ended. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not sup.active:
        raise HTTPException(
            403,
            "Your account has been deactivated. Contact your administrator.",
        )

    if not sup.password_hash:
        raise HTTPException(
            403,
            "Your account has no password set. Contact your administrator.",
        )

    return sup


def get_current_supervisor(
    sup: Supervisor = Depends(get_authenticated_supervisor),
) -> Supervisor:
    """Require supervisors to change temporary passwords before normal access."""
    if sup.must_change_password:
        raise HTTPException(
            403,
            "You must change your password before continuing.",
        )

    return sup


def _token_out(sup: Supervisor) -> dict:
    token, expires_in = _create_supervisor_token(sup.id, sup.email, sup.token_version)

    return {
        "access_token": token,
        "token_type": "bearer",
        "expires_in": expires_in,
        "supervisor": {
            "id": sup.id,
            "code": sup.code,
            "name": sup.name,
            "email": sup.email,
            "phone": sup.phone,
            "must_change_password": sup.must_change_password,
        },
    }


# ---------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------

class LoginIn(BaseModel):
    email: str = Field(max_length=160)
    password: str = Field(min_length=1, max_length=128)


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=1, max_length=128)


# ---------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------

def _rep_status_to_flutter(s: str | None) -> str:
    if not s:
        return "draft"

    mapping = {
        "Pending": "submitted",
        "Approved": "reviewed",
        "Returned": "requires_correction",
    }

    return mapping.get(s.strip(), "draft")


def _time_to_minutes(t: str | None) -> int | None:
    if not t:
        return None

    parts = t.split(":")
    return int(parts[0]) * 60 + int(parts[1])


def _minutes_to_time(m: int | None) -> str | None:
    if m is None:
        return None

    h = m // 60
    mi = m % 60

    return f"{h:02d}:{mi:02d}"


class ActivityLine(BaseModel):
    description: str = Field(min_length=1, max_length=500)
    quantity: str | None = Field(default=None, max_length=100)
    location: str | None = Field(default=None, max_length=200)


class EquipmentLine(BaseModel):
    kind: str | None = Field(default=None, max_length=10)
    name: str = Field(min_length=1, max_length=120)
    note: str | None = Field(default=None, max_length=200)
    hours: float | None = Field(default=0, ge=0, le=24)
    trips_sand: int | None = Field(default=0, ge=0)
    trips_stones: int | None = Field(default=0, ge=0)
    opening: float | None = Field(default=None, ge=0, le=100000)
    received: float | None = Field(default=None, ge=0, le=100000)
    used: float | None = Field(default=None, ge=0, le=100000)
    equipment_register_id: int | None = Field(default=None, gt=0)


class MaterialLineIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    quantity: float | None = Field(default=0, ge=0, le=10**9)
    unit: str = Field(default="", max_length=20)
    material_register_id: int | None = Field(default=None, gt=0)


class LabourLineIn(BaseModel):
    role: str = Field(min_length=1, max_length=100)
    count: int = Field(
        validation_alias=AliasChoices("count", "headcount"),
        ge=0,
        le=10000,
    )
    rate: float | None = Field(
        default=None,
        validation_alias=AliasChoices("rate", "daily_wage"),
        ge=0,
        le=10**7,
    )


class BoqWorkLineIn(BaseModel):
    boq_item_id: int
    quantity: float = Field(gt=0, le=10**9)


class SubcontractWorkLineIn(BaseModel):
    contract_item_id: int
    quantity: float = Field(gt=0, le=10**9)


class PhotoRef(BaseModel):
    url: str = Field(max_length=500)
    caption: str | None = Field(default=None, max_length=200)


class SupervisorReportIn(BaseModel):
    project: str | None = Field(default=None, max_length=160)
    site: str
    report_date: date
    activity: str = Field(min_length=1, max_length=120)
    notes: str | None = Field(default=None, max_length=4000)
    start_time: str | None = None
    end_time: str | None = None
    challenge: str | None = Field(default=None, max_length=3000)
    status: str = Field(
        default="Draft",
        pattern=r"^(Draft|Pending)$",
    )

    activities: list[ActivityLine] = []
    equipment: list[EquipmentLine] = []
    materials_received: list[MaterialLineIn] = []
    materials_used: list[MaterialLineIn] = []

    workers: list[LabourLineIn] = Field(
        default=[],
        validation_alias=AliasChoices("workers", "labour"),
    )

    work: list["BoqWorkLineIn"] = []
    subcontract_work: list["SubcontractWorkLineIn"] = []
    photos: list[PhotoRef] | None = None

    @field_validator("start_time", "end_time")
    @classmethod
    def check_time(cls, v):
        if v and not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", v):
            raise ValueError(
                "use the format HH:MM, for example 07:00"
            )
        return v or None

    @model_validator(mode="after")
    def check_order(self):
        if (
            self.start_time
            and self.end_time
            and self.end_time <= self.start_time
        ):
            raise ValueError("end_time must be after start_time")

        return self


# ---------------------------------------------------------------------
# Report detail serializer
# ---------------------------------------------------------------------

PUBLIC_BASE_URL = os.getenv(
    "PUBLIC_BASE_URL",
    "",
).strip().rstrip("/")


def _base(request: Request) -> str:
    if PUBLIC_BASE_URL:
        return PUBLIC_BASE_URL + "/"

    base = str(request.base_url)
    host = request.url.hostname or ""

    local = (
        host in ("localhost", "127.0.0.1")
        or host.startswith(("192.168.", "10."))
    )

    if base.startswith("http://") and not local:
        base = "https://" + base[len("http://"):]

    return base


def _iso_utc(dt: datetime | None) -> str | None:
    if dt is None:
        return None

    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)

    return dt.astimezone(timezone.utc).isoformat()


def _find_duplicate(
    db: Session,
    supervisor_id: int,
    project_id: int,
    site_id: int,
    day: date,
    exclude_id: int | None = None,
):
    q = select(Report).where(
        Report.supervisor_id == supervisor_id,
        Report.project_id == project_id,
        Report.site_id == site_id,
        Report.report_date == day,
    )

    if exclude_id is not None:
        q = q.where(Report.id != exclude_id)

    return db.scalars(q.limit(1)).first()


def _photo_url(base_url: str, path: str) -> str:
    path = path.replace("\\", "/").lstrip("/")
    return f"{base_url.rstrip('/')}/{path}" if base_url else f"/{path}"


def _num(v):
    return None if v is None else float(v)


def _report_detail(
    db: Session,
    r: Report,
    base_url: str = "",
) -> dict:
    p = db.get(Project, r.project_id)
    site = db.get(Site, r.site_id)

    events = db.scalars(
        select(ReportEvent)
        .where(ReportEvent.report_id == r.id)
        .order_by(ReportEvent.id.asc())
    ).all()

    created_at = _iso_utc(events[0].at) if events else None

    activities = [
        {
            "description": a.description,
            "quantity": a.quantity or "",
            "location": a.location or "",
        }
        for a in db.scalars(
            select(ReportActivity)
            .where(ReportActivity.report_id == r.id)
            .order_by(ReportActivity.id)
        ).all()
    ]

    equipment = [
        {
            "kind": e.kind or "machine",
            "name": e.name,
            "note": e.details or "",
            "hours": _num(e.hours),
            "trips_sand": e.trips_sand,
            "trips_stones": e.trips_stones,
            "opening": _num(e.fuel_opening),
            "received": _num(e.fuel_received),
            "used": _num(e.fuel_used),
            "equipment_register_id": e.equipment_register_id,
        }
        for e in db.scalars(
            select(ReportEquipment)
            .where(ReportEquipment.report_id == r.id)
            .order_by(ReportEquipment.id)
        ).all()
    ]

    materials = db.scalars(
        select(ReportMaterial)
        .where(ReportMaterial.report_id == r.id)
        .order_by(ReportMaterial.id)
    ).all()

    labour = [
        {
            "role": w.role,
            "count": w.headcount,
            "rate": w.daily_wage,
        }
        for w in db.scalars(
            select(ReportWorker)
            .where(ReportWorker.report_id == r.id)
            .order_by(ReportWorker.id)
        ).all()
    ]

    photos = [
        {
            "url": _photo_url(base_url, ph.path),
            "caption": ph.caption or "",
        }
        for ph in db.scalars(
            select(ReportPhoto)
            .where(ReportPhoto.report_id == r.id)
            .order_by(ReportPhoto.id)
        ).all()
    ]

    work = [
        {
            "boq_item_id": rw.boq_item_id,
            "item_no": str(item.item_no),
            "description": item.description,
            "unit": item.unit,
            "rate": float(item.rate),
            "quantity": float(rw.quantity),
        }
        for rw, item in db.execute(
            select(ReportWork, BoqItem)
            .join(BoqItem, BoqItem.id == ReportWork.boq_item_id)
            .where(ReportWork.report_id == r.id)
            .order_by(BoqItem.item_no)
        ).all()
    ]

    subcontract_work = [
        {
            "contract_item_id": rsw.contract_item_id,
            "item_no": str(ci.item_no),
            "description": ci.description,
            "unit": ci.unit,
            "rate": float(ci.rate),
            "quantity": float(rsw.quantity),
            "contracted_quantity": float(ci.quantity),
        }
        for rsw, ci in db.execute(
            select(ReportSubcontractWork, ProjectContractItem)
            .join(ProjectContractItem, ProjectContractItem.id == ReportSubcontractWork.contract_item_id)
            .where(ReportSubcontractWork.report_id == r.id)
            .order_by(ProjectContractItem.item_no)
        ).all()
    ]

    costs = [
        {
            "category": c.category,
            "description": c.description,
            "unit": c.unit,
            "quantity": float(c.quantity) if c.quantity is not None else None,
            "rate": float(c.rate) if c.rate is not None else None,
            "amount": round(float(c.amount), 2),
        }
        for c in db.scalars(
            select(CostEntry)
            .where(CostEntry.report_id == r.id)
            .order_by(CostEntry.id)
        ).all()
    ]

    return {
        "id": r.code,
        "project_id": p.code if p else "",
        "project_name": p.name if p else "",
        "date": r.report_date.isoformat(),
        "created_at": created_at,
        "site": site.name if site else "",
        "comments": r.notes,
        "start_min": _time_to_minutes(r.start_time),
        "end_min": _time_to_minutes(r.end_time),
        "status": _rep_status_to_flutter(r.status),
        "admin_feedback": r.return_note,
        "tasks": activities,
        "equipment": equipment,
        "materials_received": [
            {
                "name": m.name,
                "quantity": _num(m.quantity),
                "unit": m.unit,
                "material_register_id": m.material_register_id,
            }
            for m in materials
            if m.kind == "received"
        ],
        "materials_used": [
            {
                "name": m.name,
                "quantity": _num(m.quantity),
                "unit": m.unit,
                "material_register_id": m.material_register_id,
            }
            for m in materials
            if m.kind == "used"
        ],
        "labour": labour,
        "challenges": [
            {"description": c}
            for c in (r.challenge or "").split("\n")
            if c.strip()
        ],
        "history": [
            {
                "at": _iso_utc(e.at),
                "action": e.action,
                "note": e.note,
            }
            for e in events
        ],
        "photos": photos,
        "work": work,
        "subcontract_work": subcontract_work,
        "costs": costs,
    }


# ---------------------------------------------------------------------
# Authentication endpoints
# ---------------------------------------------------------------------

@router.post("/login")
def supervisor_login(
    body: LoginIn,
    db: Session = Depends(get_db),
):
    sup = db.scalar(
        select(Supervisor).where(
            Supervisor.email == body.email.strip().lower()
        )
    )

    ok = _verify_any(
        sup.password_hash if sup else None,
        body.password,
    )

    if not ok or not sup:
        raise HTTPException(401, "Incorrect email or password.")

    if not sup.active or sup.status == "pending":
        raise HTTPException(
            403,
            "Your account is not yet activated. Check your email for the invite link.",
        )

    if not sup.password_hash:
        raise HTTPException(
            403,
            "Your account has no password set. Contact your administrator.",
        )

    if sup.password_hash.startswith("pbkdf2$"):
        sup.password_hash = hash_password(body.password)
        db.commit()

    return _token_out(sup)


@router.get("/me")
def supervisor_me(
    sup: Supervisor = Depends(get_current_supervisor),
):
    return {
        "id": sup.id,
        "code": sup.code,
        "name": sup.name,
        "email": sup.email,
        "phone": sup.phone,
    }


@router.post("/change-password")
def supervisor_change_password(
    body: ChangePasswordIn,
    sup: Supervisor = Depends(get_authenticated_supervisor),
    db: Session = Depends(get_db),
):
    if not _verify_any(sup.password_hash, body.current_password):
        raise HTTPException(
            400,
            "The current password is not correct.",
        )

    if body.new_password == body.current_password:
        raise HTTPException(
            422,
            "The new password must be different from the current one.",
        )

    problems = password_problems(body.new_password, sup.email)

    if problems:
        raise HTTPException(
            422,
            "The new password needs: " + "; ".join(problems) + ".",
        )

    sup.password_hash = hash_password(body.new_password)
    sup.must_change_password = False
    sup.token_version += 1  # invalidate all other sessions

    db.commit()

    return {"detail": "Password updated."}


# ---------------------------------------------------------------------
# Supervisor project / report / home stats helpers
# ---------------------------------------------------------------------

def _proj_status(s: str | None) -> str:
    if not s:
        return "not_started"

    mapping = {
        "planning": "not_started",
        "active": "active",
        "on hold": "on_hold",
        "on_hold": "on_hold",
        "completed": "completed",
        "cancelled": "cancelled",
    }

    return mapping.get(s.strip().lower(), "not_started")


def _get_assigned_project(
    db: Session,
    sup: Supervisor,
    project_code: str,
) -> Project:
    """Find a project by code and confirm it is assigned to this supervisor."""
    project = db.scalar(
        select(Project)
        .join(
            ProjectSupervisor,
            ProjectSupervisor.project_id == Project.id,
        )
        .where(
            Project.code == project_code,
            ProjectSupervisor.supervisor_id == sup.id,
        )
    )

    if not project:
        raise HTTPException(
            403,
            "This project is not assigned to you.",
        )

    return project


@router.get("/wage-categories")
def supervisor_wage_categories(
    project: str,
    sup: Supervisor = Depends(get_current_supervisor),
    db: Session = Depends(get_db),
):
    p = _get_assigned_project(db, sup, project)

    categories = db.scalars(
        select(ProjectLaborCategory)
        .where(
            ProjectLaborCategory.project_id == p.id,
            ProjectLaborCategory.is_active.is_(True),
        )
        .order_by(ProjectLaborCategory.name)
    ).all()

    return [
        {
            "id": category.id,
            "name": category.name,
            "role": category.name,
            "daily_wage": category.daily_wage,
            "rate": category.daily_wage,
        }
        for category in categories
    ]


@router.get("/projects/{project_code}/boq-items")
def supervisor_boq_items(
    project_code: str,
    sup: Supervisor = Depends(get_current_supervisor),
    db: Session = Depends(get_db),
):
    p = _get_assigned_project(db, sup, project_code)
    rows = db.scalars(
        select(BoqItem)
        .where(BoqItem.project_id == p.id)
        .order_by(BoqItem.item_no)
    ).all()
    return [
        {
            "id": row.id,
            "item_no": str(row.item_no),
            "description": row.description,
            "unit": row.unit,
            "rate": float(row.rate),
        }
        for row in rows
    ]


@router.get("/projects/{project_code}/contract-items")
def supervisor_contract_items(
    project_code: str,
    sup: Supervisor = Depends(get_current_supervisor),
    db: Session = Depends(get_db),
):
    p = _get_assigned_project(db, sup, project_code)
    rows = db.scalars(
        select(ProjectContractItem)
        .where(ProjectContractItem.project_id == p.id)
        .order_by(ProjectContractItem.item_no)
    ).all()
    return [
        {
            "id": row.id,
            "item_no": str(row.item_no),
            "description": row.description,
            "unit": row.unit,
            "rate": float(row.rate),
            "contracted_quantity": float(row.quantity),
        }
        for row in rows
    ]


@router.get("/projects/{project_code}/equipment-register")
def supervisor_equipment_register(
    project_code: str,
    sup: Supervisor = Depends(get_current_supervisor),
    db: Session = Depends(get_db),
):
    """Return equipment register entries for an assigned project."""
    p = _get_assigned_project(db, sup, project_code)

    rows = db.scalars(
        select(EquipmentRegister)
        .where(EquipmentRegister.project_id == p.id)
        .order_by(EquipmentRegister.name)
    ).all()

    return [
        {
            "id": row.id,
            "project_id": row.project_id,
            "name": row.name,
            "plate_no": row.plate_no,
            "unit": row.unit,
            "quantity": float(row.quantity),
            "unit_price": float(row.unit_price),
            "amount": float(row.quantity) * float(row.unit_price),
        }
        for row in rows
    ]


@router.get("/projects/{project_code}/material-register")
def supervisor_material_register(
    project_code: str,
    sup: Supervisor = Depends(get_current_supervisor),
    db: Session = Depends(get_db),
):
    """Return material register entries for an assigned project."""
    p = _get_assigned_project(db, sup, project_code)

    rows = db.scalars(
        select(MaterialRegister)
        .where(MaterialRegister.project_id == p.id)
        .order_by(MaterialRegister.description)
    ).all()

    return [
        {
            "id": row.id,
            "project_id": row.project_id,
            "description": row.description,
            "unit": row.unit,
            "opening_stock": float(row.opening_stock),
        }
        for row in rows
    ]


@router.get("/projects")
def supervisor_projects(
    sup: Supervisor = Depends(get_current_supervisor),
    db: Session = Depends(get_db),
):
    projects = db.scalars(
        select(Project)
        .join(
            ProjectSupervisor,
            ProjectSupervisor.project_id == Project.id,
        )
        .where(ProjectSupervisor.supervisor_id == sup.id)
        .order_by(Project.code)
    ).all()

    return [
        {
            "id": p.code,
            "code": p.code,
            "name": p.name,
            "description": p.location or p.district or "",
            "location": p.location or p.district or "",
            "start_date": (p.start_date or _DATE_MIN).isoformat(),
            "expected_end": (p.end_date or _DATE_MAX).isoformat(),
            "status": _proj_status(p.status),
            "progress": 0.0,
            "sites": [s.name for s in p.sites],
        }
        for p in projects
    ]


@router.get("/reports")
def supervisor_reports(
    request: Request,
    sup: Supervisor = Depends(get_current_supervisor),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        select(Report, Project.code, Project.name, Site.name)
        .join(Project, Project.id == Report.project_id)
        .join(Site, Site.id == Report.site_id)
        .where(Report.supervisor_id == sup.id)
        .order_by(
            Report.report_date.desc(),
            Report.id.desc(),
        )
    ).all()

    return [
        _report_detail(db, r, _base(request))
        for r, _, _, _ in rows
    ]


@router.get("/reports/stats/home")
def supervisor_home_stats(
    sup: Supervisor = Depends(get_current_supervisor),
    db: Session = Depends(get_db),
):
    project_count = db.scalar(
        select(func.count())
        .select_from(ProjectSupervisor)
        .where(ProjectSupervisor.supervisor_id == sup.id)
    ) or 0

    total_reports = db.scalar(
        select(func.count())
        .select_from(Report)
        .where(Report.supervisor_id == sup.id)
    ) or 0

    pending_reports = db.scalar(
        select(func.count())
        .select_from(Report)
        .where(
            Report.supervisor_id == sup.id,
            Report.status == "Pending",
        )
    ) or 0

    approved_reports = db.scalar(
        select(func.count())
        .select_from(Report)
        .where(
            Report.supervisor_id == sup.id,
            Report.status == "Approved",
        )
    ) or 0

    returned_reports = db.scalar(
        select(func.count())
        .select_from(Report)
        .where(
            Report.supervisor_id == sup.id,
            Report.status == "Returned",
        )
    ) or 0

    today = date.today()
    seven_days_ago = today - timedelta(days=6)

    rows = db.execute(
        select(
            Report.report_date,
            func.count(),
        )
        .where(
            Report.supervisor_id == sup.id,
            Report.report_date >= seven_days_ago,
        )
        .group_by(Report.report_date)
        .order_by(Report.report_date)
    ).all()

    reports_per_day = [
        {
            "date": d.isoformat(),
            "count": n,
        }
        for d, n in rows
    ]

    return {
        "total_projects": project_count,
        "active_projects": project_count,
        "draft_count": 0,
        "awaiting_review_count": pending_reports,
        "corrections_count": returned_reports,
        "reports_per_day": reports_per_day,
    }


# ---------------------------------------------------------------------
# Save structured report rows
# ---------------------------------------------------------------------

def save_supervisor_report_lines(
    db: Session,
    rep: Report,
    body: SupervisorReportIn,
):
    """
    Save structured report rows.

    Register IDs are validated before existing equipment/material rows
    are deleted. This prevents invalid references from wiping old rows.

    Free-text equipment and materials remain supported.
    """

    prepared_equipment = []
    prepared_materials = []

    # Validate equipment register references first.
    if body.equipment:
        for e in body.equipment:
            register = None

            if e.equipment_register_id is not None:
                register = db.get(
                    EquipmentRegister,
                    e.equipment_register_id,
                )

                if (
                    not register
                    or register.project_id != rep.project_id
                ):
                    raise HTTPException(
                        400,
                        "Selected equipment does not belong to this project's equipment register.",
                    )

            prepared_equipment.append((e, register))

    # Validate material register references first.
    if body.materials_received or body.materials_used:
        for kind, lines in (
            ("received", body.materials_received),
            ("used", body.materials_used),
        ):
            for m in lines:
                register = None

                if m.material_register_id is not None:
                    register = db.get(
                        MaterialRegister,
                        m.material_register_id,
                    )

                    if (
                        not register
                        or register.project_id != rep.project_id
                    ):
                        raise HTTPException(
                            400,
                            "Selected material does not belong to this project's material register.",
                        )

                prepared_materials.append((kind, m, register))

    # Activities are always replaced.
    db.execute(
        delete(ReportActivity).where(
            ReportActivity.report_id == rep.id
        )
    )

    for a in body.activities:
        db.add(
            ReportActivity(
                report_id=rep.id,
                description=a.description.strip(),
                quantity=(a.quantity or "").strip() or None,
                location=(a.location or "").strip() or None,
            )
        )

    # Equipment rows are replaced only when equipment was submitted.
    if body.equipment:
        db.execute(
            delete(ReportEquipment).where(
                ReportEquipment.report_id == rep.id
            )
        )

        for e, register in prepared_equipment:
            fuel_balance = (
                0.0
                if e.kind == "tool"
                else float(e.opening or 0)
                + float(e.received or 0)
                - float(e.used or 0)
            )

            db.add(
                ReportEquipment(
                    report_id=rep.id,
                    equipment_register_id=(
                        register.id if register else None
                    ),
                    name=(
                        register.name
                        if register
                        else e.name.strip()
                    ),
                    details=(e.note or "").strip() or None,
                    hours=e.hours or 0,
                    fuel_received=float(e.received or 0),
                    fuel_used=float(e.used or 0),
                    fuel_balance=fuel_balance,
                    kind=e.kind,
                    trips_sand=e.trips_sand,
                    trips_stones=e.trips_stones,
                    fuel_opening=(
                        float(e.opening)
                        if e.opening is not None
                        else None
                    ),
                )
            )

    # Material rows are replaced only when materials were submitted.
    if body.materials_received or body.materials_used:
        db.execute(
            delete(ReportMaterial).where(
                ReportMaterial.report_id == rep.id
            )
        )

        for kind, m, register in prepared_materials:
            db.add(
                ReportMaterial(
                    report_id=rep.id,
                    material_register_id=(
                        register.id if register else None
                    ),
                    kind=kind,
                    name=(
                        register.description
                        if register
                        else m.name.strip()
                    ),
                    quantity=m.quantity or 0,
                    unit=(
                        register.unit
                        if register
                        else (m.unit or "").strip()
                    ),
                )
            )

    # BOQ work lines
    if body.work:
        db.execute(delete(ReportWork).where(ReportWork.report_id == rep.id))
        for w in body.work:
            item = db.get(BoqItem, w.boq_item_id)
            if not item or item.project_id != rep.project_id:
                raise HTTPException(400, "A BOQ item does not belong to this project.")
            db.add(ReportWork(
                report_id=rep.id,
                boq_item_id=w.boq_item_id,
                quantity=w.quantity,
            ))

    # Subcontract work lines
    if body.subcontract_work:
        db.execute(delete(ReportSubcontractWork).where(ReportSubcontractWork.report_id == rep.id))
        for s in body.subcontract_work:
            item = db.get(ProjectContractItem, s.contract_item_id)
            if not item or item.project_id != rep.project_id:
                raise HTTPException(400, "A contract item does not belong to this project.")
            db.add(ReportSubcontractWork(
                report_id=rep.id,
                contract_item_id=s.contract_item_id,
                quantity=s.quantity,
            ))

    # Preserve the existing worker wage snapshot logic.
    if body.workers:
        existing_workers = db.scalars(
            select(ReportWorker).where(
                ReportWorker.report_id == rep.id
            )
        ).all()

        previous_workers = {
            row.role.strip().casefold(): {
                "role": row.role,
                "daily_wage": row.daily_wage,
                "labor_category_id": row.labor_category_id,
            }
            for row in existing_workers
        }

        active_categories = db.scalars(
            select(ProjectLaborCategory).where(
                ProjectLaborCategory.project_id == rep.project_id,
                ProjectLaborCategory.is_active.is_(True),
            )
        ).all()

        categories_by_name = {
            category.name.strip().casefold(): category
            for category in active_categories
        }

        prepared_workers = []
        seen_roles = set()

        for w in body.workers:
            role_key = w.role.strip().casefold()

            if not role_key:
                raise HTTPException(
                    400,
                    "Worker category cannot be blank.",
                )

            if role_key in seen_roles:
                raise HTTPException(
                    400,
                    f"Duplicate worker category: {w.role.strip()}.",
                )

            seen_roles.add(role_key)
            previous = previous_workers.get(role_key)

            if previous:
                saved_role = previous["role"]
                official_rate = previous["daily_wage"]
                category_id = previous["labor_category_id"]
            else:
                category = categories_by_name.get(role_key)

                if not category:
                    raise HTTPException(
                        400,
                        f"'{w.role.strip()}' is not an active worker category for this project. Refresh the category list.",
                    )

                saved_role = category.name
                official_rate = category.daily_wage
                category_id = category.id

            prepared_workers.append(
                ReportWorker(
                    report_id=rep.id,
                    role=saved_role,
                    headcount=w.count,
                    daily_wage=official_rate,
                    labor_category_id=category_id,
                )
            )

        db.execute(
            delete(ReportWorker).where(
                ReportWorker.report_id == rep.id
            )
        )

        db.add_all(prepared_workers)


# ---------------------------------------------------------------------
# Photo synchronization
# ---------------------------------------------------------------------

def sync_photos(
    db: Session,
    rep: Report,
    refs: list[PhotoRef],
) -> list[str]:
    keep = {
        os.path.basename(x.url.split("?")[0]): (
            x.caption or ""
        ).strip()[:200]
        for x in refs
    }

    removed: list[str] = []

    for ph in db.scalars(
        select(ReportPhoto).where(
            ReportPhoto.report_id == rep.id
        )
    ).all():
        name = os.path.basename(ph.path)

        if name in keep:
            ph.caption = keep[name]
        else:
            removed.append(ph.path)
            db.delete(ph)

    return removed


# ---------------------------------------------------------------------
# Create report
# ---------------------------------------------------------------------

@router.post("/reports", status_code=201)
def supervisor_create_report(
    request: Request,
    body: SupervisorReportIn,
    sup: Supervisor = Depends(get_current_supervisor),
    db: Session = Depends(get_db),
):
    assignments = db.scalars(
        select(ProjectSupervisor).where(
            ProjectSupervisor.supervisor_id == sup.id
        )
    ).all()

    if not assignments:
        raise HTTPException(
            403,
            "No project is assigned to you. Contact your administrator.",
        )

    if len(assignments) == 1:
        p = db.get(Project, assignments[0].project_id)
    else:
        assigned = [
            x
            for x in (
                db.get(Project, a.project_id)
                for a in assignments
            )
            if x
        ]

        wanted = (body.project or "").strip().lower()

        p = next(
            (
                x
                for x in assigned
                if wanted
                and wanted in (x.code.lower(), x.name.lower())
            ),
            None,
        )

        if not p:
            raise HTTPException(
                400,
                "You are assigned to several projects: "
                + ", ".join(x.code for x in assigned)
                + ". Choose the project in the report form.",
            )

    if not p:
        raise HTTPException(
            404,
            "Your assigned project was not found.",
        )

    site = db.scalar(
        select(Site).where(
            Site.project_id == p.id,
            func.lower(Site.name) == body.site.strip().lower(),
        )
    )

    if not site:
        site_names = [s.name for s in p.sites]

        raise HTTPException(
            404,
            "This site does not belong to the project. "
            f"Sites: {', '.join(site_names) or 'none'}",
        )

    if body.report_date > date.today() + timedelta(days=1):
        raise HTTPException(
            422,
            "report_date: a report can't be dated in the future.",
        )

    dup = _find_duplicate(
        db,
        sup.id,
        p.id,
        site.id,
        body.report_date,
    )

    if dup:
        raise HTTPException(
            409,
            f"A report for {p.code}, {site.name} on "
            f"{body.report_date.isoformat()} already exists "
            f"({dup.code}). Open it and edit it instead.",
        )

    r = Report(
        code="TMP-" + uuid.uuid4().hex[:10],
        project_id=p.id,
        site_id=site.id,
        supervisor_id=sup.id,
        report_date=body.report_date,
        activity=body.activity.strip(),
        status=body.status,
        notes=(body.notes or "").strip() or None,
        start_time=body.start_time,
        end_time=body.end_time,
        challenge=(body.challenge or "").strip() or None,
    )

    db.add(r)
    db.flush()

    count = db.scalar(
        select(func.count()).select_from(Report)
    ) or 0

    r.code = f"RPT-{count:04d}"

    if body.status == "Pending":
        log_event(db, r, "submitted", sup.email)

    save_supervisor_report_lines(db, r, body)

    db.commit()
    db.refresh(r)

    return _report_detail(db, r, _base(request))


# ---------------------------------------------------------------------
# Get one report
# ---------------------------------------------------------------------

@router.get("/reports/{code}")
def supervisor_get_report(
    code: str,
    request: Request,
    sup: Supervisor = Depends(get_current_supervisor),
    db: Session = Depends(get_db),
):
    r = find_report(db, code)

    if r.supervisor_id != sup.id:
        raise HTTPException(
            403,
            "You can only view your own reports.",
        )

    return _report_detail(db, r, _base(request))


# ---------------------------------------------------------------------
# Update and resubmit report
# ---------------------------------------------------------------------

@router.put("/reports/{code}")
def supervisor_update_report(
    code: str,
    request: Request,
    body: SupervisorReportIn,
    sup: Supervisor = Depends(get_current_supervisor),
    db: Session = Depends(get_db),
):
    r = find_report(db, code)

    if r.supervisor_id != sup.id:
        raise HTTPException(
            403,
            "You can only edit your own reports.",
        )

    if r.status not in ("Draft", "Returned"):
        raise HTTPException(
            409,
            "Only a draft or returned report can be edited.",
        )

    was_returned = r.status == "Returned"

    p = db.get(Project, r.project_id)

    if not p:
        raise HTTPException(
            404,
            "The report's project was not found.",
        )

    site = db.scalar(
        select(Site).where(
            Site.project_id == p.id,
            func.lower(Site.name) == body.site.strip().lower(),
        )
    )

    if not site:
        site_names = [s.name for s in p.sites]

        raise HTTPException(
            404,
            "This site does not belong to the project. "
            f"Sites: {', '.join(site_names) or 'none'}",
        )

    if body.report_date > date.today() + timedelta(days=1):
        raise HTTPException(
            422,
            "report_date: a report can't be dated in the future.",
        )

    dup = _find_duplicate(
        db,
        sup.id,
        r.project_id,
        site.id,
        body.report_date,
        exclude_id=r.id,
    )

    if dup:
        raise HTTPException(
            409,
            f"Another report for {p.code}, {site.name} on "
            f"{body.report_date.isoformat()} already exists ({dup.code}).",
        )

    r.site_id = site.id
    r.report_date = body.report_date
    r.activity = body.activity.strip()
    r.notes = (body.notes or "").strip() or None
    r.start_time = body.start_time
    r.end_time = body.end_time
    r.challenge = (body.challenge or "").strip() or None

    if was_returned:
        if body.status == "Pending":
            r.status = "Pending"
            r.return_note = None
            r.reviewed_at = None
            r.reviewed_by = None

            log_event(
                db,
                r,
                "resubmitted",
                sup.email,
            )
    else:
        r.status = body.status

        if body.status == "Pending":
            log_event(
                db,
                r,
                "submitted",
                sup.email,
            )

    save_supervisor_report_lines(db, r, body)

    removed = (
        sync_photos(db, r, body.photos)
        if body.photos is not None
        else []
    )

    db.commit()

    for path in removed:
        try:
            os.remove(path)
        except OSError:
            pass

    db.refresh(r)

    return _report_detail(db, r, _base(request))


# ---------------------------------------------------------------------
# Submit report
# ---------------------------------------------------------------------

@router.post("/reports/{code}/submit")
def supervisor_submit_report(
    code: str,
    request: Request,
    sup: Supervisor = Depends(get_current_supervisor),
    db: Session = Depends(get_db),
):
    r = find_report(db, code)

    if r.supervisor_id != sup.id:
        raise HTTPException(
            403,
            "You can only submit your own reports.",
        )

    if r.status != "Draft":
        raise HTTPException(
            409,
            "Only a draft report can be submitted.",
        )

    r.status = "Pending"

    log_event(
        db,
        r,
        "submitted",
        sup.email,
    )

    db.commit()
    db.refresh(r)

    return _report_detail(db, r, _base(request))


# ---------------------------------------------------------------------
# Upload report photo
# ---------------------------------------------------------------------

UPLOAD_DIR = "uploads/reports"
os.makedirs(UPLOAD_DIR, exist_ok=True)

ALLOWED_PHOTO_EXT = {
    ".jpg",
    ".jpeg",
    ".png",
    ".webp",
    ".heic",
    ".heif",
}

MAX_PHOTO_BYTES = 15 * 1024 * 1024

_PHOTO_MIME = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".heic": "image/heic",
    ".heif": "image/heif",
}


@router.post("/reports/{code}/photos")
def supervisor_upload_photo(
    code: str,
    request: Request,
    photo: UploadFile = File(...),
    caption: str = Form(default=""),
    sup: Supervisor = Depends(get_current_supervisor),
    db: Session = Depends(get_db),
):
    r = find_report(db, code)

    if r.supervisor_id != sup.id:
        raise HTTPException(
            403,
            "You can only upload photos to your own reports.",
        )

    ext = os.path.splitext(photo.filename or "")[1].lower() or ".jpg"

    if ext not in ALLOWED_PHOTO_EXT:
        raise HTTPException(
            422,
            "Only image files (JPG, PNG, WEBP, HEIC) can be uploaded.",
        )

    data = photo.file.read(MAX_PHOTO_BYTES + 1)

    if not data:
        raise HTTPException(
            422,
            "The photo file is empty.",
        )

    if len(data) > MAX_PHOTO_BYTES:
        raise HTTPException(
            413,
            "The photo is too large (maximum 15 MB).",
        )

    file_name = f"{r.code}_{os.urandom(8).hex()}{ext}"
    file_path = f"{UPLOAD_DIR}/{file_name}"

    try:
        with open(file_path, "wb") as buffer:
            buffer.write(data)
    except OSError:
        pass

    cap = (caption or "").strip()[:200]

    db.add(
        ReportPhoto(
            report_id=r.id,
            path=file_path,
            caption=cap,
            content_type=_PHOTO_MIME.get(ext, "image/jpeg"),
            data=data,
        )
    )

    db.commit()

    return {
        "url": _photo_url(_base(request), file_path),
        "caption": cap,
    }


# ---------------------------------------------------------------------
# Public report photo serving
# ---------------------------------------------------------------------

photo_router = APIRouter()


@photo_router.get(
    "/uploads/reports/{name}",
    include_in_schema=False,
)
def serve_report_photo(
    name: str,
    db: Session = Depends(get_db),
):
    name = os.path.basename(name)
    path = f"{UPLOAD_DIR}/{name}"

    headers = {
        "Cache-Control": "public, max-age=86400",
    }

    if os.path.isfile(path):
        return FileResponse(
            path,
            headers=headers,
        )

    ph = db.scalar(
        select(ReportPhoto).where(
            ReportPhoto.path == path
        )
    )

    if ph is not None and ph.data:
        return Response(
            content=bytes(ph.data),
            media_type=ph.content_type or "image/jpeg",
            headers=headers,
        )

    raise HTTPException(
        404,
        "Photo not found.",
    )
