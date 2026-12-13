"""One place that decides what counts as a cost. The Dashboard, Finance, Analytics and Project Management all read from here,
so their totals can never disagree.

What counts:
  labour         headcount x wage from APPROVED reports
  equipment      operating hours x the hire rate Admin recorded, from APPROVED reports (no rate recorded = no amount)
  materials      quantity RECEIVED x the unit rate Admin recorded, from APPROVED reports. A material that was never recorded as received on the
                 project is charged on the quantity USED instead. A material that has received lines is only charged on those, so it is never counted twice
  other          costs Admin entered by hand, on the Other Costs page or in APPROVED reports
  subcontractors subcontracted work in APPROVED reports (quantity x the contract rate), plus any dated cost records Admin entered (never the whole agreed amount)
"""
import calendar
import re
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal
from typing import Literal
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session
from .models import CostEntry, MaterialRegister, ProjectRate, Report, ReportEquipment, ReportMaterial, ReportSubcontractWork, ReportWorker, Subcontractor, SubcontractorCost, ProjectContractItem
APPROVED = "Approved"
CATEGORIES = ["equipment", "labour", "materials", "other", "subcontractors"]
LABELS = {"equipment": "Equipment", "labour": "Casual Labour", "materials": "Material Costs", "other": "Other Costs", "subcontractors": "Subcontractors"}

def norm(s: str) -> str:  # "Excavator 320 (RAH993U)" and "Excavator320 RAH 993U" are the same machine
    return re.sub(r"[^a-z0-9]", "", s.lower())

def mkey(name: str, unit: str) -> str:
    return f"{norm(name)}|{unit.strip().lower()}"

HOUR_UNITS = {"hour", "hours", "hr", "hrs", "h"}
DAY_UNITS = {"day", "days"}

def register_equipment_price(register) -> tuple[int, str] | None:
    """(rate, "hour" | "day") from an equipment register row, or None when it
    has no usable price. Only hour and day prices are understood."""
    unit = (register.unit or "").strip().lower()
    kind = "hour" if unit in HOUR_UNITS else "day" if unit in DAY_UNITS else None
    if kind is None or register.unit_price is None:
        return None
    return round(float(register.unit_price)), kind

def equipment_amount(hours, rate: int, unit: str | None) -> int:
    """Hour-priced equipment: hours x rate. Day-priced equipment: one day's
    rate for each report line where it worked (hours above 0)."""
    if unit == "day":
        return int(rate) if float(hours) > 0 else 0
    return round(float(hours) * rate)

def received_material_keys(db: Session, pids: list[int] | None) -> set[tuple[int, str]]:
    """(project_id, material key) of every material that has at least one RECEIVED line in an approved report.
    Looked at across all dates, so a period filter cannot change which kind of line is charged."""
    q = (
        select(Report.project_id, ReportMaterial.name, ReportMaterial.unit)
        .join(ReportMaterial, ReportMaterial.report_id == Report.id)
        .where(Report.status == APPROVED, ReportMaterial.kind == "received")
    )
    if pids is not None:
        q = q.where(Report.project_id.in_(pids))
    return {(p, mkey(n, u)) for p, n, u in db.execute(q).all()}

def material_line_charge(kind: str, snapshot, register_rate, has_received: bool) -> tuple[bool, int | None]:
    """(is this line charged, rate to charge it at). Received lines are always charged. Used lines are charged only
    when the material was never received on the project. A line with no saved rate falls back to the Materials register price."""
    if kind == "received":
        return True, snapshot
    if has_received:
        return False, None
    if snapshot is not None:
        return True, snapshot
    return True, (round(float(register_rate)) if register_rate is not None else None)

def require_approved_report(db: Session, project_id: int) -> None:
    approved_report_id = db.scalar(
        select(Report.id).where(
            Report.project_id == project_id,
            Report.status == APPROVED
        ).limit(1)
    )
    if approved_report_id is None:
        raise HTTPException(
            409,
            "At least one daily report for this project must be approved before adding or editing costs."
        )

# ---- time periods (decided here, on the server, from the real calendar)
PeriodKey = Literal["all", "this_week", "this_month", "last_month", "last_2_months", "custom"]

def resolve_period(key: str, d_from: date | None, d_to: date | None, today: date | None = None) -> tuple[date | None, date | None]:
    today = today or date.today()
    if key == "all":
        return None, None
    if key == "this_week":
        start = today - timedelta(days=today.weekday())  # Monday to Sunday
        return start, start + timedelta(days=6)
    if key == "this_month":
        return today.replace(day=1), today.replace(day=calendar.monthrange(today.year, today.month)[1])
    last_end = today.replace(day=1) - timedelta(days=1)
    if key == "last_month":
        return last_end.replace(day=1), last_end
    if key == "last_2_months":  # the two complete calendar months before this one
        return (last_end.replace(day=1) - timedelta(days=1)).replace(day=1), last_end
    if not d_from or not d_to:
        raise HTTPException(422, "Choose both a start date and an end date.")
    if d_from > d_to:
        raise HTTPException(422, "The start date must not be after the end date.")
    return d_from, d_to

def period_args(period: PeriodKey = "all", date_from: date | None = None, date_to: date | None = None) -> dict:
    a, b = resolve_period(period, date_from, date_to)
    return {"key": period, "from": a, "to": b}

# ---- the single source of cost figures
def rate_map(db: Session, pids: list[int] | None) -> dict[tuple[int, str, str], int]:
    q = select(ProjectRate.project_id, ProjectRate.kind, ProjectRate.key, ProjectRate.rate)
    if pids is not None:
        q = q.where(ProjectRate.project_id.in_(pids))
    return {(p, k, key): r for p, k, key, r in db.execute(q).all()}

def cost_events(db: Session, pids: list[int] | None, d_from: date | None = None, d_to: date | None = None, site_id: int | None = None) -> list[tuple[date, int, str, int]]:
    """Every counted cost as (date, project_id, category, amount). Totals by category, project or day are just sums of these."""
    ev: list[tuple[date, int, str, int]] = []
    rc = [Report.status == APPROVED]
    if pids is not None: rc.append(Report.project_id.in_(pids))
    if d_from: rc.append(Report.report_date >= d_from)
    if d_to: rc.append(Report.report_date <= d_to)
    if site_id: rc.append(Report.site_id == site_id)
    for d, pid, hc, wage in db.execute(select(Report.report_date, Report.project_id, ReportWorker.headcount, ReportWorker.daily_wage).join(ReportWorker, ReportWorker.report_id == Report.id).where(*rc)).all():
        ev.append((d, pid, "labour", hc * wage))
    for d, pid, hours, rate, rate_unit in db.execute(
        select(
            Report.report_date,
            Report.project_id,
            ReportEquipment.hours,
            ReportEquipment.rate_snapshot,
            ReportEquipment.rate_unit,
        )
        .join(ReportEquipment, ReportEquipment.report_id == Report.id)
        .where(*rc)
    ).all():
        if rate is not None:
            ev.append((d, pid, "equipment", equipment_amount(hours, rate, rate_unit)))

    received_keys = received_material_keys(db, pids)
    for d, pid, kind, name, unit, qty, snap, reg_rate in db.execute(
        select(
            Report.report_date,
            Report.project_id,
            ReportMaterial.kind,
            ReportMaterial.name,
            ReportMaterial.unit,
            ReportMaterial.quantity,
            ReportMaterial.rate_snapshot,
            MaterialRegister.rate,
        )
        .join(ReportMaterial, ReportMaterial.report_id == Report.id)
        .outerjoin(MaterialRegister, MaterialRegister.id == ReportMaterial.material_register_id)
        .where(*rc)
    ).all():
        charged, rate = material_line_charge(kind, snap, reg_rate, (pid, mkey(name, unit)) in received_keys)
        if charged and rate is not None:
            ev.append((d, pid, "materials", round(float(qty) * rate)))
    # Subcontracted work: quantity x contract rate, but never more than the contract
    # quantity of the item in total. Reports are walked in date order across ALL dates
    # (so a period filter cannot change what counts), then filtered to the period.
    sub_where = [Report.status == APPROVED]
    if pids is not None: sub_where.append(Report.project_id.in_(pids))
    used_qty: dict[int, Decimal] = defaultdict(Decimal)
    for d, pid, sid, item_id, qty, rate, cap in db.execute(
        select(
            Report.report_date,
            Report.project_id,
            Report.site_id,
            ReportSubcontractWork.contract_item_id,
            ReportSubcontractWork.quantity,
            ReportSubcontractWork.rate_snapshot,
            ProjectContractItem.quantity,
        )
        .join(ReportSubcontractWork, ReportSubcontractWork.report_id == Report.id)
        .join(ProjectContractItem, ProjectContractItem.id == ReportSubcontractWork.contract_item_id)
        .where(*sub_where)
        .order_by(Report.report_date, Report.id, ReportSubcontractWork.id)
    ).all():
        q = Decimal(str(qty))
        if cap is not None:
            q = max(Decimal("0"), min(q, Decimal(str(cap)) - used_qty[item_id]))
        used_qty[item_id] += q
        in_period = (not d_from or d >= d_from) and (not d_to or d <= d_to) and (not site_id or sid == site_id)
        if in_period and rate is not None:
            ev.append((d, pid, "subcontractors", int(round(q * Decimal(str(rate))))))
    oc = [CostEntry.report_id.is_(None) | CostEntry.report_id.in_(select(Report.id).where(Report.status == APPROVED))]
    if pids is not None: oc.append(CostEntry.project_id.in_(pids))
    if d_from: oc.append(CostEntry.cost_date >= d_from)
    if d_to: oc.append(CostEntry.cost_date <= d_to)
    if site_id: oc.append(CostEntry.site_id == site_id)
    for d, pid, amt in db.execute(select(CostEntry.cost_date, CostEntry.project_id, CostEntry.amount).where(*oc)).all():
        ev.append((d, pid, "other", amt))
    if site_id is None:  # subcontractor costs are not tied to a site
        sc = []
        if pids is not None: sc.append(Subcontractor.project_id.in_(pids))
        if d_from: sc.append(SubcontractorCost.cost_date >= d_from)
        if d_to: sc.append(SubcontractorCost.cost_date <= d_to)
        for d, pid, amt in db.execute(select(SubcontractorCost.cost_date, Subcontractor.project_id, SubcontractorCost.amount).join(Subcontractor, Subcontractor.id == SubcontractorCost.subcontractor_id).where(*sc)).all():
            ev.append((d, pid, "subcontractors", amt))
    return ev

def totals_by_project(events) -> dict[int, dict[str, int]]:
    out: dict[int, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for _, pid, cat, amt in events:
        out[pid][cat] += amt
    return out
