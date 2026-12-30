import re
import re
import uuid
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query, Request, UploadFile, File, Form
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.orm import Session, joinedload
from .auth import admin_only
from .db import get_db
from .costing import APPROVED, CATEGORIES, cost_events, period_args, require_approved_report, totals_by_project
from .security import hash_password, now, password_problems, verify_password
from .models import AdminSettings, AdminUser, AuditLog, AuthToken, BoqBill, BoqItem, BoqSection, BoqSubsection, BoqVerifiedProgress, CostEntry, Invoice, InvoiceLine, Project, ProjectSupervisor, Report, ReportActivity, ReportEquipment, ReportEvent, ReportMaterial, ReportPhoto, ReportWork, ReportWorkVerification, ReportWorker, Site, Supervisor, WorkerCategory, ProjectRate, ProjectLaborCategory, EquipmentRegister, MaterialRegister, ProjectContractItem, ReportSubcontractWork
from .email_service import send_invite

router = APIRouter(prefix="/api/admin", dependencies=[Depends(admin_only)])
Status = Literal["Planning", "Active", "On Hold", "Completed"]
ALL_CATEGORIES = CATEGORIES  # equipment, labour, materials, other, subcontractors (see costing.py)

class ProjectIn(BaseModel):
    name: str
    project_type: str
    client: str
    consultant: str | None = None
    location: str
    start_date: date
    end_date: date  # expected completion
    status: Status = "Planning"
    supervisor_ids: list[int] = []
    sites: int = Field(ge=1, le=50)
    contract_value: int = Field(gt=0, le=10**12)
    @field_validator("name", "project_type", "client", "location")
    @classmethod
    def clean(cls, v: str, info):
        v = v.strip()
        if len(v) < (3 if info.field_name == "name" else 2):
            raise ValueError("is too short")
        if len(v) > {"name": 120, "project_type": 80, "client": 160, "location": 200}[info.field_name]:
            raise ValueError("is too long")
        return v
    @field_validator("consultant")
    @classmethod
    def clean_consultant(cls, v):
        v = (v or "").strip()
        if v and not 2 <= len(v) <= 160:
            raise ValueError("must be 2 to 160 characters, or empty")
        return v or None
    @model_validator(mode="after")
    def check_dates(self):
        if self.end_date <= self.start_date:
            raise ValueError("the expected completion date must be after the start date")
        return self

class BoqIn(BaseModel):
    # Tender item codes are text so values such as 1.0 and 1.1 stay exact.
    item_no: str = Field(min_length=1, max_length=50)
    description: str = Field(min_length=2)
    unit: str = Field(min_length=1, max_length=20)
    rate: Decimal = Field(gt=0, le=10**10)
    quantity: Decimal | None = Field(default=None, ge=0, le=10**9)
    section_id: int | None = None
    subsection_id: int | None = None


class BoqSectionIn(BaseModel):
    number: str = Field(default="", max_length=30)
    name: str = Field(min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=500)


class BoqSubsectionIn(BaseModel):
    number: str = Field(default="", max_length=30)
    name: str = Field(min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=500)
class CombinedBoqItemIn(BaseModel):
    item_no: str = Field(min_length=1, max_length=50)
    description: str = Field(min_length=2)
    unit: str = Field(min_length=1, max_length=20)
    quantity: Decimal = Field(ge=0, le=10**9)
    rate: Decimal = Field(gt=0, le=10**10)


class CombinedBoqSubsectionIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    items: list[CombinedBoqItemIn] = Field(min_length=1)


class CombinedBoqSectionIn(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    description: str | None = Field(default=None, max_length=500)
    subsections: list[CombinedBoqSubsectionIn] = Field(min_length=1)


class CombinedBoqIn(BaseModel):
    sections: list[CombinedBoqSectionIn] = Field(min_length=1)


class BoqVerifyIn(BaseModel):
    verified_quantity: Decimal = Field(gt=0, le=10**9)
    verification_date: date = Field(default_factory=date.today)
    notes: str | None = Field(default=None, max_length=2000)


class ReportWorkVerifyIn(BaseModel):
    verified_quantity: Decimal = Field(gt=0, le=10**9)
    verification_date: date = Field(default_factory=date.today)
    notes: str | None = Field(default=None, max_length=2000)

# ---------- helpers
def physical_progress(start_date: date | None, end_date: date | None, on: date | None = None) -> float:
    """Physical progress based on elapsed days in the planned project timeline."""
    on = on or date.today()
    if not start_date or not end_date:
        return 0.0

    total_days = (end_date - start_date).days
    if total_days <= 0:
        return 100.0 if on >= end_date else 0.0

    elapsed_days = (on - start_date).days
    elapsed_days = max(0, min(elapsed_days, total_days))

    return round(elapsed_days * 100 / total_days, 6)

def fin_progress(contract: int, earned: int) -> float:
    """Financial progress: turnover (revenue earned) as a share of the contract value, in percent.
    Pass stats()[id]["earned"], NOT the recorded costs. Costs are shown separately as 'spent'."""
    return round(float(earned) * 100 / contract, 1) if contract else 0.0

def stats(db: Session, ids: list[int]) -> dict[int, dict]:
    if not ids:
        return {}
    def q(stmt):
        return {r[0]: r[1] for r in db.execute(stmt).all()}
    # Turnover (revenue earned). For every BOQ item take the larger of
    #   - the quantity in APPROVED supervisor reports, and
    #   - the quantity verified by the admin (manual + on approved reports),
    # then multiply by the BOQ rate. Taking the larger one counts approved
    # reported work without waiting for verification, and never counts the
    # same work twice.
    boq_rows = db.execute(
        select(BoqItem.id, BoqItem.project_id, BoqItem.rate, BoqItem.quantity).where(BoqItem.project_id.in_(ids))
    ).all()
    reported_qty = q(
        select(ReportWork.boq_item_id, func.sum(ReportWork.quantity))
        .join(Report, Report.id == ReportWork.report_id)
        .join(BoqItem, BoqItem.id == ReportWork.boq_item_id)
        .where(BoqItem.project_id.in_(ids), Report.status == APPROVED)
        .group_by(ReportWork.boq_item_id)
    )
    earned = {pid: Decimal("0") for pid in ids}
    for item_id, pid, rate, boq_qty in boq_rows:
        qty = Decimal(str(reported_qty.get(item_id) or 0))
        earned[pid] += qty * Decimal(str(rate or 0))
    reports = q(select(Report.project_id, func.count()).where(Report.project_id.in_(ids)).group_by(Report.project_id))
    approved = q(select(Report.project_id, func.count()).where(Report.project_id.in_(ids), Report.status == APPROVED).group_by(Report.project_id))
    sites = q(select(Site.project_id, func.count()).where(Site.project_id.in_(ids)).group_by(Site.project_id))
    parts = totals_by_project(cost_events(db, ids))
    # Drafts are not billed yet, so they do not count.
    invoiced = q(
        select(Invoice.project_id, func.sum(InvoiceLine.amount))
        .join(InvoiceLine, InvoiceLine.invoice_id == Invoice.id)
        .where(Invoice.project_id.in_(ids), Invoice.status != "Draft")
        .group_by(Invoice.project_id)
    )
    return {i: dict(invoiced=float(invoiced.get(i) or 0), earned=float(earned.get(i) or 0), spent=sum(parts[i].values()) if i in parts else 0, parts=dict(parts[i]) if i in parts else {}, reports=reports.get(i, 0), approved=approved.get(i, 0), sites=sites.get(i, 0)) for i in ids}

def earned_as_of(db: Session, pid: int, as_of: date | None) -> Decimal:
    """Turnover of one project counting only approved reported work dated on or before `as_of` (None = no limit).
    Used to get turnover inside a date range (earned up to the end date minus earned up to the day before the start date)."""
    def q(stmt):
        return {r[0]: r[1] for r in db.execute(stmt).all()}
    rep_w = [BoqItem.project_id == pid, Report.status == APPROVED]
    if as_of:
        rep_w.append(Report.report_date <= as_of)
    reported_qty = q(
        select(ReportWork.boq_item_id, func.sum(ReportWork.quantity))
        .join(Report, Report.id == ReportWork.report_id)
        .join(BoqItem, BoqItem.id == ReportWork.boq_item_id)
        .where(*rep_w).group_by(ReportWork.boq_item_id)
    )
    total = Decimal("0")
    for item_id, rate, boq_qty in db.execute(select(BoqItem.id, BoqItem.rate, BoqItem.quantity).where(BoqItem.project_id == pid)).all():
        qty = Decimal(str(reported_qty.get(item_id) or 0))
        total += qty * Decimal(str(rate or 0))
    return total

def invoicing_progress(s: dict) -> float:
    """Amount invoiced as a share of the reported work value, in percent."""
    return round(s["invoiced"] * 100 / s["earned"], 1) if s["earned"] > 0 else 0.0

def project_out(p: Project, s: dict) -> dict:
    return dict(id=p.code, name=p.name, project_type=p.project_type, client=p.client, consultant=p.consultant, location=p.location or p.district, start_date=p.start_date, end_date=p.end_date,
                duration_days=(p.end_date - p.start_date).days if p.start_date and p.end_date else None, status=p.status, contract_value=p.contract_value, progress=physical_progress(p.start_date, p.end_date), financial_progress=fin_progress(p.contract_value, s["earned"]), invoicing_progress=invoicing_progress(s), spent=s["spent"],
                sites=s["sites"], reports=s["reports"], supervisor=({"id": p.supervisor.id, "name": p.supervisor.name} if p.supervisor else None),
                supervisors=[{"id": sv.id, "name": sv.name} for sv in p.supervisors])

def next_project_code(db: Session) -> str:
    codes = db.scalars(select(Project.code)).all()
    highest = 0

    for code in codes:
        match = re.fullmatch(r"PRJ-(\d+)", code or "")
        if match:
            highest = max(highest, int(match.group(1)))

    return f"PRJ-{highest + 1:03d}"

def find_project(db: Session, code: str) -> Project:
    p = db.scalar(select(Project).options(joinedload(Project.supervisor)).where(Project.code == code))
    if not p:
        raise HTTPException(404, "Project not found.")
    return p

def check_supervisors(db: Session, ids: list[int]):
    for sid in ids:
        if not db.get(Supervisor, sid):
            raise HTTPException(422, f"Supervisor {sid} does not exist.")

def sync_supervisors(db: Session, p: Project, ids: list[int]):
    db.execute(delete(ProjectSupervisor).where(ProjectSupervisor.project_id == p.id))
    for sid in ids:
        db.add(ProjectSupervisor(project_id=p.id, supervisor_id=sid))
    p.supervisor_id = ids[0] if ids else None

def scope(db: Session, project: str | None, site: str | None):
    pid = sid = None
    if project:
        pid = find_project(db, project).id
        if site:
            s = db.scalar(select(Site).where(Site.project_id == pid, Site.name == site))
            if not s:
                raise HTTPException(404, "Site not found in this project.")
            sid = s.id
    elif site:
        raise HTTPException(400, "Choose a project before choosing a site.")
    return pid, sid

def report_filters(pid, sid, d_from: date | None, d_to: date | None):
    c = []
    if pid: c.append(Report.project_id == pid)
    if sid: c.append(Report.site_id == sid)
    if d_from: c.append(Report.report_date >= d_from)
    if d_to: c.append(Report.report_date <= d_to)
    return c

def page_args(page: int = Query(1, ge=1), size: int = Query(12, ge=1, le=100)):
    return page, size

# ---------- filters / options
@router.get("/filters")
def filters(db: Session = Depends(get_db)):
    projects = db.scalars(select(Project).options(joinedload(Project.sites)).order_by(Project.code)).unique().all()
    return {"projects": [{"id": p.code, "name": p.name, "sites": [s.name for s in p.sites],
                          "supervisorIds": sorted({s.id for s in p.supervisors} | ({p.supervisor_id} if p.supervisor_id else set()))}
                         for p in projects],
            "supervisors": [{"id": s.id, "name": s.name} for s in db.scalars(select(Supervisor).where(Supervisor.active).order_by(Supervisor.name))]}

# ---------- projects
@router.get("/projects")
def list_projects(search: str = "", status: Status | None = None, pa=Depends(page_args), db: Session = Depends(get_db)):
    page, size = pa
    cond = []
    if search.strip():
        like = f"%{search.strip()}%"
        cond.append(or_(Project.name.ilike(like), Project.code.ilike(like), Project.district.ilike(like), Project.location.ilike(like), Project.client.ilike(like)))
    if status: cond.append(Project.status == status)
    total = db.scalar(select(func.count()).select_from(Project).where(*cond)) or 0
    rows = db.scalars(select(Project).options(joinedload(Project.supervisor)).where(*cond).order_by(Project.id).offset((page - 1) * size).limit(size)).all()
    st = stats(db, [p.id for p in rows])
    return {"items": [project_out(p, st[p.id]) for p in rows], "total": total, "page": page, "size": size}

@router.post("/projects", status_code=201)
def create_project(body: ProjectIn, db: Session = Depends(get_db)):
    check_supervisors(db, body.supervisor_ids)
    if db.scalar(select(Project.id).where(func.lower(Project.name) == body.name.lower())):
        raise HTTPException(409, "A project with this name already exists.")
    p = Project(code="TMP-" + uuid.uuid4().hex[:10], name=body.name, district=body.location[:60], status=body.status, contract_value=body.contract_value,
                supervisor_id=body.supervisor_ids[0] if body.supervisor_ids else None,
                project_type=body.project_type, client=body.client, consultant=body.consultant, location=body.location, start_date=body.start_date, end_date=body.end_date)
    p.sites = [Site(name=f"Site {i}") for i in range(1, body.sites + 1)]
    db.add(p); db.flush()
    p.code = next_project_code(db)
    db.flush()
    sync_supervisors(db, p, body.supervisor_ids)
    seed_project_labor_categories(db, p)
    db.commit()
    return project_out(find_project(db, p.code), stats(db, [p.id])[p.id])

@router.get("/projects/{code}")
def get_project(code: str, db: Session = Depends(get_db)):
    p = find_project(db, code)
    return project_out(p, stats(db, [p.id])[p.id])

@router.put("/projects/{code}")
def update_project(code: str, body: ProjectIn, db: Session = Depends(get_db)):
    p = find_project(db, code)
    check_supervisors(db, body.supervisor_ids)
    if db.scalar(select(Project.id).where(func.lower(Project.name) == body.name.lower(), Project.id != p.id)):
        raise HTTPException(409, "A project with this name already exists.")
    num = lambda s: int(s.name.split()[-1])
    used = {r for r in db.scalars(select(Report.site_id).where(Report.project_id == p.id).distinct())}
    max_used = max([num(s) for s in p.sites if s.id in used], default=0)
    if body.sites < max_used:
        raise HTTPException(409, f"Reports already exist for Site {max_used}. Keep at least {max_used} sites.")
    have = max([num(s) for s in p.sites], default=0)
    for i in range(have + 1, body.sites + 1):
        p.sites.append(Site(name=f"Site {i}"))
    for s in [s for s in p.sites if num(s) > body.sites]:
        p.sites.remove(s)
    p.name, p.district, p.status, p.contract_value = body.name, body.location[:60], body.status, body.contract_value
    p.project_type, p.client, p.consultant, p.location, p.start_date, p.end_date = body.project_type, body.client, body.consultant, body.location, body.start_date, body.end_date
    sync_supervisors(db, p, body.supervisor_ids)
    db.commit()
    db.expire_all()
    return project_out(find_project(db, code), stats(db, [p.id])[p.id])

@router.delete("/projects/{code}", status_code=204)
def delete_project(code: str, db: Session = Depends(get_db)):
    p = find_project(db, code)
    n = db.scalar(select(func.count()).select_from(Report).where(Report.project_id == p.id)) or 0
    if n:
        raise HTTPException(409, f"This project has {n} reports, so it can't be deleted. Set its status to Completed or On Hold instead.")
    db.delete(p); db.commit()

@router.get("/projects/{code}/sites")
def project_sites(code: str, db: Session = Depends(get_db)):
    p = find_project(db, code)
    agg = {r[0]: (r[1], r[2]) for r in db.execute(select(Report.site_id, func.count(), func.max(Report.report_date)).where(Report.project_id == p.id).group_by(Report.site_id)).all()}
    return [{"name": s.name, "reports": agg.get(s.id, (0, None))[0], "last_report": agg.get(s.id, (0, None))[1]} for s in p.sites]

def find_boq(db: Session, bid: int) -> BoqItem:
    item = db.get(BoqItem, bid)
    if not item:
        raise HTTPException(404, "BOQ item not found.")
    return item


def find_boq_section(db: Session, sid: int) -> BoqSection:
    section = db.get(BoqSection, sid)
    if not section:
        raise HTTPException(404, "BOQ section not found.")
    return section


def validate_boq_assignment(
    db: Session,
    project_id: int,
    section_id: int | None,
    subsection_id: int | None,
):
    if subsection_id is not None and section_id is None:
        raise HTTPException(422, "Choose a section before choosing a subsection.")

    if section_id is not None:
        section = db.get(BoqSection, section_id)
        if not section or section.project_id != project_id:
            raise HTTPException(422, "The selected section does not belong to this project.")

    if subsection_id is not None:
        subsection = db.get(BoqSubsection, subsection_id)
        if not subsection or subsection.section_id != section_id:
            raise HTTPException(422, "The selected subsection does not belong to this section.")


def ensure_boq_number_free(
    db: Session,
    project_id: int,
    item_no: str,
    section_id: int | None,
    exclude_id: int | None = None,
):
    """The same item number may appear in different sections, but not twice
    inside the same section (or twice among unassigned items)."""
    conditions = [
        BoqItem.project_id == project_id,
        BoqItem.item_no == item_no.strip(),
    ]
    conditions.append(
        BoqItem.section_id.is_(None) if section_id is None else BoqItem.section_id == section_id
    )
    if exclude_id is not None:
        conditions.append(BoqItem.id != exclude_id)

    if db.scalar(select(BoqItem.id).where(*conditions).limit(1)):
        raise HTTPException(
            409,
            "This item number is already used in the same section. "
            "Use a different number, or put the item in another section.",
        )


def boq_item_no_locked(db: Session, bid: int) -> bool:
    has_report = db.scalar(
        select(ReportWork.id).where(ReportWork.boq_item_id == bid).limit(1)
    )
    has_manual_verification = db.scalar(
        select(BoqVerifiedProgress.id).where(BoqVerifiedProgress.boq_item_id == bid).limit(1)
    )
    return bool(has_report or has_manual_verification)


def plain(value) -> str:
    """A number as plain text. str() can give "0E-10", which the pages cannot read."""
    text = format(Decimal(str(value)), "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def boq_out(
    db: Session,
    item: BoqItem,
    done: Decimal = Decimal("0"),
    reports: int = 0,
    verified_done: Decimal = Decimal("0"),
) -> dict:
    section = db.get(BoqSection, item.section_id) if item.section_id else None
    subsection = db.get(BoqSubsection, item.subsection_id) if item.subsection_id else None

    rate = Decimal(str(item.rate))
    done = Decimal(str(done or 0))
    verified_done = Decimal(str(verified_done or 0))
    quantity = Decimal(str(item.quantity)) if item.quantity is not None else None

    return dict(
        id=item.id,
        item_no_locked=boq_item_no_locked(db, item.id),
        item_no=str(item.item_no),
        description=item.description,
        unit=item.unit,
        rate=plain(rate),
        quantity=plain(quantity) if quantity is not None else None,
        section_id=item.section_id,
        subsection_id=item.subsection_id,
        section_name=section.name if section else None,
        subsection_name=subsection.name if subsection else None,
        quantity_done=plain(done),
        amount_done=plain(done * rate),
        verified_quantity=plain(verified_done),
        verified_amount=plain(verified_done * rate),
        reports=reports,
    )


def boq_report_totals(db: Session, bid: int):
    row = db.execute(
        select(func.coalesce(func.sum(ReportWork.quantity), 0), func.count())
        .join(Report, Report.id == ReportWork.report_id)
        .where(ReportWork.boq_item_id == bid, Report.status == APPROVED)
    ).one()
    return Decimal(str(row[0] or 0)), int(row[1] or 0)


def boq_verified_total(db: Session, bid: int) -> Decimal:
    manual_total = db.scalar(
        select(func.coalesce(func.sum(BoqVerifiedProgress.verified_quantity), 0))
        .where(BoqVerifiedProgress.boq_item_id == bid)
    ) or 0

    report_total = db.scalar(
        select(func.coalesce(func.sum(ReportWorkVerification.verified_quantity), 0))
        .join(ReportWork, ReportWork.id == ReportWorkVerification.report_work_id)
        .where(ReportWork.boq_item_id == bid)
    ) or 0

    return Decimal(str(manual_total)) + Decimal(str(report_total))
# ---------- BOQ sections and subsections

@router.get("/projects/{code}/boq-sections")
def list_boq_sections(code: str, db: Session = Depends(get_db)):
    project = find_project(db, code)
    sections = db.scalars(
        select(BoqSection)
        .where(BoqSection.project_id == project.id)
        .order_by(BoqSection.sort_order, BoqSection.id)
    ).all()

    result = []
    for section in sections:
        subsections = db.scalars(
            select(BoqSubsection)
            .where(BoqSubsection.section_id == section.id)
            .order_by(BoqSubsection.sort_order, BoqSubsection.id)
        ).all()

        result.append({
            "id": section.id,
            "project_id": section.project_id,
            "number": section.number or "",
            "name": section.name,
            "description": section.description,
            "sort_order": section.sort_order,
            "subsections": [
                {
                    "id": sub.id,
                    "section_id": sub.section_id,
                    "number": sub.number or "",
                    "name": sub.name,
                    "description": sub.description,
                    "sort_order": sub.sort_order,
                }
                for sub in subsections
            ],
        })

    return result


@router.post("/projects/{code}/boq-sections", status_code=201)
def add_boq_section(code: str, body: BoqSectionIn, db: Session = Depends(get_db)):
    project = find_project(db, code)
    next_order = (
        db.scalar(
            select(func.max(BoqSection.sort_order))
            .where(BoqSection.project_id == project.id)
        ) or 0
    ) + 1

    section = BoqSection(
        project_id=project.id,
        number=body.number.strip(),
        name=body.name.strip(),
        description=(body.description or "").strip() or None,
        sort_order=next_order,
    )
    db.add(section)
    db.commit()
    db.refresh(section)

    return {
        "id": section.id,
        "project_id": section.project_id,
        "number": section.number or "",
        "name": section.name,
        "description": section.description,
        "sort_order": section.sort_order,
        "subsections": [],
    }


@router.put("/boq-sections/{sid}")
def update_boq_section(sid: int, body: BoqSectionIn, db: Session = Depends(get_db)):
    section = find_boq_section(db, sid)
    section.number = body.number.strip()
    section.name = body.name.strip()
    section.description = (body.description or "").strip() or None
    db.commit()
    return {
        "id": section.id,
        "number": section.number or "",
        "name": section.name,
        "description": section.description,
    }


@router.delete("/boq-sections/{sid}", status_code=204)
def delete_boq_section(sid: int, db: Session = Depends(get_db)):
    section = find_boq_section(db, sid)
    db.delete(section)
    db.commit()


@router.post("/boq-sections/{sid}/subsections", status_code=201)
def add_boq_subsection(sid: int, body: BoqSubsectionIn, db: Session = Depends(get_db)):
    section = find_boq_section(db, sid)
    next_order = (
        db.scalar(
            select(func.max(BoqSubsection.sort_order))
            .where(BoqSubsection.section_id == sid)
        ) or 0
    ) + 1

    subsection = BoqSubsection(
        section_id=section.id,
        number=body.number.strip(),
        name=body.name.strip(),
        description=(body.description or "").strip() or None,
        sort_order=next_order,
    )
    db.add(subsection)
    db.commit()
    db.refresh(subsection)

    return {
        "id": subsection.id,
        "section_id": subsection.section_id,
        "number": subsection.number or "",
        "name": subsection.name,
        "description": subsection.description,
        "sort_order": subsection.sort_order,
    }


@router.put("/boq-subsections/{ssid}")
def update_boq_subsection(ssid: int, body: BoqSubsectionIn, db: Session = Depends(get_db)):
    subsection = db.get(BoqSubsection, ssid)
    if not subsection:
        raise HTTPException(404, "BOQ subsection not found.")

    subsection.number = body.number.strip()
    subsection.name = body.name.strip()
    subsection.description = (body.description or "").strip() or None
    db.commit()
    return {
        "id": subsection.id,
        "section_id": subsection.section_id,
        "number": subsection.number or "",
        "name": subsection.name,
        "description": subsection.description,
    }


@router.delete("/boq-subsections/{ssid}", status_code=204)
def delete_boq_subsection(ssid: int, db: Session = Depends(get_db)):
    subsection = db.get(BoqSubsection, ssid)
    if not subsection:
        raise HTTPException(404, "BOQ subsection not found.")
    db.delete(subsection)
    db.commit()


# ---------- BOQ items and bills

@router.get("/projects/{code}/boq-bills")
def list_boq_bills(code: str, db: Session = Depends(get_db)):
    project = find_project(db, code)
    bills = db.scalars(
        select(BoqBill)
        .where(BoqBill.project_id == project.id)
        .order_by(BoqBill.sort_order, BoqBill.bill_number, BoqBill.id)
    ).all()

    result = []
    for bill in bills:
        count = db.scalar(
            select(func.count()).select_from(BoqItem)
            .where(BoqItem.bill_id == bill.id)
        ) or 0
        result.append({
            "id": bill.id,
            "bill_number": bill.bill_number,
            "name": bill.name,
            "sort_order": bill.sort_order,
            "item_count": count,
        })
    return result


@router.get("/projects/{code}/boq-items")
def list_boq(code: str, db: Session = Depends(get_db)):
    project = find_project(db, code)

    items = db.scalars(
        select(BoqItem)
        .where(BoqItem.project_id == project.id)
        .order_by(BoqItem.section_id, BoqItem.subsection_id, BoqItem.item_no, BoqItem.id)
    ).all()

    result = []
    for item in items:
        done, reports = boq_report_totals(db, item.id)
        verified = boq_verified_total(db, item.id)
        result.append(boq_out(db, item, done, reports, verified))

    return result


@router.post("/projects/{code}/boq-items", status_code=201)
def add_boq(code: str, body: BoqIn, db: Session = Depends(get_db)):
    project = find_project(db, code)
    validate_boq_assignment(db, project.id, body.section_id, body.subsection_id)

    ensure_boq_number_free(db, project.id, body.item_no, body.section_id)

    item = BoqItem(
        project_id=project.id,
        item_no=body.item_no.strip(),
        description=body.description.strip(),
        unit=body.unit.strip(),
        rate=body.rate,
        quantity=body.quantity,
        section_id=body.section_id,
        subsection_id=body.subsection_id,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return boq_out(db, item)


@router.post("/projects/{code}/boq/complete", status_code=201)
def create_complete_boq(
    code: str,
    body: CombinedBoqIn,
    db: Session = Depends(get_db),
):
    project = find_project(db, code)

    # Every submitted section is new, so only repeats inside one section
    # matter. The same number may appear in different sections.
    for section in body.sections:
        numbers = [
            item.item_no.strip()
            for subsection in section.subsections
            for item in subsection.items
        ]
        repeated = sorted({n for n in numbers if numbers.count(n) > 1})
        if repeated:
            raise HTTPException(
                409,
                f"Item numbers repeated inside section '{section.name}': "
                f"{', '.join(repeated)}",
            )

    next_section_order = (
        db.scalar(
            select(func.max(BoqSection.sort_order)).where(
                BoqSection.project_id == project.id
            )
        ) or 0
    ) + 1

    created_sections = []

    try:
        for section_data in body.sections:
            section = BoqSection(
                project_id=project.id,
                name=section_data.name.strip(),
                description=(section_data.description or "").strip() or None,
                sort_order=next_section_order,
            )
            db.add(section)
            db.flush()

            created_subsections = []

            for subsection_order, subsection_data in enumerate(
                section_data.subsections, start=1
            ):
                subsection = BoqSubsection(
                    section_id=section.id,
                    name=subsection_data.name.strip(),
                    description=(subsection_data.description or "").strip() or None,
                    sort_order=subsection_order,
                )
                db.add(subsection)
                db.flush()

                created_items = []

                for item_data in subsection_data.items:
                    item = BoqItem(
                        project_id=project.id,
                        section_id=section.id,
                        subsection_id=subsection.id,
                        item_no=item_data.item_no.strip(),
                        description=item_data.description.strip(),
                        unit=item_data.unit.strip(),
                        quantity=item_data.quantity,
                        rate=item_data.rate,
                    )
                    db.add(item)
                    db.flush()

                    created_items.append({
                        "id": item.id,
                        "item_no": item.item_no,
                        "description": item.description,
                        "unit": item.unit,
                        "quantity": item.quantity,
                        "rate": item.rate,
                    })

                created_subsections.append({
                    "id": subsection.id,
                    "name": subsection.name,
                    "sort_order": subsection.sort_order,
                    "items": created_items,
                })

            created_sections.append({
                "id": section.id,
                "name": section.name,
                "sort_order": section.sort_order,
                "subsections": created_subsections,
            })

            next_section_order += 1

        db.commit()

    except Exception:
        db.rollback()
        raise

    return {
        "project_id": project.id,
        "sections": created_sections,
    }

@router.put("/boq-items/{bid}")
def update_boq(bid: int, body: BoqIn, db: Session = Depends(get_db)):
    item = find_boq(db, bid)
    validate_boq_assignment(db, item.project_id, body.section_id, body.subsection_id)

    if body.item_no != item.item_no:
        if boq_item_no_locked(db, bid):
            raise HTTPException(409, "Tender code is locked because this item has report or verification history.")

    if body.item_no != item.item_no or body.section_id != item.section_id:
        ensure_boq_number_free(db, item.project_id, body.item_no, body.section_id, exclude_id=bid)

    if body.item_no != item.item_no:
        item.item_no = body.item_no.strip()
    item.description = body.description.strip()
    item.unit = body.unit.strip()
    item.rate = body.rate
    item.quantity = body.quantity
    item.section_id = body.section_id
    item.subsection_id = body.subsection_id

    db.commit()
    done, reports = boq_report_totals(db, bid)
    verified = boq_verified_total(db, bid)
    return boq_out(db, item, done, reports, verified)


@router.delete("/boq-items/{bid}", status_code=204)
def delete_boq(bid: int, db: Session = Depends(get_db)):
    item = find_boq(db, bid)

    if db.scalar(select(InvoiceLine.id).where(InvoiceLine.boq_item_id == bid).limit(1)):
        raise HTTPException(409, "This item is on an invoice, so it cannot be deleted.")

    count = db.scalar(
        select(func.count())
        .select_from(ReportWork)
        .where(ReportWork.boq_item_id == bid)
    ) or 0

    if count:
        raise HTTPException(
            409,
            f"This item is used in {count} report lines, so it cannot be deleted.",
        )

    db.delete(item)
    db.commit()

@router.post("/boq-items/{bid}/verify", status_code=201)
def verify_boq_progress(
    bid: int,
    body: BoqVerifyIn,
    db: Session = Depends(get_db),
    admin: AdminUser = Depends(admin_only),
):
    item = find_boq(db, bid)

    if body.verification_date > date.today():
        raise HTTPException(422, "Verification date cannot be in the future.")

    current_verified = boq_verified_total(db, bid)
    new_total = current_verified + body.verified_quantity

    record = BoqVerifiedProgress(
        boq_item_id=bid,
        verified_quantity=body.verified_quantity,
        verification_date=body.verification_date,
        verified_by=(admin.email or "admin")[:160],
        notes=(body.notes or "").strip() or None,
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    done, reports = boq_report_totals(db, bid)
    verified = boq_verified_total(db, bid)

    return {
        "id": record.id,
        "boq_item_id": bid,
        "verified_quantity": str(record.verified_quantity),
        "verification_date": record.verification_date,
        "verified_by": record.verified_by,
        "notes": record.notes,
        "total_verified_quantity": str(verified),
        "item": boq_out(db, item, done, reports, verified),
    }


@router.post("/reports/{code}/work/{work_id}/verify", status_code=201)
def verify_report_work(
    code: str,
    work_id: int,
    body: ReportWorkVerifyIn,
    db: Session = Depends(get_db),
    admin: AdminUser = Depends(admin_only),
):
    report = find_report(db, code)

    if report.status != APPROVED:
        raise HTTPException(409, "Only approved reports can have work quantities verified.")

    work = db.get(ReportWork, work_id)
    if not work or work.report_id != report.id:
        raise HTTPException(404, "Work line not found in this report.")

    if body.verification_date > date.today():
        raise HTTPException(422, "Verification date cannot be in the future.")

    line_verified = db.scalar(
        select(func.coalesce(func.sum(ReportWorkVerification.verified_quantity), 0))
        .where(ReportWorkVerification.report_work_id == work.id)
    ) or 0
    line_verified = Decimal(str(line_verified))
    reported_quantity = Decimal(str(work.quantity))
    line_remaining = max(Decimal("0"), reported_quantity - line_verified)

    if body.verified_quantity > line_remaining:
        raise HTTPException(
            422,
            f"Verified quantity exceeds the remaining reported quantity. Remaining: {line_remaining:g}.",
        )

    item = find_boq(db, work.boq_item_id)
    current_boq_verified = boq_verified_total(db, item.id)
    new_boq_total = current_boq_verified + body.verified_quantity

    record = ReportWorkVerification(
        report_work_id=work.id,
        verified_quantity=body.verified_quantity,
        verification_date=body.verification_date,
        verified_by=(admin.email or "admin")[:160],
        notes=(body.notes or "").strip() or None,
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    updated_line_total = line_verified + body.verified_quantity
    updated_line_remaining = max(Decimal("0"), reported_quantity - updated_line_total)

    return {
        "id": record.id,
        "report": report.code,
        "report_work_id": work.id,
        "boq_item_id": item.id,
        "verified_quantity": str(record.verified_quantity),
        "line_verified_quantity": str(updated_line_total),
        "line_reported_quantity": str(reported_quantity),
        "line_remaining_quantity": str(updated_line_remaining),
        "total_boq_verified_quantity": str(boq_verified_total(db, item.id)),
        "verification_date": record.verification_date,
        "verified_by": record.verified_by,
        "notes": record.notes,
    }
# ---------- supervisors
class SupervisorIn(BaseModel):
    name: str
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=160)
    phone: str = Field(pattern=r"^\+?\d{9,15}$")
    @field_validator("name")
    @classmethod
    def clean_name(cls, v: str):
        v = v.strip()
        if len(v) < 3:
            raise ValueError("is too short")
        return v

def sup_stats(db: Session, ids: list[int]) -> dict[int, dict]:
    if not ids:
        return {}

    pr = {
        r[0]: r[1]
        for r in db.execute(
            select(
                ProjectSupervisor.supervisor_id,
                func.count(func.distinct(ProjectSupervisor.project_id)),
            )
            .where(ProjectSupervisor.supervisor_id.in_(ids))
            .group_by(ProjectSupervisor.supervisor_id)
        ).all()
    }

    rp = {
        r[0]: (r[1], r[2])
        for r in db.execute(
            select(
                Report.supervisor_id,
                func.count(),
                func.max(Report.report_date),
            )
            .where(Report.supervisor_id.in_(ids))
            .group_by(Report.supervisor_id)
        ).all()
    }

    return {
        i: dict(
            projects=pr.get(i, 0),
            reports=rp.get(i, (0, None))[0],
            last_report=rp.get(i, (0, None))[1],
        )
        for i in ids
    }

def sup_out(s: Supervisor, st: dict) -> dict:
    return dict(id=s.id, code=s.code, name=s.name, email=s.email, phone=s.phone, active=s.active, **st)

def find_supervisor(db: Session, sid: int) -> Supervisor:
    s = db.get(Supervisor, sid)
    if not s:
        raise HTTPException(404, "Supervisor not found.")
    return s

def email_taken(db: Session, email: str, except_id: int | None = None) -> bool:
    q = select(Supervisor.id).where(func.lower(Supervisor.email) == email.strip().lower())
    if except_id:
        q = q.where(Supervisor.id != except_id)
    return db.scalar(q) is not None

@router.get("/supervisors")
def list_supervisors(search: str = "", pa=Depends(page_args), db: Session = Depends(get_db)):
    page, size = pa
    cond = []
    if search.strip():
        like = f"%{search.strip()}%"
        cond.append(or_(Supervisor.name.ilike(like), Supervisor.email.ilike(like), Supervisor.phone.ilike(like)))
    total = db.scalar(select(func.count()).select_from(Supervisor).where(*cond)) or 0
    rows = db.scalars(select(Supervisor).where(*cond).order_by(Supervisor.name).offset((page - 1) * size).limit(size)).all()
    st = sup_stats(db, [s.id for s in rows])
    return {"items": [sup_out(s, st[s.id]) for s in rows], "total": total, "page": page, "size": size}

@router.post("/supervisors", status_code=201)
def create_supervisor(body: SupervisorIn, db: Session = Depends(get_db)):
    from .password_reset import create_invite_token
    if email_taken(db, body.email):
        raise HTTPException(409, "A supervisor with this email already exists.")
    s = Supervisor(
        name=body.name, email=body.email.strip(), phone=body.phone,
        active=True, status="pending", password_hash=None, must_change_password=False,
    )
    db.add(s); db.flush()
    count = db.scalar(select(func.count()).select_from(Supervisor)) or 0
    s.code = f"SUP-{count:03d}"
    db.flush()
    token = create_invite_token(db, s)
    db.add(AuditLog(supervisor_id=s.id, event="invite_sent"))
    db.commit()
    try:
        send_invite(s.name, s.email, token)
    except Exception:
        pass  # account created; email failure is non-fatal
    return sup_out(s, sup_stats(db, [s.id])[s.id])

@router.get("/supervisors/{sid}")
def get_supervisor(sid: int, db: Session = Depends(get_db)):
    s = find_supervisor(db, sid)
    projects = db.scalars(
        select(Project)
        .join(ProjectSupervisor, ProjectSupervisor.project_id == Project.id)
        .where(ProjectSupervisor.supervisor_id == sid)
        .order_by(Project.code)
    ).unique().all()
    pst = stats(db, [p.id for p in projects])
    reports = db.execute(select(Report, Project.name, Site.name).join(Project, Project.id == Report.project_id).join(Site, Site.id == Report.site_id)
                         .where(Report.supervisor_id == sid).order_by(Report.report_date.desc(), Report.id.desc()).limit(200)).all()
    return {**sup_out(s, sup_stats(db, [sid])[sid]),
            "project_list": [dict(id=p.code, name=p.name, district=p.district, status=p.status, progress=physical_progress(p.start_date, p.end_date), financial_progress=fin_progress(p.contract_value, pst[p.id]["earned"]), supervisors=[{"id": sv.id, "name": sv.name} for sv in p.supervisors]) for p in projects],
            "report_list": [dict(id=r.code, date=r.report_date, project_name=pn, site=sn, activity=r.activity, status=r.status) for r, pn, sn in reports]}

@router.put("/supervisors/{sid}")
def update_supervisor(sid: int, body: SupervisorIn, db: Session = Depends(get_db)):
    s = find_supervisor(db, sid)
    if email_taken(db, body.email, sid):
        raise HTTPException(409, "A supervisor with this email already exists.")
    s.name, s.email, s.phone = body.name, body.email.strip(), body.phone
    db.commit()
    return sup_out(s, sup_stats(db, [sid])[sid])

class ActiveIn(BaseModel):
    active: bool

@router.patch("/supervisors/{sid}/active")
def set_supervisor_active(sid: int, body: ActiveIn, db: Session = Depends(get_db)):
    s = find_supervisor(db, sid)
    s.active = body.active
    db.commit()
    return sup_out(s, sup_stats(db, [sid])[sid])

@router.delete("/supervisors/{sid}", status_code=204)
def delete_supervisor(sid: int, db: Session = Depends(get_db)):
    s = find_supervisor(db, sid)
    st = sup_stats(db, [sid])[sid]
    if st["projects"] or st["reports"]:
        raise HTTPException(409, f"This supervisor has {st['projects']} projects and {st['reports']} reports, so the account can't be deleted. Deactivate it instead.")
    db.delete(s); db.commit()

class ResetPasswordIn(BaseModel):
    password: str = Field(min_length=8, max_length=128)

@router.post("/supervisors/{sid}/reset-password")
def reset_supervisor_password(sid: int, body: ResetPasswordIn, db: Session = Depends(get_db)):
    s = find_supervisor(db, sid)
    problems = password_problems(body.password, s.email)
    if problems:
        raise HTTPException(422, "The password needs: " + "; ".join(problems) + ".")
    s.password_hash = hash_password(body.password)
    s.token_version += 1
    db.commit()
    return {"detail": f"Password reset for {s.name}."}

@router.post("/supervisors/{sid}/resend-invite")
def resend_invite(sid: int, db: Session = Depends(get_db)):
    from .password_reset import create_invite_token
    s = find_supervisor(db, sid)
    if s.status != "pending":
        raise HTTPException(400, "This supervisor has already activated their account.")
    token = create_invite_token(db, s)
    db.add(AuditLog(supervisor_id=s.id, event="invite_sent", detail="resent"))
    db.commit()
    try:
        send_invite(s.name, s.email, token)
    except Exception as e:
        raise HTTPException(502, f"Account ready but email failed: {e}") from e
    return {"detail": "Invite email resent."}

# ---------- reports
@router.get("/reports")
def list_reports(project: str | None = None, site: str | None = None, date_from: date | None = None, date_to: date | None = None, status: Literal["Pending", "Approved", "Returned"] | None = None, search: str = "", sort: Literal["asc", "desc"] = "desc", pa=Depends(page_args), db: Session = Depends(get_db)):
    page, size = pa
    order = Report.code.asc() if sort == "asc" else Report.code.desc()
    pid, sid = scope(db, project, site)
    cond = report_filters(pid, sid, date_from, date_to)
    if status: cond.append(Report.status == status)
    if search.strip():
        like = f"%{search.strip()}%"
        cond.append(or_(Report.code.ilike(like), Report.activity.ilike(like)))
    total = db.scalar(select(func.count()).select_from(Report).where(*cond)) or 0
    rows = db.execute(select(Report, Project.code, Project.name, Site.name, Supervisor.name).join(Project, Project.id == Report.project_id).join(Site, Site.id == Report.site_id)
                      .outerjoin(Supervisor, Supervisor.id == Report.supervisor_id).where(*cond).order_by(order).offset((page - 1) * size).limit(size)).all()
    return {"items": [dict(id=r.code, date=r.report_date, project_id=pc, project_name=pn, site=sn, supervisor=sup, activity=r.activity, status=r.status, return_note=r.return_note) for r, pc, pn, sn, sup in rows], "total": total, "page": page, "size": size}

class WorkLine(BaseModel):
    boq_item_id: int
    quantity: float = Field(gt=0, le=10**9)

class CostLine(BaseModel):
    category: str = Field(min_length=2, max_length=40)  # the cost name
    description: str = Field(min_length=2, max_length=200)
    unit: Literal["m", "m2", "m3", "kg", "Ls", "pcs"]
    quantity: Decimal = Field(gt=0, le=10**9)
    rate: Decimal = Field(gt=0, le=10**10)

class ActivityLine(BaseModel):
    description: str = Field(min_length=2, max_length=500)
    quantity: float = Field(default=0, ge=0, le=10**9)
    location: str | None = Field(default=None, max_length=200)

class EquipmentLine(BaseModel):
    kind: Literal["Machine", "Truck", "Tool"] = "Machine"
    equipment_register_id: int | None = None
    name: str = Field(min_length=2, max_length=120)
    details: str | None = Field(default=None, max_length=200)
    hours: float = Field(default=0, ge=0, le=24)
    trips_sand: int = Field(default=0, ge=0, le=100000)
    trips_stones: int = Field(default=0, ge=0, le=100000)
    fuel_opening: float = Field(default=0, ge=0, le=100000)
    fuel_received: float = Field(default=0, ge=0, le=100000)
    fuel_used: float = Field(default=0, ge=0, le=100000)

class MaterialLine(BaseModel):
    kind: Literal["received", "used"]
    material_register_id: int | None = None
    name: str = Field(min_length=2, max_length=100)
    quantity: float = Field(ge=0, le=10**9)
    unit: str = Field(min_length=1, max_length=20)

class WorkerLine(BaseModel):
    role: str = Field(min_length=2, max_length=100)
    headcount: int = Field(ge=0, le=10000)
    daily_wage: int = Field(ge=0, le=10**7)

class SubcontractLine(BaseModel):
    contract_item_id: int
    quantity: Decimal = Field(gt=0, lt=10**28)

class ReportIn(BaseModel):
    project: str
    site: str
    supervisor_id: int | None = None
    report_date: date
    activity: str = Field(min_length=2, max_length=120)
    status: Literal["Pending", "Approved", "Returned", "Flagged"] = "Pending"  # accepted for compatibility but ignored: the review workflow sets the status
    notes: str | None = Field(default=None, max_length=2000)
    work: list[WorkLine] = []
    costs: list[CostLine] = []
    start_time: str | None = None
    end_time: str | None = None
    challenge: str | None = Field(default=None, max_length=3000)
    activities: list[ActivityLine] = []
    equipment: list[EquipmentLine] = []
    materials: list[MaterialLine] = []
    workers: list[WorkerLine] = []
    subcontract_work: list[SubcontractLine] = []
    @field_validator("start_time", "end_time")
    @classmethod
    def check_time(cls, v):
        if v and not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", v):
            raise ValueError("use the format HH:MM, for example 07:00")
        return v or None
    @model_validator(mode="after")
    def check_order(self):
        if self.start_time and self.end_time and self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        return self

def ensure_one_report_per_day(db: Session, project_id: int, site_id: int, report_date: date, supervisor_id: int | None, exclude_id: int | None = None) -> None:
    """One report per project, site, supervisor and day. A returned report counts too: correct and resubmit it."""
    q = select(Report.code).where(
        Report.project_id == project_id,
        Report.site_id == site_id,
        Report.report_date == report_date,
        Report.supervisor_id == supervisor_id,
    )
    if exclude_id is not None:
        q = q.where(Report.id != exclude_id)
    existing = db.scalar(q.limit(1))
    if existing:
        raise HTTPException(
            409,
            f"A report for {report_date:%d %b %Y} by this supervisor already exists for this site ({existing}). Edit that report instead of adding a second one.",
        )

def prepare_report(db: Session, body: ReportIn, exclude_id: int | None = None):
    p = find_project(db, body.project)
    site = db.scalar(select(Site).where(Site.project_id == p.id, Site.name == body.site))
    if not site:
        raise HTTPException(422, "site: this project has no such site.")
    if body.supervisor_id is not None and not db.get(Supervisor, body.supervisor_id):
        raise HTTPException(422, "That supervisor does not exist.")
    if body.report_date > date.today() + timedelta(days=1):
        raise HTTPException(422, "report_date: a report can't be dated in the future.")
    ensure_one_report_per_day(db, p.id, site.id, body.report_date, body.supervisor_id, exclude_id)
    ids = [w.boq_item_id for w in body.work]
    if len(set(ids)) != len(ids):
        raise HTTPException(422, "work: each bill of quantities item can be used only once per report.")
    if set(ids) - set(db.scalars(select(BoqItem.id).where(BoqItem.project_id == p.id, BoqItem.id.in_(ids)))):
        raise HTTPException(422, "work: an item does not belong to this project.")

    equipment_ids = {e.equipment_register_id for e in body.equipment if e.equipment_register_id is not None}
    valid_equipment = set(db.scalars(select(EquipmentRegister.id).where(
        EquipmentRegister.project_id == p.id,
        EquipmentRegister.id.in_(equipment_ids),
    ))) if equipment_ids else set()
    if equipment_ids - valid_equipment:
        raise HTTPException(422, "equipment: selected equipment does not belong to this project.")

    material_ids = {m.material_register_id for m in body.materials if m.material_register_id is not None}
    valid_materials = set(db.scalars(select(MaterialRegister.id).where(
        MaterialRegister.project_id == p.id,
        MaterialRegister.id.in_(material_ids),
    ))) if material_ids else set()
    if material_ids - valid_materials:
        raise HTTPException(422, "materials: selected material does not belong to this project.")

    sub_ids = [s.contract_item_id for s in body.subcontract_work]
    if len(set(sub_ids)) != len(sub_ids):
        raise HTTPException(422, "subcontract_work: each contracted item can be used only once per report.")
    if sub_ids:
        valid_sub = set(db.scalars(select(ProjectContractItem.id).where(
            ProjectContractItem.project_id == p.id,
            ProjectContractItem.id.in_(sub_ids),
        )))
        if set(sub_ids) - valid_sub:
            raise HTTPException(422, "subcontract_work: a contracted item does not belong to this project.")

    return p, site

# ---- fuel chain: a machine's closing balance is the next report's opening balance
def _fuel_match(register_id, name: str):
    """Match a machine across reports: by register id, else by (case-insensitive) name."""
    if register_id:
        return ReportEquipment.equipment_register_id == register_id
    return and_(ReportEquipment.equipment_register_id.is_(None),
                func.lower(ReportEquipment.name) == name.strip().lower())

def _before(rep: Report):
    return or_(Report.report_date < rep.report_date,
               and_(Report.report_date == rep.report_date, Report.id < rep.id))

def _after(rep: Report):
    return or_(Report.report_date > rep.report_date,
               and_(Report.report_date == rep.report_date, Report.id > rep.id))


def previous_fuel_balance(db: Session, rep: Report, register_id, name: str) -> Decimal | None:
    """Closing fuel balance of this machine in the latest earlier report of the same project (None if there is no earlier one)."""
    bal = db.scalar(
        select(ReportEquipment.fuel_balance)
        .join(Report, Report.id == ReportEquipment.report_id)
        .where(Report.project_id == rep.project_id, Report.id != rep.id,
               _before(rep), _fuel_match(register_id, name))
        .order_by(Report.report_date.desc(), Report.id.desc())
        .limit(1)
    )
    return Decimal(str(bal)) if bal is not None else None

def rebuild_fuel_chain(db: Session, project_id: int) -> None:
    """Recompute opening/closing fuel for EVERY machine line of a project, in date order.
    Each machine's opening balance is the closing balance of its previous report.
    The first report keeps the opening balance that was typed in.
    Safe to call after any save, delete or status change, from the admin or the supervisor side."""
    db.flush()
    rows = db.execute(
        select(ReportEquipment)
        .join(Report, Report.id == ReportEquipment.report_id)
        .where(Report.project_id == project_id)
        .order_by(Report.report_date, Report.id, ReportEquipment.id)
    ).scalars().all()
    balance: dict[tuple, Decimal] = {}
    for line in rows:
        if (line.kind or "").strip().lower() == "tool":
            continue  # tools use no fuel
        key = ("r", line.equipment_register_id) if line.equipment_register_id else ("n", (line.name or "").strip().lower())
        opening = balance[key] if key in balance else Decimal(str(line.fuel_opening or 0))
        closing = opening + Decimal(str(line.fuel_received or 0)) - Decimal(str(line.fuel_used or 0))
        line.fuel_opening = opening
        line.fuel_balance = closing
        balance[key] = closing

def save_report_lines(db: Session, rep: Report, p: Project, site: Site, body: ReportIn, preserve_work: bool = False):
    if not preserve_work:
        db.execute(delete(ReportWork).where(ReportWork.report_id == rep.id))
    # A save that does not send costs (an older form) keeps the ones already recorded.
    if "costs" in body.model_fields_set:
        db.execute(delete(CostEntry).where(CostEntry.report_id == rep.id))
        for line in body.costs:
            db.add(CostEntry(
                project_id=p.id, report_id=rep.id, site_id=site.id, cost_date=rep.report_date,
                category=line.category.strip(), description=line.description.strip(),
                unit=line.unit, quantity=line.quantity, rate=line.rate,
                amount=(line.quantity * line.rate).quantize(Decimal("0.01")),
            ))
    else:
        for entry in db.scalars(select(CostEntry).where(CostEntry.report_id == rep.id)).all():
            entry.site_id, entry.cost_date = site.id, rep.report_date
    existing_workers = db.scalars(
        select(ReportWorker).where(ReportWorker.report_id == rep.id)
    ).all()
    previous_workers = {
        row.role.strip().casefold(): {
            "role": row.role,
            "daily_wage": row.daily_wage,
            "labor_category_id": row.labor_category_id,
        }
        for row in existing_workers
    }

    for tbl in (ReportActivity, ReportEquipment, ReportMaterial):
        db.execute(delete(tbl).where(tbl.report_id == rep.id))
    for a in body.activities:
        db.add(ReportActivity(
            report_id=rep.id,
            description=a.description.strip(),
            quantity=a.quantity,
            location=(a.location or "").strip() or None,
        ))
    for e in body.equipment:
        register = db.get(EquipmentRegister, e.equipment_register_id) if e.equipment_register_id else None
        saved_name = (
            f"{register.name} / {register.plate_no}".strip(" /")
            if register else e.name.strip()
        )
        # The form's opening balance is used only on this machine's first report.
        previous = previous_fuel_balance(db, rep, e.equipment_register_id, saved_name)
        opening = previous if previous is not None else Decimal(str(e.fuel_opening))
        calculated_balance = opening + Decimal(str(e.fuel_received)) - Decimal(str(e.fuel_used))

        db.add(ReportEquipment(
            report_id=rep.id,
            equipment_register_id=e.equipment_register_id,
            kind=e.kind,
            name=saved_name,
            details=(e.details or "").strip() or None,
            hours=e.hours,
            trips_sand=e.trips_sand,
            trips_stones=e.trips_stones,
            fuel_opening=opening,
            fuel_received=e.fuel_received,
            fuel_used=e.fuel_used,
            fuel_balance=calculated_balance,
        ))
    for m in body.materials:
        register = db.get(MaterialRegister, m.material_register_id) if m.material_register_id else None
        db.add(ReportMaterial(
            report_id=rep.id,
            material_register_id=m.material_register_id,
            kind=m.kind,
            name=register.description if register else m.name.strip(),
            quantity=m.quantity,
            unit=register.unit if register else m.unit.strip(),
        ))
    active_categories = db.scalars(
        select(ProjectLaborCategory).where(
            ProjectLaborCategory.project_id == p.id,
            ProjectLaborCategory.is_active.is_(True),
        )
    ).all()
    categories_by_name = {
        category.name.strip().casefold(): category
        for category in active_categories
    }

    db.execute(delete(ReportWorker).where(ReportWorker.report_id == rep.id))
    seen_roles = set()
    for w in body.workers:
        role = w.role.strip()
        role_key = role.casefold()

        if role_key in seen_roles:
            raise HTTPException(400, f"Duplicate worker category: {role}.")
        seen_roles.add(role_key)

        previous = previous_workers.get(role_key)

        if previous:
            # Keep the historical role, wage, and category reference on report edits.
            saved_role = previous["role"]
            official_rate = previous["daily_wage"]
            category_id = previous["labor_category_id"]
        else:
            category = categories_by_name.get(role_key)
            if not category:
                raise HTTPException(
                    400,
                    f"'{role}' is not an active category for this project. Refresh the category list.",
                )
            saved_role = category.name
            official_rate = category.daily_wage
            category_id = category.id

        db.add(ReportWorker(
            report_id=rep.id,
            role=saved_role,
            headcount=w.headcount,
            daily_wage=official_rate,
            labor_category_id=category_id,
        ))
    for w in body.work:
        boq_item = db.get(BoqItem, w.boq_item_id)
        if not boq_item or boq_item.project_id != p.id:
            raise HTTPException(400, "A BOQ work line does not belong to this project.")
        if boq_item.quantity is None:
            continue

    this_report_sub: dict[int, Decimal] = defaultdict(lambda: Decimal("0"))
    for s_line in body.subcontract_work:
        this_report_sub[s_line.contract_item_id] += Decimal(str(s_line.quantity))
    for contract_item_id, this_qty in this_report_sub.items():
        contract_item = db.get(ProjectContractItem, contract_item_id)
        if not contract_item or contract_item.project_id != p.id:
            raise HTTPException(400, "A subcontracted item does not belong to this project.")
        if contract_item.quantity is None:
            continue

    existing_work = db.scalars(
        select(ReportWork).where(ReportWork.report_id == rep.id)
    ).all()
    existing_by_item = {row.boq_item_id: row for row in existing_work}
    submitted_item_ids = {w.boq_item_id for w in body.work}

    for w in body.work:
        existing = existing_by_item.get(w.boq_item_id)
        if existing:
            existing.quantity = w.quantity
        else:
            db.add(ReportWork(
                report_id=rep.id,
                boq_item_id=w.boq_item_id,
                quantity=w.quantity,
            ))

    for row in existing_work:
        if row.boq_item_id not in submitted_item_ids:
            has_verification = db.scalar(
                select(ReportWorkVerification.id)
                .where(ReportWorkVerification.report_work_id == row.id)
                .limit(1)
            )
            if has_verification:
                raise HTTPException(
                    409,
                    "A BOQ work row with verification history cannot be removed.",
                )
            db.delete(row)

    # Subcontracted work: replaced on every save. The contract rate is copied
    # when the report is approved, not here.
    db.execute(delete(ReportSubcontractWork).where(ReportSubcontractWork.report_id == rep.id))
    for s in body.subcontract_work:
        db.add(ReportSubcontractWork(
            report_id=rep.id,
            contract_item_id=s.contract_item_id,
            quantity=s.quantity,
        ))

def fuel_warnings(db: Session, rep: Report, p: Project, body: ReportIn) -> list[str]:
    """Warn when opening fuel plus received fuel is insufficient for fuel used."""
    out = []

    for e in body.equipment:
        previous = previous_fuel_balance(db, rep, e.equipment_register_id, e.name)
        opening = previous if previous is not None else e.fuel_opening
        calculated = float(opening) + e.fuel_received - e.fuel_used

        if calculated < 0:
            out.append(
                f"{e.name}: calculated fuel balance is {calculated:g} L, "
                "which is below zero."
            )

    return out

def log_event(db: Session, r: Report, action: str, by: str | None, note: str | None = None):
    db.add(ReportEvent(report_id=r.id, action=action, by=by, note=note, at=now()))  # UTC, like every other timestamp

def find_report(db: Session, code: str) -> Report:
    r = db.scalar(select(Report).where(Report.code == code))
    if not r:
        raise HTTPException(404, "Report not found.")
    return r

def report_detail(db: Session, r: Report, base: str = "") -> dict:
    p, site, sup = db.get(Project, r.project_id), db.get(Site, r.site_id), (db.get(Supervisor, r.supervisor_id) if r.supervisor_id else None)

    work = db.execute(
        select(ReportWork.id, ReportWork.boq_item_id, BoqItem.item_no, BoqItem.description, BoqItem.unit, BoqItem.rate, ReportWork.quantity)
        .join(BoqItem, BoqItem.id == ReportWork.boq_item_id)
        .where(ReportWork.report_id == r.id)
        .order_by(BoqItem.item_no)
    ).all()

    work_ids = [row[0] for row in work]
    verification_rows = []
    if work_ids:
        verification_rows = db.scalars(
            select(ReportWorkVerification)
            .where(ReportWorkVerification.report_work_id.in_(work_ids))
            .order_by(ReportWorkVerification.verification_date, ReportWorkVerification.id)
        ).all()

    verification_by_work = defaultdict(list)
    for v in verification_rows:
        verification_by_work[v.report_work_id].append(v)

    work_details = []
    for work_id, boq_item_id, item_no, description, unit, rate, quantity in work:
        history = verification_by_work[work_id]

        reported = Decimal(str(quantity))
        rate_decimal = Decimal(str(rate))
        verified = sum(
            (Decimal(str(v.verified_quantity)) for v in history),
            Decimal("0"),
        )
        remaining = max(Decimal("0"), reported - verified)

        work_details.append(dict(
            id=work_id,
            boq_item_id=boq_item_id,
            item_no=item_no,
            description=description,
            unit=unit,
            rate=plain(rate_decimal),
            quantity=plain(reported),
            amount=plain(reported * rate_decimal),
            verified_quantity=plain(verified),
            remaining_quantity=plain(remaining),
            verification_history=[
                dict(
                    id=v.id,
                    verified_quantity=str(Decimal(str(v.verified_quantity))),
                    verification_date=v.verification_date,
                    verified_by=v.verified_by,
                    notes=v.notes,
                )
                for v in history
            ],
        ))
    costs = db.scalars(
        select(CostEntry).where(CostEntry.report_id == r.id).order_by(CostEntry.id)
    ).all()

    return dict(
        id=r.code,
        project=p.code,
        project_name=p.name,
        site=site.name,
        supervisor_id=r.supervisor_id,
        supervisor=sup.name if sup else None,
        report_date=r.report_date,
        activity=r.activity,
        status=r.status,
        notes=r.notes,
        return_note=r.return_note,
        reviewed_at=r.reviewed_at,
        reviewed_by=r.reviewed_by,
        work=work_details,
        costs=[dict(category=c.category, description=c.description, unit=c.unit,
                    quantity=float(c.quantity) if c.quantity is not None else None,
                    rate=float(c.rate) if c.rate is not None else None,
                    amount=round(float(c.amount), 2)) for c in costs],
        start_time=r.start_time,
        end_time=r.end_time,
        challenge=r.challenge,
        activities=[
            a.description for a in db.scalars(
                select(ReportActivity).where(ReportActivity.report_id == r.id).order_by(ReportActivity.id)
            )
        ],
        equipment=[
            dict(name=e.name, details=e.details, hours=float(e.hours), fuel_opening=float(e.fuel_opening or 0),
                 fuel_received=float(e.fuel_received), fuel_used=float(e.fuel_used),
                 fuel_balance=float(e.fuel_balance), kind=e.kind,
                 equipment_register_id=e.equipment_register_id,
                 trips_sand=e.trips_sand, trips_stones=e.trips_stones,
                 rate_snapshot=e.rate_snapshot, rate_unit=e.rate_unit, rate_source=e.rate_source)
            for e in db.scalars(select(ReportEquipment).where(ReportEquipment.report_id == r.id).order_by(ReportEquipment.id))
        ],
        materials=[
            dict(kind=m.kind, name=m.name, quantity=float(m.quantity), unit=m.unit,
                 material_register_id=m.material_register_id,
                 rate_snapshot=m.rate_snapshot, rate_source=m.rate_source)
            for m in db.scalars(select(ReportMaterial).where(ReportMaterial.report_id == r.id).order_by(ReportMaterial.id))
        ],
        workers=[
            dict(role=w.role, headcount=w.headcount, daily_wage=w.daily_wage, amount=w.headcount * w.daily_wage)
            for w in db.scalars(select(ReportWorker).where(ReportWorker.report_id == r.id).order_by(ReportWorker.id))
        ],
        subcontract_work=[
            dict(
                id=line.id,
                contract_item_id=line.contract_item_id,
                item_no=item.item_no,
                description=item.description,
                unit=item.unit,
                section_id=item.section_id,
                subsection_id=item.subsection_id,
                quantity=str(line.quantity),
                rate=str(line.rate_snapshot if line.rate_snapshot is not None else item.rate),
                amount=plain(line.quantity * (line.rate_snapshot if line.rate_snapshot is not None else item.rate)),
                contracted_quantity=str(item.quantity),
            )
            for line, item in db.execute(
                select(ReportSubcontractWork, ProjectContractItem)
                .join(ProjectContractItem, ProjectContractItem.id == ReportSubcontractWork.contract_item_id)
                .where(ReportSubcontractWork.report_id == r.id)
                .order_by(ProjectContractItem.item_no, ReportSubcontractWork.id)
            ).all()
        ],
        activity_details=[
            dict(description=a.description, quantity=a.quantity, location=a.location)
            for a in db.scalars(select(ReportActivity).where(ReportActivity.report_id == r.id).order_by(ReportActivity.id))
        ],
        photos=[
            dict(url=f"{base}/{ph.path.lstrip('/')}", caption=ph.caption)
            for ph in db.scalars(select(ReportPhoto).where(ReportPhoto.report_id == r.id).order_by(ReportPhoto.id))
        ],
    )

@router.get("/projects/{code}/fuel-balances")
def fuel_balances(code: str, as_of: date | None = None, exclude: str | None = None, db: Session = Depends(get_db)):
    """Closing fuel balance per machine = the opening balance of the next report.
    as_of:   balances from reports dated on or before this day.
    exclude: code of the report being edited. Only reports BEFORE it count, so a report never
             becomes its own opening balance."""
    p = find_project(db, code)
    q = (select(ReportEquipment.equipment_register_id, ReportEquipment.name, ReportEquipment.fuel_balance)
         .join(Report, Report.id == ReportEquipment.report_id)
         .where(Report.project_id == p.id)
         .order_by(Report.report_date.desc(), Report.id.desc(), ReportEquipment.id.desc()))
    if exclude:
        edited = find_report(db, exclude)
        day = as_of or edited.report_date
        q = q.where(Report.id != edited.id,
                    or_(Report.report_date < day, and_(Report.report_date == day, Report.id < edited.id)))
    elif as_of:
        q = q.where(Report.report_date <= as_of)
    seen, out = set(), []
    for rid, name, bal in db.execute(q).all():
        key = ("r", rid) if rid else ("n", (name or "").strip().lower())
        if key in seen:
            continue
        seen.add(key)
        out.append(dict(equipment_register_id=rid, name=name, opening_balance=float(bal or 0)))
    return out

@router.post("/reports", status_code=201)
def create_report(body: ReportIn, db: Session = Depends(get_db), admin: AdminUser = Depends(admin_only)):
    p, site = prepare_report(db, body)
    r = Report(code="TMP-" + uuid.uuid4().hex[:10], project_id=p.id, site_id=site.id, supervisor_id=body.supervisor_id, report_date=body.report_date,
               activity=body.activity.strip(), status="Pending", notes=(body.notes or "").strip() or None, start_time=body.start_time, end_time=body.end_time, challenge=(body.challenge or "").strip() or None)
    db.add(r); db.flush()
    count = db.scalar(select(func.count()).select_from(Report)) or 0
    r.code = f"RPT-{count:04d}"
    save_report_lines(db, r, p, site, body)
    rebuild_fuel_chain(db, p.id)
    log_event(db, r, "submitted", admin.email)
    warnings = fuel_warnings(db, r, p, body)
    db.commit()
    return {**report_detail(db, r), "warnings": warnings}

@router.post("/reports/{code}/photos")
async def upload_admin_report_photo(
    code: str,
    photo: UploadFile = File(...),
    caption: str | None = Form(default=None),
    db: Session = Depends(get_db),
    admin: AdminUser = Depends(admin_only),
):
    r = find_report(db, code)

    allowed = {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp",
    }
    content_type = (photo.content_type or "").lower()
    if content_type not in allowed:
        raise HTTPException(415, "Only JPG, PNG, and WEBP images are allowed.")

    data = await photo.read(15 * 1024 * 1024 + 1)
    if len(data) > 15 * 1024 * 1024:
        raise HTTPException(413, "Image must be 15 MB or smaller.")
    if not data:
        raise HTTPException(400, "The uploaded image is empty.")

    filename = f"{code}_{uuid.uuid4().hex}{allowed[content_type]}"
    photo_record = ReportPhoto(
        report_id=r.id,
        path=f"uploads/reports/{filename}",
        caption=(caption or "").strip()[:200] or None,
        content_type=content_type,
        data=data,
    )
    db.add(photo_record)
    db.commit()
    db.refresh(photo_record)
    return {"id": photo_record.id, "caption": photo_record.caption}


@router.get("/reports/{code}")
def get_report(code: str, request: Request, db: Session = Depends(get_db)):
    return report_detail(db, find_report(db, code), str(request.base_url).rstrip("/"))

@router.put("/reports/{code}")
def update_report(code: str, body: ReportIn, db: Session = Depends(get_db), admin: AdminUser = Depends(admin_only)):
    r = find_report(db, code)
    has_verified_work = db.scalar(
        select(ReportWorkVerification.id)
        .join(ReportWork, ReportWork.id == ReportWorkVerification.report_work_id)
        .where(ReportWork.report_id == r.id)
        .limit(1)
    )
    if has_verified_work:
        raise HTTPException(409, "This report has verified work quantities and cannot be changed. Its verification history must be preserved.")

    if body.project != db.get(Project, r.project_id).code:
        raise HTTPException(400, "A report's project can't be changed. Delete it and create a new one.")
    p, site = prepare_report(db, body, exclude_id=r.id)
    r.site_id, r.supervisor_id, r.report_date, r.activity = site.id, body.supervisor_id, body.report_date, body.activity.strip()
    if r.status == "Returned":  # a corrected report is resubmitted into the same record, never duplicated
        action, note = "resubmitted", None
    elif r.status == "Approved":
        action, note = "edited", "Edited after approval, so it needs to be approved again."
    else:
        action, note = "edited", None
    r.status, r.return_note, r.reviewed_at, r.reviewed_by = "Pending", None, None, None
    log_event(db, r, action, admin.email, note)
    r.notes = (body.notes or "").strip() or None
    r.start_time, r.end_time, r.challenge = body.start_time, body.end_time, (body.challenge or "").strip() or None
    save_report_lines(db, r, p, site, body, preserve_work=True)
    rebuild_fuel_chain(db, p.id)
    warnings = fuel_warnings(db, r, p, body)
    db.commit()
    return {**report_detail(db, r), "warnings": warnings}

@router.delete("/reports/{code}", status_code=204)
def delete_report(code: str, db: Session = Depends(get_db)):
    r = find_report(db, code)
    has_verified_work = db.scalar(
        select(ReportWorkVerification.id)
        .join(ReportWork, ReportWork.id == ReportWorkVerification.report_work_id)
        .where(ReportWork.report_id == r.id)
        .limit(1)
    )
    if has_verified_work:
        raise HTTPException(409, "This report has verified work quantities and cannot be changed. Its verification history must be preserved.")


    db.execute(delete(ReportWork).where(ReportWork.report_id == r.id))
    db.execute(delete(CostEntry).where(CostEntry.report_id == r.id))

    for tbl in (ReportActivity, ReportEquipment, ReportMaterial, ReportWorker, ReportSubcontractWork, ReportEvent):
        db.execute(delete(tbl).where(tbl.report_id == r.id))

    db.execute(delete(ReportPhoto).where(ReportPhoto.report_id == r.id))

    project_id_for_fuel = r.project_id
    db.delete(r)
    db.flush()
    rebuild_fuel_chain(db, project_id_for_fuel)

    # Temporarily assign unique codes to avoid conflicts during renumbering
    reports = list(db.scalars(select(Report).order_by(Report.id)))

    for report in reports:
        report.code = "TMP-" + uuid.uuid4().hex[:12]

    db.flush()

    # Renumber all remaining reports sequentially
    for index, report in enumerate(reports, start=1):
        report.code = f"RPT-{index:04d}"

    db.commit()

# ---------- work done (bill of quantities, quantity x rate)
@router.get("/work-done")
def work_done(project: str | None = None, site: str | None = None, date_from: date | None = None, date_to: date | None = None, pa=Depends(page_args), db: Session = Depends(get_db)):
    page, size = pa
    pid, sid = scope(db, project, site)
    qty = func.sum(ReportWork.quantity)
    base = (select(Project.code.label("project_id"), Project.name.label("project_name"), BoqItem.item_no, BoqItem.description, BoqItem.unit, qty.label("quantity"), BoqItem.rate, (qty * BoqItem.rate).label("amount")).select_from(ReportWork).join(BoqItem, BoqItem.id == ReportWork.boq_item_id).join(Project, Project.id == BoqItem.project_id).join(Report, Report.id == ReportWork.report_id)
            .where(*report_filters(pid, sid, date_from, date_to), Report.status == APPROVED).group_by(Project.code, Project.name, BoqItem.id, BoqItem.item_no, BoqItem.description, BoqItem.unit, BoqItem.rate))
    sub = base.subquery()
    total = db.scalar(select(func.count()).select_from(sub)) or 0
    amount = db.scalar(select(func.coalesce(func.sum(sub.c.amount), 0))) or 0
    rows = db.execute(base.order_by(Project.code, BoqItem.item_no).offset((page - 1) * size).limit(size)).all()
    return {
        "items": [
            dict(
                project_id=r.project_id,
                project_name=r.project_name,
                item_no=r.item_no,
                description=r.description,
                unit=r.unit,
                quantity=str(r.quantity),
                rate=str(r.rate),
                amount=str(r.amount),
            )
            for r in rows
        ],
        "total": total,
        "total_amount": str(amount),
        "page": page,
        "size": size,
    }

# ---------- finance
def finance_of(p: Project, s: dict) -> dict:
    # spent can be a Decimal and earned a float; do the arithmetic in Decimal.
    spent = Decimal(str(s["spent"]))
    earned = Decimal(str(s["earned"]))
    f_cost = round(spent * p.contract_value / earned) if earned > 0 else None
    return dict(id=p.code, name=p.name, contract_value=p.contract_value, spent=float(spent), earned=float(earned), profit=float(earned - spent), progress=physical_progress(p.start_date, p.end_date),
                forecast_cost=f_cost, forecast_profit=(p.contract_value - f_cost) if f_cost is not None else None)

@router.get("/finance/projects")
def finance_list(search: str = "", pa=Depends(page_args), db: Session = Depends(get_db)):
    page, size = pa
    cond = []
    if search.strip():
        like = f"%{search.strip()}%"
        cond.append(or_(Project.name.ilike(like), Project.code.ilike(like)))
    projects = db.scalars(select(Project).where(*cond)).all()
    st = stats(db, [p.id for p in projects])
    rows = sorted((finance_of(p, st[p.id]) for p in projects), key=lambda r: r["profit"])  # losses first
    tot = lambda k: sum(r[k] for r in rows)
    return {"items": rows[(page - 1) * size: page * size], "total": len(rows), "page": page, "size": size,
            "totals": {"contract_value": tot("contract_value"), "spent": tot("spent"), "earned": tot("earned"), "profit": tot("profit")}}

@router.get("/finance/projects/{code}")
def finance_one(code: str, period: dict = Depends(period_args), db: Session = Depends(get_db)):
    p = find_project(db, code)
    out = finance_of(p, stats(db, [p.id])[p.id])
    a, b = period["from"], period["to"]  # both None = all time (the default, unchanged behaviour)
    parts = totals_by_project(cost_events(db, [p.id], d_from=a, d_to=b)).get(p.id, {})
    if a or b:
        spent = Decimal(str(sum(parts.values())))
        earned = earned_as_of(db, p.id, b) - (earned_as_of(db, p.id, a - timedelta(days=1)) if a else Decimal("0"))
        out.update(spent=float(spent), earned=float(earned), profit=float(earned - spent))
    out["breakdown"] = [{"category": c, "amount": parts.get(c, 0)} for c in ALL_CATEGORIES]
    out["period"] = {"key": period["key"], "from": a, "to": b}
    return out

# ---------- dashboard
@router.get("/dashboard")
def dashboard(db: Session = Depends(get_db)):
    projects = db.scalars(select(Project)).all()
    st = stats(db, [p.id for p in projects])
    progs = [physical_progress(p.start_date, p.end_date) for p in projects]
    per_day = db.execute(select(Report.report_date, func.count()).group_by(Report.report_date).order_by(Report.report_date)).all()
    by_cat: dict[str, int] = {}
    for _, _, cat, amt in cost_events(db, [p.id for p in projects]):
        by_cat[cat] = by_cat.get(cat, 0) + amt
    # Average of each project's invoicing progress
    inv_pcts = [invoicing_progress(st[p.id]) for p in projects]
    avg_invoicing = round(sum(inv_pcts) / len(inv_pcts), 1) if inv_pcts else 0.0
    return {"kpi": {"projects": len(projects), "active": sum(p.status == "Active" for p in projects), "completed": sum(p.status == "Completed" for p in projects),
                    "avg_progress": round(sum(progs) / len(progs)) if progs else 0, "avg_financial_progress": round(
    sum(
        float(fin_progress(p.contract_value, st[p.id]["earned"]))
        for p in projects
    ) / len(projects)
) if projects else 0,
                    "avg_invoicing_progress": avg_invoicing,
                    "reports": db.scalar(select(func.count()).select_from(Report)) or 0,
                    "pending": db.scalar(select(func.count()).select_from(Report).where(Report.status == "Pending")) or 0, "cost": sum(by_cat.values()),
                    "supervisors": db.scalar(select(func.count()).select_from(Supervisor)) or 0, "active_supervisors": db.scalar(select(func.count()).select_from(Supervisor).where(Supervisor.active)) or 0},
            "reports_per_day": [{"date": d, "count": n} for d, n in per_day], "cost_by_category": [{"category": c, "amount": by_cat.get(c, 0)} for c in ALL_CATEGORIES]}

@router.get("/dashboard/progress")
def dashboard_progress(db: Session = Depends(get_db)):
    """Average physical and financial progress at the end of each month (last 12 months at most),
    worked out the same way as the two dashboard circles."""
    projects = db.scalars(select(Project)).all()
    if not projects:
        return []
    today = date.today()
    first = min((p.start_date for p in projects if p.start_date), default=today)
    this_month = today.year * 12 + today.month - 1
    start = max(min(first.year * 12 + first.month - 1, this_month), this_month - 11)
    ids = [p.id for p in projects]
    out = []
    for m in range(start, this_month + 1):
        # the current month is "now", so its point matches the circles
        day = today if m == this_month else date((m + 1) // 12, (m + 1) % 12 + 1, 1) - timedelta(days=1)
        spent: dict[int, float] = defaultdict(float)
        for _, pid, _, amount in cost_events(db, ids, d_to=None if m == this_month else day):
            spent[pid] += float(amount)
        out.append({
            "month": f"{m // 12}-{m % 12 + 1:02d}",
            "physical": round(sum(physical_progress(p.start_date, p.end_date, day) for p in projects) / len(projects), 1),
            "financial": round(sum(float(fin_progress(p.contract_value, spent[p.id])) for p in projects) / len(projects), 1),
        })
    return out

# ---------- Other Costs: entered by hand by Admin (never created from reports)
class CostIn(BaseModel):
    number: int | None = Field(default=None, ge=1)
    category: str = Field(min_length=2, max_length=40)
    description: str = Field(min_length=2, max_length=200)
    cost_date: date
    quantity: float | None = Field(default=None, gt=0, le=10**9)
    unit: str | None = Field(default=None, max_length=20)
    rate: Decimal | None = Field(default=None, gt=0, le=10**10)
    amount: Decimal | None = Field(default=None, gt=0, le=10**11)
    notes: str | None = Field(default=None, max_length=1000)
    site: str | None = None
    @field_validator("category", "description")
    @classmethod
    def strip_text(cls, v: str):
        v = v.strip()
        if len(v) < 2:
            raise ValueError("is too short")
        return v
    @model_validator(mode="after")
    def check_amounts(self):
        if (self.quantity is None) != (self.rate is None):
            raise ValueError("enter both a quantity and a rate, or neither")
        if self.quantity is not None and not (self.unit or "").strip():
            raise ValueError("enter the unit for the quantity")
        if self.quantity is None and self.amount is None:
            raise ValueError("enter an amount, or a quantity and a rate")
        return self
    def total(self) -> Decimal:  # quantity x rate when both are given, otherwise the amount typed
        return (Decimal(str(self.quantity)) * self.rate).quantize(Decimal("0.01")) if self.quantity is not None else self.amount

def cost_row(c: CostEntry, site: str | None) -> dict:
    return dict(id=c.id, number=c.number, date=c.cost_date, category=c.category, description=c.description, quantity=float(c.quantity) if c.quantity is not None else None, unit=c.unit, rate=float(c.rate) if c.rate is not None else None, amount=round(float(c.amount), 2), notes=c.notes, site=site)

def cost_site(db: Session, p: Project, name: str | None) -> Site | None:
    if not name:
        return None
    s = db.scalar(select(Site).where(Site.project_id == p.id, Site.name == name))
    if not s:
        raise HTTPException(422, "site: this project has no such site.")
    return s

def check_cost_date(d: date):
    if d > date.today() + timedelta(days=1):
        raise HTTPException(422, "cost_date: a cost can't be dated in the future.")

@router.get("/projects/{code}/costs")
def list_costs(code: str, category: str | None = None, period: dict = Depends(period_args), pa=Depends(page_args), db: Session = Depends(get_db)):
    page, size = pa
    p = find_project(db, code)
    cond = [CostEntry.project_id == p.id, CostEntry.report_id.is_(None)]
    if category: cond.append(CostEntry.category == category)
    if period["from"]: cond.append(CostEntry.cost_date >= period["from"])
    if period["to"]: cond.append(CostEntry.cost_date <= period["to"])
    total = db.scalar(select(func.count()).select_from(CostEntry).where(*cond)) or 0
    amount = db.scalar(select(func.coalesce(func.sum(CostEntry.amount), 0)).where(*cond)) or 0
    rows = db.execute(select(CostEntry, Site.name).outerjoin(Site, Site.id == CostEntry.site_id).where(*cond).order_by(CostEntry.cost_date.desc(), CostEntry.id.desc()).offset((page - 1) * size).limit(size)).all()
    return {"items": [cost_row(c, sn) for c, sn in rows], "total": total, "total_amount": round(float(amount), 2), "page": page, "size": size}

@router.post("/projects/{code}/costs", status_code=201)
def create_cost(code: str, body: CostIn, db: Session = Depends(get_db)):
    p = find_project(db, code)
    require_approved_report(db, p.id)
    site = cost_site(db, p, body.site)
    check_cost_date(body.cost_date)
    c = CostEntry(project_id=p.id, site_id=site.id if site else None, number=body.number, category=body.category, description=body.description.strip(), amount=body.total(), cost_date=body.cost_date,
                  quantity=body.quantity, unit=(body.unit or "").strip() or None, rate=body.rate, notes=(body.notes or "").strip() or None)
    db.add(c); db.commit()
    return cost_row(c, site.name if site else None)

def find_cost(db: Session, cid: int) -> CostEntry:
    c = db.get(CostEntry, cid)
    if not c or c.report_id:  # entries tied to a report are not Other Costs
        raise HTTPException(404, "Cost not found.")
    return c

@router.put("/costs/{cid}")
def update_cost(cid: int, body: CostIn, db: Session = Depends(get_db)):
    c = find_cost(db, cid)
    require_approved_report(db, c.project_id)
    site = cost_site(db, db.get(Project, c.project_id), body.site)
    check_cost_date(body.cost_date)
    c.site_id, c.number, c.category, c.description, c.amount, c.cost_date = (site.id if site else None), body.number, body.category, body.description.strip(), body.total(), body.cost_date
    c.quantity, c.unit, c.rate, c.notes = body.quantity, (body.unit or "").strip() or None, body.rate, (body.notes or "").strip() or None
    db.commit()
    return cost_row(c, site.name if site else None)

@router.delete("/costs/{cid}", status_code=204)
def delete_cost(cid: int, db: Session = Depends(get_db)):
    db.delete(find_cost(db, cid)); db.commit()


class WorkerCategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    daily_wage: int = Field(gt=0, le=10**7)
    is_active: bool = True



def sync_project_labor_rates(db: Session, project: Project):
    """Initialize missing project labor rates without overwriting customized rates."""
    categories = db.scalars(select(WorkerCategory)).all()
    existing = {
        row.key: row
        for row in db.scalars(
            select(ProjectRate).where(
                ProjectRate.project_id == project.id,
                ProjectRate.kind == "labour",
            )
        ).all()
    }

    for category in categories:
        key = f"worker-category:{category.id}"
        row = existing.get(key)
        if row is None:
            db.add(ProjectRate(
                project_id=project.id,
                kind="labour",
                key=key,
                label=category.name,
                unit="day",
                rate=category.daily_wage,
            ))
        else:
            row.label = category.name
            row.unit = "day"

def seed_project_labor_categories(db: Session, project: Project):
    """Copy global defaults into a new project without sharing category records."""
    templates = db.scalars(
        select(WorkerCategory).order_by(WorkerCategory.name)
    ).all()

    for template in templates:
        db.add(ProjectLaborCategory(
            project_id=project.id,
            name=template.name,
            daily_wage=template.daily_wage,
            is_active=template.is_active,
        ))


def project_labor_category_row(category: ProjectLaborCategory, is_used: bool = False):
    return {
        "id": category.id,
        "name": category.name,
        "daily_wage": category.daily_wage,
        "is_active": category.is_active,
        "is_used": is_used,
    }


class ProjectLaborCategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    daily_wage: int = Field(gt=0, le=10**7)
    is_active: bool = True


def project_category_used(db: Session, category_id: int) -> bool:
    return db.scalar(
        select(ReportWorker.id)
        .where(ReportWorker.labor_category_id == category_id)
        .limit(1)
    ) is not None


@router.get("/projects/{code}/labor-rates")
def list_project_labor_rates(code: str, db: Session = Depends(get_db)):
    project = find_project(db, code)
    categories = db.scalars(
        select(ProjectLaborCategory)
        .where(ProjectLaborCategory.project_id == project.id)
        .order_by(ProjectLaborCategory.name)
    ).all()

    return [
        project_labor_category_row(category, project_category_used(db, category.id))
        for category in categories
    ]


@router.post("/projects/{code}/labor-rates", status_code=201)
def create_project_labor_category(
    code: str,
    body: ProjectLaborCategoryIn,
    db: Session = Depends(get_db),
):
    project = find_project(db, code)
    name = body.name.strip()
    if not name:
        raise HTTPException(400, "Category name cannot be blank.")

    duplicate = db.scalar(
        select(ProjectLaborCategory).where(
            ProjectLaborCategory.project_id == project.id,
            func.lower(func.trim(ProjectLaborCategory.name)) == name.casefold(),
        )
    )
    if duplicate:
        raise HTTPException(409, "A category with this name already exists in this project.")

    category = ProjectLaborCategory(
        project_id=project.id,
        name=name,
        daily_wage=body.daily_wage,
        is_active=body.is_active,
    )
    db.add(category)
    db.commit()
    db.refresh(category)
    return project_labor_category_row(category)


@router.put("/projects/{code}/labor-rates/{category_id}")
def update_project_labor_category(
    code: str,
    category_id: int,
    body: ProjectLaborCategoryIn,
    db: Session = Depends(get_db),
):
    project = find_project(db, code)
    category = db.scalar(
        select(ProjectLaborCategory).where(
            ProjectLaborCategory.id == category_id,
            ProjectLaborCategory.project_id == project.id,
        )
    )
    if not category:
        raise HTTPException(404, "Labor category not found in this project.")

    name = body.name.strip()
    if not name:
        raise HTTPException(400, "Category name cannot be blank.")

    duplicate = db.scalar(
        select(ProjectLaborCategory).where(
            ProjectLaborCategory.project_id == project.id,
            func.lower(func.trim(ProjectLaborCategory.name)) == name.casefold(),
            ProjectLaborCategory.id != category_id,
        )
    )
    if duplicate:
        raise HTTPException(409, "A category with this name already exists in this project.")

    category.name = name
    category.daily_wage = body.daily_wage
    category.is_active = body.is_active
    db.commit()
    db.refresh(category)
    return project_labor_category_row(category, project_category_used(db, category.id))


@router.delete("/projects/{code}/labor-rates/{category_id}", status_code=204)
def delete_project_labor_category(
    code: str,
    category_id: int,
    db: Session = Depends(get_db),
):
    project = find_project(db, code)
    category = db.scalar(
        select(ProjectLaborCategory).where(
            ProjectLaborCategory.id == category_id,
            ProjectLaborCategory.project_id == project.id,
        )
    )
    if not category:
        raise HTTPException(404, "Labor category not found in this project.")

    if project_category_used(db, category.id):
        raise HTTPException(
            409,
            "This category has been used in reports. Deactivate it instead.",
        )

    db.delete(category)
    db.commit()


@router.get("/suggestions")  # names used in earlier reports, so the form can suggest instead of retyping
def suggestions(db: Session = Depends(get_db)):
    return {"equipment": list(db.scalars(select(ReportEquipment.name).distinct().order_by(ReportEquipment.name).limit(200))),
            "materials": list(db.scalars(select(ReportMaterial.name).distinct().order_by(ReportMaterial.name).limit(200))),
            "roles": [{"role": r, "daily_wage": int(w)} for r, w in db.execute(select(ReportWorker.role, func.max(ReportWorker.daily_wage)).group_by(ReportWorker.role).order_by(ReportWorker.role).limit(200)).all()]}

# ---------- analytics (same Project / Site / date filters as the pages)
@router.get("/analytics")
def analytics(project: str | None = None, site: str | None = None, date_from: date | None = None, date_to: date | None = None, db: Session = Depends(get_db)):
    pid, sid = scope(db, project, site)
    rc = report_filters(pid, sid, date_from, date_to)
    per_day: dict[date, int] = defaultdict(int); by_cat: dict[str, int] = defaultdict(int); by_project: dict[int, int] = defaultdict(int)
    for d, i, cat, amt in cost_events(db, [pid] if pid else None, date_from, date_to, sid):
        per_day[d] += amt; by_cat[cat] += amt; by_project[i] += amt
    status = {r[0]: r[1] for r in db.execute(select(Report.status, func.count()).where(*rc).group_by(Report.status)).all()}
    fuel_used = func.sum(ReportEquipment.fuel_used)
    fuel = [{"name": n, "fuel_used": float(f or 0), "hours": float(h or 0)} for n, f, h in db.execute(
        select(ReportEquipment.name, fuel_used, func.sum(ReportEquipment.hours)).join(Report, Report.id == ReportEquipment.report_id).where(*rc, Report.status == APPROVED)
        .group_by(ReportEquipment.name).order_by(fuel_used.desc()).limit(8)).all()]
    top = []
    if not pid:
        names = {p.id: (p.code, p.name) for p in db.scalars(select(Project).where(Project.id.in_(list(by_project) or [0])))}
        top = [{"id": names[i][0], "name": names[i][1], "amount": a} for i, a in sorted(by_project.items(), key=lambda x: -x[1])[:5] if a > 0 and i in names]
    return {"kpi": {"cost": sum(by_cat.values()), "reports": sum(status.values()), "fuel_used": sum(x["fuel_used"] for x in fuel)}, "cost_per_day": [{"date": d, "amount": a} for d, a in sorted(per_day.items())],
            "cost_by_category": [{"category": c, "amount": by_cat.get(c, 0)} for c in ALL_CATEGORIES], "reports_by_status": [{"status": k, "count": status.get(k, 0)} for k in ("Pending", "Approved", "Returned")],
            "fuel_by_machine": fuel, "top_projects": top}

# ---------- top bar: global search and notifications
@router.get("/search")
def search(q: str = Query(min_length=2, max_length=100), db: Session = Depends(get_db)):
    esc = q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")  # treat % and _ as plain characters
    like = f"%{esc}%"
    projects = db.scalars(select(Project).where(or_(Project.name.ilike(like, escape="\\"), Project.code.ilike(like, escape="\\"), Project.district.ilike(like, escape="\\"), Project.location.ilike(like, escape="\\"), Project.client.ilike(like, escape="\\"))).order_by(Project.code).limit(4)).all()
    sups = db.scalars(select(Supervisor).where(or_(Supervisor.name.ilike(like, escape="\\"), Supervisor.email.ilike(like, escape="\\"), Supervisor.phone.ilike(like, escape="\\"))).order_by(Supervisor.name).limit(4)).all()
    reps = db.execute(select(Report, Project.code, Project.name).join(Project, Project.id == Report.project_id).where(or_(Report.code.ilike(like, escape="\\"), Report.activity.ilike(like, escape="\\")))
                      .order_by(Report.report_date.desc(), Report.id.desc()).limit(4)).all()
    return {"projects": [dict(id=p.code, name=p.name, district=p.district) for p in projects],
            "supervisors": [dict(id=x.id, name=x.name, email=x.email) for x in sups],
            "reports": [dict(id=r.code, activity=r.activity, project_id=pc, project_name=pn, date=r.report_date) for r, pc, pn in reps]}

@router.get("/notifications")
def notifications(flagged: bool = True, pending: bool = False, db: Session = Depends(get_db)):
    # `flagged` is the first switch in Settings: it now means "reports I returned for correction"; `pending` means "reports waiting for my review"
    statuses = (["Returned"] if flagged else []) + (["Pending"] if pending else [])
    if not statuses:
        return []
    rows = db.execute(select(Report, Project.code, Project.name, Site.name).join(Project, Project.id == Report.project_id).join(Site, Site.id == Report.site_id)
                      .where(Report.status.in_(statuses)).order_by(Report.report_date.desc(), Report.id.desc()).limit(15)).all()
    return [dict(id=r.code, kind=r.status.lower(), title="Report returned for correction" if r.status == "Returned" else "Report awaiting review", text=f"{r.code} Ãƒâ€šÃ‚Â· {pn}, {sn}", date=r.report_date, project_id=pc) for r, pc, pn, sn in rows]

# ---------- settings (profile, organization, notification choices)
class SettingsIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    org: str = Field(min_length=2, max_length=120)
    notify_flagged: bool
    notify_new_report: bool
    notify_weekly: bool
    @field_validator("name", "org")
    @classmethod
    def strip(cls, v: str):
        v = v.strip()
        if len(v) < 2:
            raise ValueError("is too short")
        return v

def settings_row(db: Session) -> AdminSettings:
    row = db.get(AdminSettings, 1)
    if not row:
        row = AdminSettings(id=1, name="Admin", email="", org="E-terambere", notify_flagged=True, notify_new_report=True, notify_weekly=True)
        db.add(row); db.commit()
    return row

def settings_out(r: AdminSettings, email: str) -> dict:
    return dict(name=r.name, email=email, org=r.org, notify_flagged=r.notify_flagged, notify_new_report=r.notify_new_report, notify_weekly=r.notify_weekly)

@router.get("/settings")
def get_settings(db: Session = Depends(get_db), admin: AdminUser = Depends(admin_only)):
    return settings_out(settings_row(db), admin.email)

@router.put("/settings")
def put_settings(body: SettingsIn, db: Session = Depends(get_db), admin: AdminUser = Depends(admin_only)):
    r = settings_row(db)
    r.name, r.org = body.name, body.org
    r.notify_flagged, r.notify_new_report, r.notify_weekly = body.notify_flagged, body.notify_new_report, body.notify_weekly
    db.commit()
    return settings_out(r, admin.email)


# ---------- invoices

InvoiceStatus = Literal["Draft", "Submitted", "Paid"]


class InvoiceLineIn(BaseModel):
    # With boq_item_id, the description, unit and rate are copied from the BOQ.
    boq_item_id: int | None = None
    description: str = Field(default="", max_length=10000)
    unit: str = Field(default="", max_length=20)
    quantity: Decimal = Field(ge=-(10**9), le=10**9)  # negative corrects an earlier invoice
    rate: Decimal = Field(default=Decimal("0"), ge=0, le=10**10)

    @model_validator(mode="after")
    def check(self):
        if self.quantity == 0:
            raise ValueError("Present quantity cannot be zero.")
        if self.boq_item_id is None and (len(self.description.strip()) < 2 or not self.unit.strip() or self.rate <= 0):
            raise ValueError("A line outside the BOQ needs a description, unit and rate.")
        return self


class InvoiceIn(BaseModel):
    invoice_no: str = Field(min_length=1, max_length=80)
    invoice_date: date
    status: InvoiceStatus = "Draft"
    notes: str | None = Field(default=None, max_length=2000)
    lines: list[InvoiceLineIn] = Field(min_length=1)

    @field_validator("invoice_no")
    @classmethod
    def strip_no(cls, v: str):
        v = v.strip()
        if not v:
            raise ValueError("Invoice number is required.")
        return v


def project_invoices(db: Session, pid: int) -> list[Invoice]:
    """Oldest first: each invoice's cumulative is the next one's previous."""
    return list(db.scalars(
        select(Invoice).where(Invoice.project_id == pid).order_by(Invoice.invoice_date, Invoice.id)
    ).all())


def add_to_totals(totals: dict, inv: Invoice) -> None:
    if inv.status == "Draft":
        return
    for line in inv.lines:
        if line.boq_item_id is None:
            continue
        t = totals.setdefault(line.boq_item_id, {"qty": Decimal("0"), "amount": Decimal("0"), "line": line})
        t["qty"] += line.quantity
        t["amount"] += line.amount
        t["line"] = line


def row_out(line, present_qty, present_amount, prev_qty, prev_amount) -> dict:
    return dict(
        boq_item_id=line.boq_item_id,
        item_no=line.item_no,
        description=line.description,
        unit=line.unit,
        boq_quantity=None if line.boq_quantity is None else plain(line.boq_quantity),
        rate=plain(line.rate),
        quantity=plain(present_qty),
        amount=plain(present_amount),
        previous_quantity=plain(prev_qty),
        previous_amount=plain(prev_amount),
        cumulative_quantity=plain(prev_qty + present_qty),
        cumulative_amount=plain(prev_amount + present_amount),
    )


def invoice_out(inv: Invoice, before: dict, latest: bool) -> dict:
    zero = Decimal("0")
    rows, billed = [], set()
    for line in inv.lines:
        prev = before.get(line.boq_item_id) if line.boq_item_id is not None else None
        rows.append(row_out(line, line.quantity, line.amount,
                            prev["qty"] if prev else zero, prev["amount"] if prev else zero))
        billed.add(line.boq_item_id)
    # Items billed earlier but not this time still show their cumulative.
    for item_id, t in before.items():
        if item_id not in billed:
            rows.append(row_out(t["line"], zero, zero, t["qty"], t["amount"]))
    rows.sort(key=lambda r: natural_key(r["item_no"] or "~"))
    return dict(
        id=inv.id,
        invoice_no=inv.invoice_no,
        invoice_date=inv.invoice_date,
        status=inv.status,
        notes=inv.notes,
        latest=latest,
        total=plain(sum((l.amount for l in inv.lines), zero)),
        previous_total=plain(sum((t["amount"] for t in before.values()), zero)),
        lines=rows,
    )


def natural_key(text: str):
    return [(0, int(x), "") if x.isdigit() else (1, 0, x.lower()) for x in re.split(r"(\d+)", text) if x]


def invoices_out(db: Session, pid: int) -> list[dict]:
    invs, totals, out = project_invoices(db, pid), {}, []
    for i, inv in enumerate(invs):
        out.append(invoice_out(inv, totals, i == len(invs) - 1))
        add_to_totals(totals, inv)
    return out[::-1]


def one_invoice_out(db: Session, inv: Invoice) -> dict:
    return next(o for o in invoices_out(db, inv.project_id) if o["id"] == inv.id)


def find_invoice(db: Session, inv_id: int) -> Invoice:
    inv = db.get(Invoice, inv_id)
    if not inv:
        raise HTTPException(404, "Invoice not found.")
    return inv


def save_lines(db: Session, inv: Invoice, lines: list[InvoiceLineIn], earlier: list[Invoice]) -> None:
    before: dict = {}
    for other in earlier:
        add_to_totals(before, other)
    # An item already on this invoice keeps the rate it was first billed at.
    kept = {l.boq_item_id: l for l in inv.lines if l.boq_item_id is not None}
    new_lines, seen = [], set()
    for line in lines:
        if line.boq_item_id is None:
            new_lines.append(InvoiceLine(
                description=line.description.strip(), unit=line.unit.strip(),
                quantity=line.quantity, rate=line.rate, amount=line.quantity * line.rate))
            continue
        if line.boq_item_id in seen:
            raise HTTPException(422, "A BOQ item appears twice on this invoice.")
        seen.add(line.boq_item_id)
        source = kept.get(line.boq_item_id)
        if source is None:
            source = db.get(BoqItem, line.boq_item_id)
            if not source or source.project_id != inv.project_id:
                raise HTTPException(422, "BOQ item not found in this project.")
            boq_quantity = source.quantity
        else:
            boq_quantity = source.boq_quantity
        rate = Decimal(str(source.rate))
        prev = before.get(line.boq_item_id)
        if (prev["qty"] if prev else 0) + line.quantity < 0:
            raise HTTPException(422, f"Item {source.item_no}: cumulative quantity cannot be below zero.")
        new_lines.append(InvoiceLine(
            boq_item_id=line.boq_item_id, item_no=source.item_no, boq_quantity=boq_quantity,
            description=source.description, unit=source.unit,
            quantity=line.quantity, rate=rate, amount=line.quantity * rate))
    inv.lines = new_lines


def check_date(body: InvoiceIn, earlier: list[Invoice]) -> None:
    if earlier and body.invoice_date < earlier[-1].invoice_date:
        raise HTTPException(422, f"The date cannot be before invoice {earlier[-1].invoice_no}.")


@router.get("/projects/{code}/invoices")
def list_invoices(code: str, db: Session = Depends(get_db)):
    return invoices_out(db, find_project(db, code).id)


@router.get("/projects/{code}/invoice-items")
def invoice_items(code: str, invoice_id: int | None = None, db: Session = Depends(get_db)):
    """The project's BOQ with what was already billed before this invoice."""
    p = find_project(db, code)
    before: dict = {}
    for inv in project_invoices(db, p.id):
        if inv.id == invoice_id:
            break
        add_to_totals(before, inv)
    sections = {s.id: s for s in db.scalars(select(BoqSection).where(BoqSection.project_id == p.id)).all()}
    result = []
    for item in db.scalars(select(BoqItem).where(BoqItem.project_id == p.id)).all():
        section = sections.get(item.section_id)
        sub = db.get(BoqSubsection, item.subsection_id) if item.subsection_id else None
        prev = before.get(item.id)
        order = (section.sort_order if section else 10**9, item.section_id or 0,
                 sub.sort_order if sub else -1, item.subsection_id or 0, natural_key(item.item_no))
        result.append((order, dict(
            boq_item_id=item.id,
            item_no=item.item_no,
            description=item.description,
            unit=item.unit,
            group=" / ".join(x.name for x in (section, sub) if x) or "Other items",
            boq_quantity=None if item.quantity is None else plain(item.quantity),
            rate=plain(item.rate),
            previous_quantity=plain(prev["qty"] if prev else 0),
            previous_amount=plain(prev["amount"] if prev else 0),
            verified_quantity=plain(boq_verified_total(db, item.id)),
        )))
    return [row for _, row in sorted(result, key=lambda x: x[0])]


@router.post("/projects/{code}/invoices", status_code=201)
def create_invoice(code: str, body: InvoiceIn, db: Session = Depends(get_db)):
    p = find_project(db, code)
    earlier = project_invoices(db, p.id)
    draft = next((i for i in earlier if i.status == "Draft"), None)
    if draft:
        raise HTTPException(409, f"Submit or delete draft invoice {draft.invoice_no} first.")
    check_date(body, earlier)
    inv = Invoice(
        project_id=p.id,
        invoice_no=body.invoice_no,
        invoice_date=body.invoice_date,
        status=body.status,
        notes=(body.notes or "").strip() or None,
    )
    save_lines(db, inv, body.lines, earlier)
    db.add(inv)
    db.commit()
    db.refresh(inv)
    return one_invoice_out(db, inv)


@router.put("/invoices/{inv_id}")
def update_invoice(inv_id: int, body: InvoiceIn, db: Session = Depends(get_db)):
    inv = find_invoice(db, inv_id)
    invs = project_invoices(db, inv.project_id)
    if invs[-1].id != inv.id:
        raise HTTPException(409, "Only the latest invoice can be edited. Correct this one in your next invoice.")
    check_date(body, invs[:-1])
    inv.invoice_no = body.invoice_no
    inv.invoice_date = body.invoice_date
    inv.status = body.status
    inv.notes = (body.notes or "").strip() or None
    save_lines(db, inv, body.lines, invs[:-1])
    db.commit()
    db.refresh(inv)
    return one_invoice_out(db, inv)


@router.post("/invoices/{inv_id}/paid")
def mark_invoice_paid(inv_id: int, db: Session = Depends(get_db)):
    inv = find_invoice(db, inv_id)
    if inv.status != "Submitted":
        raise HTTPException(409, "Only a submitted invoice can be marked as paid.")
    inv.status = "Paid"
    db.commit()
    return one_invoice_out(db, inv)


@router.delete("/invoices/{inv_id}", status_code=204)
def delete_invoice(inv_id: int, db: Session = Depends(get_db)):
    inv = find_invoice(db, inv_id)
    if project_invoices(db, inv.project_id)[-1].id != inv.id:
        raise HTTPException(409, "Only the latest invoice can be deleted.")
    db.delete(inv)
    db.commit()
















