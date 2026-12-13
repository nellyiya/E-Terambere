"""Project Management: the five-category table, the detail behind each category, review actions on daily reports,
manually managed Subcontractors, the rates Admin records, and the progress timeline.
Everything report-based counts APPROVED reports only. Nothing here changes what a supervisor submitted."""

import re
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .admin import ensure_one_report_per_day, fin_progress, find_project, find_report, log_event, stats
from .auth import admin_only
from .costing import (
    APPROVED,
    LABELS,
    cost_events,
    equipment_amount,
    register_equipment_price,
    material_line_charge,
    mkey,
    norm,
    period_args,
    received_material_keys,
    require_approved_report,
)
from .db import get_db
from .models import (
    AdminUser,
    BoqItem,
    BoqVerifiedProgress,
    ContractSection,
    ContractSubsection,
    CostEntry,
    EquipmentRegister,
    MaterialRegister,
    Project,
    ProjectRate,
    ProjectContractItem,
    Report,
    ReportEquipment,
    ReportEvent,
    ReportMaterial,
    ReportSubcontractWork,
    ReportWork,
    ReportWorkVerification,
    ReportWorker,
    Site,
    Subcontractor,
    SubcontractorCost,
    SubcontractorItem,
)
from .security import now

router = APIRouter(prefix="/api/admin", dependencies=[Depends(admin_only)])


def fmt(x: float) -> str:
    return f"{x:,.2f}".rstrip("0").rstrip(".")


def rep_cond(pid: int, a: date | None, b: date | None) -> list:
    c = [Report.project_id == pid, Report.status == APPROVED]
    if a:
        c.append(Report.report_date >= a)
    if b:
        c.append(Report.report_date <= b)
    return c


def in_period(d: date, a: date | None, b: date | None) -> bool:
    return (a is None or d >= a) and (b is None or d <= b)


# ---------------------------------------------------------------- the five categories

def equipment_groups(db: Session, pid: int, a, b) -> list[dict]:
    current_rates = {
        r.key: r
        for r in db.scalars(
            select(ProjectRate).where(
                ProjectRate.project_id == pid,
                ProjectRate.kind == "equipment",
            )
        )
    }

    rows = db.execute(
        select(
            Report.report_date,
            Report.id,
            Report.code,
            Site.name,
            ReportEquipment.name,
            ReportEquipment.details,
            ReportEquipment.hours,
            ReportEquipment.fuel_received,
            ReportEquipment.fuel_used,
            ReportEquipment.fuel_balance,
            ReportEquipment.rate_snapshot,
            ReportEquipment.rate_source,
            ReportEquipment.rate_unit,
        )
        .join(Report, Report.id == ReportEquipment.report_id)
        .join(Site, Site.id == Report.site_id)
        .where(*rep_cond(pid, a, b))
        .order_by(Report.report_date, Report.id, ReportEquipment.id)
    ).all()

    groups: dict[str, dict] = {}

    for d, rid, code, site, name, details, hours, fr, fu, fb, rate, source, rate_unit in rows:
        key = norm(name)

        group = groups.setdefault(
            key,
            dict(
                name=name,
                dates=set(),
                reports=set(),
                hours=0.0,
                trips=0,
                fr=0.0,
                fu=0.0,
                fb=0.0,
                records=[],
            ),
        )

        trips = sum(
            int(t)
            for t in re.findall(r"(\d+)\s*trips?", details or "", re.I)
        )

        group.update(name=name, fb=float(fb))
        group["dates"].add(d)
        group["reports"].add(rid)
        group["hours"] += float(hours)
        group["trips"] += trips
        group["fr"] += float(fr)
        group["fu"] += float(fu)

        amount = equipment_amount(hours, rate, rate_unit) if rate is not None else None

        group["records"].append(
            dict(
                date=d,
                report=code,
                site=site,
                hours=float(hours),
                trips=trips,
                fuel_received=float(fr),
                fuel_used=float(fu),
                fuel_balance=float(fb),
                details=details,
                rate_snapshot=rate,
                rate_source=source,
                amount=amount,
            )
        )

    out = []

    for key, group in sorted(
        groups.items(),
        key=lambda item: item[1]["name"].lower(),
    ):
        records = group["records"]
        priced = [r for r in records if r["rate_snapshot"] is not None]
        rates = {r["rate_snapshot"] for r in priced}
        sources = {r["rate_source"] for r in priced if r["rate_source"]}
        current_rate = current_rates.get(key)
        amount = sum(r["amount"] for r in priced) if priced else None

        out.append(
            dict(
                key=key,
                name=group["name"],
                days_used=len(group["dates"]),
                reports=len(group["reports"]),
                hours=round(group["hours"], 2),
                trips=group["trips"],
                fuel_received=round(group["fr"], 2),
                fuel_used=round(group["fu"], 2),
                fuel_balance=round(group["fr"] - group["fu"], 2),
                rate=(
                    next(iter(rates))
                    if len(rates) == 1 and len(priced) == len(records)
                    else None
                ),
                rate_varies=len(rates) > 1,
                rate_id=current_rate.id if current_rate else None,
                current_rate=int(current_rate.rate) if current_rate else None,
                amount=amount,
                unpriced_records=len(records) - len(priced),
                legacy_estimate_count=sum(
                    1 for r in records
                    if r["rate_source"] == "legacy_estimate"
                ),
                rate_source=(
                    next(iter(sources))
                    if len(sources) == 1
                    else ("mixed" if sources else None)
                ),
                calc=(
                    f"{fmt(group['hours'])} hours x saved report rates = {amount:,} RWF"
                    if amount is not None
                    else "No saved hire rate is available for these report lines, so no amount is calculated."
                ),
                records=records,
            )
        )

    return out


def labour_groups(db: Session, pid: int, a, b) -> list[dict]:
    rows = db.execute(
        select(
            Report.report_date,
            Report.code,
            Site.name,
            ReportWorker.role,
            ReportWorker.headcount,
            ReportWorker.daily_wage,
        )
        .join(Report, Report.id == ReportWorker.report_id)
        .join(Site, Site.id == Report.site_id)
        .where(*rep_cond(pid, a, b))
        .order_by(Report.report_date, Report.id, ReportWorker.id)
    ).all()

    g: dict[str, dict] = {}

    for d, code, site, role, hc, wage in rows:
        x = g.setdefault(
            role.strip().lower(),
            dict(
                role=role.strip(),
                dates=set(),
                pd=0,
                amount=0,
                by_rate=defaultdict(lambda: [0, 0]),
                records=[],
            ),
        )

        x["dates"].add(d)
        x["pd"] += hc
        x["amount"] += hc * wage
        x["by_rate"][wage][0] += hc
        x["by_rate"][wage][1] += hc * wage

        x["records"].append(
            dict(
                date=d,
                report=code,
                site=site,
                headcount=hc,
                wage=wage,
                amount=hc * wage,
            )
        )

    out = []

    for k, x in sorted(g.items()):
        if x["pd"] == 0:
            continue

        rates = [
            dict(wage=w, person_days=v[0], amount=v[1])
            for w, v in sorted(x["by_rate"].items())
            if v[0]
        ]

        out.append(
            dict(
                key=k,
                role=x["role"],
                days=len(x["dates"]),
                person_days=x["pd"],
                amount=x["amount"],
                rate=rates[0]["wage"] if len(rates) == 1 else None,
                rates=rates,
                calc=(
                    " + ".join(
                        f"{r['person_days']:,} person-days × {r['wage']:,}"
                        for r in rates
                    )
                    + f" = {x['amount']:,} RWF"
                ),
                records=[
                    r for r in x["records"] if r["headcount"]
                ],
            )
        )

    return out


def material_groups(db: Session, pid: int, a, b) -> list[dict]:
    current_rates = {
        r.key: r
        for r in db.scalars(
            select(ProjectRate).where(
                ProjectRate.project_id == pid,
                ProjectRate.kind == "material",
            )
        )
    }

    rows = db.execute(
        select(
            Report.report_date,
            Report.code,
            Site.name,
            ReportMaterial.kind,
            ReportMaterial.name,
            ReportMaterial.unit,
            ReportMaterial.quantity,
            ReportMaterial.rate_snapshot,
            ReportMaterial.rate_source,
            MaterialRegister.rate,
        )
        .join(Report, Report.id == ReportMaterial.report_id)
        .join(Site, Site.id == Report.site_id)
        .outerjoin(MaterialRegister, MaterialRegister.id == ReportMaterial.material_register_id)
        .where(*rep_cond(pid, a, b))
        .order_by(Report.report_date, Report.id, ReportMaterial.id)
    ).all()

    received_keys = received_material_keys(db, [pid])
    groups: dict[str, dict] = {}

    for d, code, site, kind, name, unit, qty, rate, source, reg_rate in rows:
        key = mkey(name, unit)
        # Received lines are charged. Used lines are charged only when the material was never received.
        charged, rate = material_line_charge(kind, rate, reg_rate, (pid, key) in received_keys)
        if charged and rate is not None and source is None:
            source = "register_rate"

        group = groups.setdefault(
            key,
            dict(
                name=name.strip(),
                unit=unit.strip(),
                received=0.0,
                used=0.0,
                records=[],
            ),
        )

        group["received" if kind == "received" else "used"] += float(qty)

        amount = round(float(qty) * rate) if charged and rate is not None else None

        group["records"].append(
            dict(
                date=d,
                report=code,
                site=site,
                kind=kind,
                quantity=float(qty),
                rate_snapshot=rate,
                rate_source=source,
                amount=amount,
                charged=charged,
            )
        )

    out = []

    for key, group in sorted(
        groups.items(),
        key=lambda item: item[1]["name"].lower(),
    ):
        received_records = [
            r for r in group["records"]
            if r["charged"]
        ]

        priced = [
            r for r in received_records
            if r["rate_snapshot"] is not None
        ]

        rates = {r["rate_snapshot"] for r in priced}
        sources = {r["rate_source"] for r in priced if r["rate_source"]}
        current_rate = current_rates.get(key)
        amount = sum(r["amount"] for r in priced) if priced else None

        out.append(
            dict(
                key=key,
                name=group["name"],
                unit=group["unit"],
                received=round(group["received"], 2),
                used=round(group["used"], 2),
                balance=round(group["received"] - group["used"], 2),
                rate=(
                    next(iter(rates))
                    if len(rates) == 1 and len(priced) == len(received_records)
                    else None
                ),
                rate_varies=len(rates) > 1,
                rate_id=current_rate.id if current_rate else None,
                current_rate=int(current_rate.rate) if current_rate else None,
                amount=amount,
                unpriced_records=len(received_records) - len(priced),
                legacy_estimate_count=sum(
                    1 for r in received_records
                    if r["rate_source"] == "legacy_estimate"
                ),
                rate_source=(
                    next(iter(sources))
                    if len(sources) == 1
                    else ("mixed" if sources else None)
                ),
                calc=(
                    (
                        f"{fmt(group['received'])} {group['unit']} received x saved report rates = {amount:,} RWF. "
                        f"Materials used ({fmt(group['used'])} {group['unit']}) are tracked separately."
                        if group["received"] > 0
                        else f"{fmt(group['used'])} {group['unit']} used x the unit rate = {amount:,} RWF (never recorded as received)."
                    )
                    if amount is not None
                    else "No unit rate is available for these material lines. Quantities remain tracked."
                ),
                records=group["records"],
            )
        )

    return out


def other_costs(db: Session, pid: int, a, b) -> dict:
    cond = [
        CostEntry.project_id == pid,
        CostEntry.report_id.is_(None) | CostEntry.report_id.in_(select(Report.id).where(Report.status == APPROVED)),
    ]

    if a:
        cond.append(CostEntry.cost_date >= a)
    if b:
        cond.append(CostEntry.cost_date <= b)

    rows = db.execute(
        select(CostEntry, Site.name)
        .outerjoin(Site, Site.id == CostEntry.site_id)
        .where(*cond)
        .order_by(CostEntry.cost_date.desc(), CostEntry.id.desc())
    ).all()

    cats: dict[str, list[int]] = defaultdict(lambda: [0, 0])

    for c, _ in rows:
        cats[c.category][0] += 1
        cats[c.category][1] += c.amount

    return dict(
        records=[
            dict(
                id=c.id,
                number=c.number,
                date=c.cost_date,
                category=c.category,
                description=c.description,
                quantity=float(c.quantity) if c.quantity is not None else None,
                unit=c.unit,
                rate=float(c.rate) if c.rate is not None else None,
                amount=round(float(c.amount), 2),
                notes=c.notes,
                site=sn,
            )
            for c, sn in rows
        ],
        groups=[
            dict(
                category=k,
                count=v[0],
                amount=round(float(v[1]), 2),
            )
            for k, v in sorted(cats.items())
        ],
        total=round(float(sum(c.amount for c, _ in rows)), 2),
    )


def sub_row(c: SubcontractorCost) -> dict:
    return dict(
        id=c.id,
        date=c.cost_date,
        description=c.description,
        quantity=float(c.quantity) if c.quantity is not None else None,
        unit=c.unit,
        rate=float(c.rate) if c.rate is not None else None,
        amount=round(float(c.amount), 2),
        notes=c.notes,
    )


def sub_item_row(item: SubcontractorItem) -> dict:
    """Serialize a subcontractor's contracted work item."""
    return dict(
        id=item.id,
        subcontractor_id=item.subcontractor_id,
        description=item.description,
        unit=item.unit,
        quantity=float(item.quantity),
        rate=float(item.rate),
        amount=float(item.amount),
    )


def subcontractor_groups(db: Session, pid: int, a, b) -> list[dict]:
    out = []

    for s in db.scalars(
        select(Subcontractor)
        .where(Subcontractor.project_id == pid)
        .order_by(Subcontractor.name)
    ):
        inside = [
            c for c in s.costs
            if in_period(c.cost_date, a, b)
        ]

        spent_in = sum(c.amount for c in inside)
        spent_all = sum(c.amount for c in s.costs)

        out.append(
            dict(
                id=s.id,
                number=s.number,
                name=s.name,
                scope=s.scope,
                unit=s.unit,
                rate=float(s.rate) if s.rate is not None else None,
                agreed_amount=round(float(s.agreed_amount), 2),
                start_date=s.start_date,
                end_date=s.end_date,
                status=s.status,
                notes=s.notes,

                # Contracted work items are separate from actual spending.
                items=[sub_item_row(item) for item in s.items],

                # Only dated SubcontractorCost records count as spending.
                spent_in_period=round(float(spent_in), 2),
                spent_total=round(float(spent_all), 2),
                remaining=round(
                    float(s.agreed_amount - spent_all), 2
                ),
                over_agreed=spent_all > s.agreed_amount,
                records=[
                    sub_row(c) for c in reversed(inside)
                ],
                calc=(
                    f"{len(inside)} cost record"
                    f"{'s' if len(inside) != 1 else ''} "
                    f"in this period = {spent_in:,} RWF. "
                    f"The agreed amount ({s.agreed_amount:,} RWF) "
                    "is not counted as spent."
                ),
            )
        )

    return out


# ---------------------------------------------------------------- the management table

def build_table(db: Session, pid: int, a, b) -> dict:
    eq = equipment_groups(db, pid, a, b)
    lab = labour_groups(db, pid, a, b)
    mat = material_groups(db, pid, a, b)
    oth = other_costs(db, pid, a, b)
    subs = subcontractor_groups(db, pid, a, b)

    def snapshot_rate_summary(records):
        priced_rates = {
            r["rate_snapshot"]
            for r in records
            if r.get("rate_snapshot") is not None
        }

        all_priced = bool(records) and all(
            r.get("rate_snapshot") is not None
            for r in records
        )

        return (
            next(iter(priced_rates))
            if all_priced and len(priced_rates) == 1
            else None,
            len(priced_rates) > 1,
        )

    equipment_records = [
        r for group in eq for r in group["records"]
    ]

    received_records = [
        r for group in mat for r in group["records"]
        if r["charged"]
    ]

    eq_rate, eq_var = snapshot_rate_summary(equipment_records)
    mat_rate, mat_var = snapshot_rate_summary(received_records)

    lab_rates = {
        g["rate"] for g in lab
        if g["rate"] is not None
    }

    lab_rate = (
        next(iter(lab_rates))
        if len(lab_rates) == 1
        and all(g["rate"] is not None for g in lab)
        else None
    )

    lab_var = len(lab_rates) > 1

    eq_priced_amounts = [
        g["amount"] for g in eq
        if g["amount"] is not None
    ]

    mat_priced_amounts = [
        g["amount"] for g in mat
        if g["amount"] is not None
    ]

    eq_unpriced = sum(
        1 for r in equipment_records
        if r["rate_snapshot"] is None
    )

    mat_unpriced = sum(
        1 for r in received_records
        if r["rate_snapshot"] is None
    )

    sub_active = [
        s for s in subs
        if s["records"]
    ]

    rows = [
        dict(
            item_no=1,
            key="equipment",
            description=LABELS["equipment"],
            unit="hours",
            quantity=round(sum(g["hours"] for g in eq), 2),
            rate=eq_rate,
            rate_varies=eq_var,
            amount=(
                sum(eq_priced_amounts)
                if eq_priced_amounts
                else None
            ),
            note=(
                f"{eq_unpriced} of {len(equipment_records)} "
                "equipment report lines have no saved rate; "
                "their cost is not included."
                if eq_unpriced
                else None
            ),
        ),
        dict(
            item_no=2,
            key="labour",
            description=LABELS["labour"],
            unit="person-days",
            quantity=sum(g["person_days"] for g in lab),
            rate=lab_rate,
            rate_varies=lab_var,
            amount=sum(g["amount"] for g in lab),
            note=None,
        ),
        dict(
            item_no=3,
            key="materials",
            description=LABELS["materials"],
            unit="materials",
            quantity=len(mat),
            rate=mat_rate,
            rate_varies=mat_var,
            amount=(
                sum(mat_priced_amounts)
                if mat_priced_amounts
                else None
            ),
            note=(
                f"{mat_unpriced} of {len(received_records)} "
                "charged material report lines have no saved rate; "
                "their cost is not included."
                if mat_unpriced
                else None
            ),
        ),
        dict(
            item_no=4,
            key="other",
            description=LABELS["other"],
            unit="records",
            quantity=len(oth["records"]),
            rate=None,
            rate_varies=False,
            amount=oth["total"],
            note=None,
        ),
        dict(
            item_no=5,
            key="subcontractors",
            description=LABELS["subcontractors"],
            unit="subcontractors",
            quantity=len(sub_active),
            rate=None,
            rate_varies=False,
            amount=sum(
                s["spent_in_period"] for s in subs
            ),
            note=None,
        ),
    ]

    return {
        "rows": rows,
        "total": sum(
            r["amount"] for r in rows
            if r["amount"] is not None
        ),
        "incomplete": any(r["note"] for r in rows),
    }


def period_out(period: dict) -> dict:
    return {
        "key": period["key"],
        "from": period["from"],
        "to": period["to"],
    }


@router.get("/projects/{code}/management")
def management_table(
    code: str,
    period: dict = Depends(period_args),
    db: Session = Depends(get_db),
):
    p = find_project(db, code)

    return {
        "period": period_out(period),
        **build_table(db, p.id, period["from"], period["to"]),
    }


@router.get("/projects/{code}/management/{section}")
def management_section(
    code: str,
    section: Literal[
        "equipment",
        "labour",
        "materials",
        "other-costs",
        "subcontractors",
    ],
    period: dict = Depends(period_args),
    db: Session = Depends(get_db),
):
    p = find_project(db, code)
    a, b = period["from"], period["to"]

    if section == "other-costs":
        return {
            "period": period_out(period),
            **other_costs(db, p.id, a, b),
        }

    fn = {
        "equipment": equipment_groups,
        "labour": labour_groups,
        "materials": material_groups,
        "subcontractors": subcontractor_groups,
    }[section]

    return {
        "period": period_out(period),
        "groups": fn(db, p.id, a, b),
    }


# ---------------------------------------------------------------- equipment and material registers

class EquipmentRegisterIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    plate_no: str = Field(min_length=1, max_length=40)
    unit: str = Field(min_length=1, max_length=20)
    quantity: float = Field(gt=0)
    unit_price: float = Field(ge=0)


class MaterialRegisterIn(BaseModel):
    description: str = Field(min_length=1, max_length=160)
    unit: str = Field(min_length=1, max_length=20)
    opening_stock: float = Field(default=0, ge=0)  # no longer typed on the page
    rate: Decimal = Field(ge=Decimal("0"))


def equipment_register_out(row: EquipmentRegister) -> dict:
    return {
        "id": row.id,
        "project_id": row.project_id,
        "name": row.name,
        "plate_no": row.plate_no,
        "unit": row.unit,
        "quantity": float(row.quantity),
        "unit_price": float(row.unit_price),
        "amount": float(row.quantity) * float(row.unit_price),
    }


def _plain(value: Decimal) -> str:
    """Plain number text: no exponent and no trailing zeros."""
    text = format(value, "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def material_register_out(
    row: MaterialRegister,
    db: Session,
) -> dict:
    stock_in = db.scalar(
        select(func.coalesce(func.sum(ReportMaterial.quantity), 0))
        .join(Report, Report.id == ReportMaterial.report_id)
        .where(
            ReportMaterial.material_register_id == row.id,
            ReportMaterial.kind == "received",
            Report.status == APPROVED,
        )
    ) or 0

    used = db.scalar(
        select(func.coalesce(func.sum(ReportMaterial.quantity), 0))
        .join(Report, Report.id == ReportMaterial.report_id)
        .where(
            ReportMaterial.material_register_id == row.id,
            ReportMaterial.kind == "used",
            Report.status == APPROVED,
        )
    ) or 0

    # Quantity on the Materials page is what APPROVED reports received (stock_in).
    # Amount adds up each line at the rate saved on it, the same way finance does.
    rate_decimal = Decimal(str(row.rate or Decimal("0")))
    has_received = (row.project_id, mkey(row.description, row.unit)) in received_material_keys(db, [row.project_id])
    lines = db.execute(
        select(ReportMaterial.kind, ReportMaterial.quantity, ReportMaterial.rate_snapshot)
        .join(Report, Report.id == ReportMaterial.report_id)
        .where(
            ReportMaterial.material_register_id == row.id,
            Report.status == APPROVED,
        )
    ).all()
    amount = Decimal(0)
    charged_quantity = Decimal(0)
    for kind, q, snap in lines:
        charged, line_rate = material_line_charge(kind, snap, row.rate, has_received)
        if charged:
            charged_quantity += Decimal(str(q))
            if line_rate is not None:
                amount += round(float(q) * line_rate)

    # Keep the existing stock calculations unchanged.
    opening = float(row.opening_stock)
    stock_in = float(stock_in)
    used = float(used)

    balance = opening + stock_in
    closing = balance - used

    return {
        "id": row.id,
        "project_id": row.project_id,
        "description": row.description,
        "unit": row.unit,
        "opening_stock": opening,
        "stock_in": stock_in,
        "charged_quantity": float(charged_quantity),
        "balance": balance,
        "used": used,
        "closing_stock": closing,
        "rate": _plain(rate_decimal),
        "amount": _plain(amount),
    }


@router.get("/projects/{code}/equipment-register")
def list_equipment_register(
    code: str,
    db: Session = Depends(get_db),
):
    p = find_project(db, code)

    rows = db.scalars(
        select(EquipmentRegister)
        .where(EquipmentRegister.project_id == p.id)
        .order_by(EquipmentRegister.id)
    ).all()

    return [
        equipment_register_out(row)
        for row in rows
    ]


@router.post("/projects/{code}/equipment-register", status_code=201)
def add_equipment_register(
    code: str,
    body: EquipmentRegisterIn,
    db: Session = Depends(get_db),
):
    p = find_project(db, code)
    name, plate = body.name.strip(), body.plate_no.strip()

    duplicate = db.scalar(
        select(EquipmentRegister).where(
            EquipmentRegister.project_id == p.id,
            EquipmentRegister.name == name,
            EquipmentRegister.plate_no == plate,
        )
    )

    if duplicate:
        raise HTTPException(
            409,
            "This equipment is already registered for the project.",
        )

    row = EquipmentRegister(
        project_id=p.id,
        name=name,
        plate_no=plate,
        unit=body.unit.strip(),
        quantity=body.quantity,
        unit_price=body.unit_price,
    )

    db.add(row)
    db.commit()
    db.refresh(row)

    return equipment_register_out(row)


@router.put("/equipment-register/{rid}")
def edit_equipment_register(
    rid: int,
    body: EquipmentRegisterIn,
    db: Session = Depends(get_db),
):
    row = db.get(EquipmentRegister, rid)

    if not row:
        raise HTTPException(
            404,
            "Equipment register entry not found.",
        )

    name, plate = body.name.strip(), body.plate_no.strip()

    duplicate = db.scalar(
        select(EquipmentRegister).where(
            EquipmentRegister.project_id == row.project_id,
            EquipmentRegister.name == name,
            EquipmentRegister.plate_no == plate,
            EquipmentRegister.id != rid,
        )
    )

    if duplicate:
        raise HTTPException(
            409,
            "This equipment is already registered for the project.",
        )

    row.name, row.plate_no = name, plate
    row.unit = body.unit.strip()
    row.quantity, row.unit_price = body.quantity, body.unit_price

    db.commit()
    db.refresh(row)

    return equipment_register_out(row)


@router.delete("/equipment-register/{rid}", status_code=204)
def delete_equipment_register(
    rid: int,
    db: Session = Depends(get_db),
):
    row = db.get(EquipmentRegister, rid)

    if not row:
        raise HTTPException(
            404,
            "Equipment register entry not found.",
        )

    db.delete(row)
    db.commit()


@router.get("/projects/{code}/material-register")
def list_material_register(
    code: str,
    db: Session = Depends(get_db),
):
    p = find_project(db, code)

    rows = db.scalars(
        select(MaterialRegister)
        .where(MaterialRegister.project_id == p.id)
        .order_by(MaterialRegister.id)
    ).all()

    return [
        material_register_out(row, db)
        for row in rows
    ]


@router.post("/projects/{code}/material-register", status_code=201)
def add_material_register(
    code: str,
    body: MaterialRegisterIn,
    db: Session = Depends(get_db),
):
    p = find_project(db, code)
    description, unit = body.description.strip(), body.unit.strip()

    duplicate = db.scalar(
        select(MaterialRegister).where(
            MaterialRegister.project_id == p.id,
            MaterialRegister.description == description,
            MaterialRegister.unit == unit,
        )
    )

    if duplicate:
        raise HTTPException(
            409,
            "This material is already registered for the project.",
        )

    row = MaterialRegister(
        project_id=p.id,
        description=description,
        unit=unit,
        opening_stock=body.opening_stock,
        rate=body.rate,
    )

    db.add(row)
    db.commit()
    db.refresh(row)

    return material_register_out(row, db)


@router.put("/material-register/{rid}")
def edit_material_register(
    rid: int,
    body: MaterialRegisterIn,
    db: Session = Depends(get_db),
):
    row = db.get(MaterialRegister, rid)

    if not row:
        raise HTTPException(
            404,
            "Material register entry not found.",
        )

    description, unit = body.description.strip(), body.unit.strip()

    duplicate = db.scalar(
        select(MaterialRegister).where(
            MaterialRegister.project_id == row.project_id,
            MaterialRegister.description == description,
            MaterialRegister.unit == unit,
            MaterialRegister.id != rid,
        )
    )

    if duplicate:
        raise HTTPException(
            409,
            "This material is already registered for the project.",
        )

    row.description, row.unit = description, unit
    row.opening_stock = body.opening_stock
    row.rate = body.rate

    db.commit()
    db.refresh(row)

    return material_register_out(row, db)


@router.delete("/material-register/{rid}", status_code=204)
def delete_material_register(
    rid: int,
    db: Session = Depends(get_db),
):
    row = db.get(MaterialRegister, rid)

    if not row:
        raise HTTPException(
            404,
            "Material register entry not found.",
        )

    db.delete(row)
    db.commit()


# ---------------------------------------------------------------- rates (machines per hour, materials per unit)

class RateIn(BaseModel):
    kind: Literal["equipment", "material"]
    name: str = Field(min_length=2, max_length=160)
    unit: str | None = Field(default=None, max_length=20)
    rate: int = Field(gt=0, le=10**10)

    @model_validator(mode="after")
    def need_unit(self):
        if self.kind == "material" and not (self.unit or "").strip():
            raise ValueError("a material rate needs its unit")
        return self


@router.put("/projects/{code}/rates")
def set_rate(
    code: str,
    body: RateIn,
    db: Session = Depends(get_db),
):
    p = find_project(db, code)

    key = (
        norm(body.name)
        if body.kind == "equipment"
        else mkey(body.name, body.unit or "")
    )

    row = db.scalar(
        select(ProjectRate).where(
            ProjectRate.project_id == p.id,
            ProjectRate.kind == body.kind,
            ProjectRate.key == key,
        )
    )

    if not row:
        row = ProjectRate(
            project_id=p.id,
            kind=body.kind,
            key=key,
        )
        db.add(row)

    row.label = body.name.strip()
    row.unit = (
        (body.unit or "hour").strip()
        if body.kind == "material"
        else "hour"
    )
    row.rate = body.rate

    db.commit()

    return {
        "id": row.id,
        "kind": row.kind,
        "label": row.label,
        "unit": row.unit,
        "rate": row.rate,
    }


@router.delete("/rates/{rid}", status_code=204)
def remove_rate(
    rid: int,
    db: Session = Depends(get_db),
):
    row = db.get(ProjectRate, rid)

    if not row:
        raise HTTPException(404, "Rate not found.")

    db.delete(row)
    db.commit()


# ---------------------------------------------------------------- project contract items

class ContractItemIn(BaseModel):
    item_no: str = Field(min_length=1, max_length=50)
    description: str = Field(min_length=2, max_length=300)
    unit: Literal["m", "m2", "m3", "kg", "Ls", "pcs"]
    quantity: Decimal = Field(gt=0, lt=10**28)
    rate: Decimal = Field(gt=0, lt=10**28)
    section_id: int | None = None
    subsection_id: int | None = None

    @field_validator("item_no", "description")
    @classmethod
    def strip_contract_text(cls, value: str):
        value = value.strip()
        if not value:
            raise ValueError("This field is required.")
        return value


def contract_item_row(item: ProjectContractItem) -> dict:
    return {
        "id": item.id,
        "project_id": item.project_id,
        "item_no": item.item_no,
        "description": item.description,
        "unit": item.unit,
        "quantity": str(item.quantity),
        "rate": str(item.rate),
        "amount": str(item.amount),
        "section_id": item.section_id,
        "subsection_id": item.subsection_id,
    }


def validate_contract_assignment(
    db: Session,
    project_id: int,
    section_id: int | None,
    subsection_id: int | None,
):
    if subsection_id is not None and section_id is None:
        raise HTTPException(422, "Choose a section before choosing a subsection.")

    if section_id is not None:
        section = db.get(ContractSection, section_id)
        if not section or section.project_id != project_id:
            raise HTTPException(422, "The selected section does not belong to this project.")

    if subsection_id is not None:
        subsection = db.get(ContractSubsection, subsection_id)
        if not subsection or subsection.section_id != section_id:
            raise HTTPException(422, "The selected subsection does not belong to this section.")


def find_contract_item(db: Session, item_id: int) -> ProjectContractItem:
    item = db.get(ProjectContractItem, item_id)
    if not item:
        raise HTTPException(404, "Contract item not found.")
    return item


@router.get("/projects/{code}/contract-items")
def list_contract_items(code: str, db: Session = Depends(get_db)):
    project = find_project(db, code)

    items = db.scalars(
        select(ProjectContractItem)
        .where(ProjectContractItem.project_id == project.id)
        .order_by(ProjectContractItem.id)
    ).all()

    return [contract_item_row(item) for item in items]


@router.post("/projects/{code}/contract-items", status_code=201)
def add_contract_item(
    code: str,
    data: ContractItemIn,
    db: Session = Depends(get_db),
):
    project = find_project(db, code)

    # Item numbers are free text chosen by the admin; the same number may
    # be used more than once (for example in different sections).
    validate_contract_assignment(db, project.id, data.section_id, data.subsection_id)

    item = ProjectContractItem(
        project_id=project.id,
        item_no=data.item_no,
        section_id=data.section_id,
        subsection_id=data.subsection_id,
        description=data.description,
        unit=data.unit,
        quantity=data.quantity,
        rate=data.rate,
        amount=data.quantity * data.rate,
    )

    db.add(item)
    db.commit()
    db.refresh(item)

    return contract_item_row(item)


@router.put("/contract-items/{item_id}")
def edit_contract_item(
    item_id: int,
    data: ContractItemIn,
    db: Session = Depends(get_db),
):
    item = find_contract_item(db, item_id)

    validate_contract_assignment(db, item.project_id, data.section_id, data.subsection_id)

    item.item_no = data.item_no
    item.section_id = data.section_id
    item.subsection_id = data.subsection_id
    item.description = data.description
    item.unit = data.unit
    item.quantity = data.quantity
    item.rate = data.rate
    item.amount = data.quantity * data.rate

    db.commit()
    db.refresh(item)

    return contract_item_row(item)


@router.delete("/contract-items/{item_id}", status_code=204)
def remove_contract_item(
    item_id: int,
    db: Session = Depends(get_db),
):
    item = find_contract_item(db, item_id)

    used = db.scalar(
        select(func.count())
        .select_from(ReportSubcontractWork)
        .where(ReportSubcontractWork.contract_item_id == item_id)
    ) or 0
    if used:
        raise HTTPException(
            409,
            f"This item is used in {used} report line(s) and cannot be deleted.",
        )

    db.delete(item)
    db.commit()


# ---------------------------------------------------------------- contract sections and subsections
# Sections belong to the project and group its contracted work items.

class ContractSectionIn(BaseModel):
    number: str = Field(default="", max_length=30)
    name: str = Field(min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=500)


class ContractSubsectionIn(ContractSectionIn):
    pass


def contract_subsection_row(sub: ContractSubsection) -> dict:
    return {
        "id": sub.id,
        "section_id": sub.section_id,
        "number": sub.number or "",
        "name": sub.name,
        "description": sub.description,
        "sort_order": sub.sort_order,
    }


def contract_section_row(section: ContractSection) -> dict:
    return {
        "id": section.id,
        "project_id": section.project_id,
        "number": section.number or "",
        "name": section.name,
        "description": section.description,
        "sort_order": section.sort_order,
        "subsections": [contract_subsection_row(s) for s in section.subsections],
    }


def find_contract_section(db: Session, sid: int) -> ContractSection:
    section = db.get(ContractSection, sid)
    if not section:
        raise HTTPException(404, "Contract section not found.")
    return section


def find_contract_subsection(db: Session, ssid: int) -> ContractSubsection:
    subsection = db.get(ContractSubsection, ssid)
    if not subsection:
        raise HTTPException(404, "Contract subsection not found.")
    return subsection


@router.get("/projects/{code}/contract-sections")
def list_contract_sections(code: str, db: Session = Depends(get_db)):
    project = find_project(db, code)
    sections = db.scalars(
        select(ContractSection)
        .where(ContractSection.project_id == project.id)
        .order_by(ContractSection.sort_order, ContractSection.id)
    ).all()
    return [contract_section_row(section) for section in sections]


@router.post("/projects/{code}/contract-sections", status_code=201)
def add_contract_section(
    code: str,
    body: ContractSectionIn,
    db: Session = Depends(get_db),
):
    project = find_project(db, code)
    next_order = (
        db.scalar(
            select(func.max(ContractSection.sort_order)).where(
                ContractSection.project_id == project.id
            )
        )
        or 0
    ) + 1

    section = ContractSection(
        project_id=project.id,
        number=body.number.strip(),
        name=body.name.strip(),
        description=(body.description or "").strip() or None,
        sort_order=next_order,
    )
    db.add(section)
    db.commit()
    db.refresh(section)
    return contract_section_row(section)


@router.put("/contract-sections/{sid}")
def update_contract_section(
    sid: int,
    body: ContractSectionIn,
    db: Session = Depends(get_db),
):
    section = find_contract_section(db, sid)
    section.number = body.number.strip()
    section.name = body.name.strip()
    section.description = (body.description or "").strip() or None
    db.commit()
    db.refresh(section)
    return contract_section_row(section)


@router.delete("/contract-sections/{sid}", status_code=204)
def delete_contract_section(sid: int, db: Session = Depends(get_db)):
    section = find_contract_section(db, sid)
    assigned = db.scalar(
        select(func.count())
        .select_from(ProjectContractItem)
        .where(ProjectContractItem.section_id == sid)
    ) or 0
    if assigned:
        raise HTTPException(
            409,
            f"Cannot delete this section: {assigned} item(s) are assigned to it. "
            "Reassign those items first.",
        )
    db.delete(section)
    db.commit()


@router.post("/contract-sections/{sid}/subsections", status_code=201)
def add_contract_subsection(
    sid: int,
    body: ContractSubsectionIn,
    db: Session = Depends(get_db),
):
    section = find_contract_section(db, sid)
    next_order = (
        db.scalar(
            select(func.max(ContractSubsection.sort_order)).where(
                ContractSubsection.section_id == sid
            )
        )
        or 0
    ) + 1

    subsection = ContractSubsection(
        section_id=section.id,
        number=body.number.strip(),
        name=body.name.strip(),
        description=(body.description or "").strip() or None,
        sort_order=next_order,
    )
    db.add(subsection)
    db.commit()
    db.refresh(subsection)
    return contract_subsection_row(subsection)


@router.put("/contract-subsections/{ssid}")
def update_contract_subsection(
    ssid: int,
    body: ContractSubsectionIn,
    db: Session = Depends(get_db),
):
    subsection = find_contract_subsection(db, ssid)
    subsection.number = body.number.strip()
    subsection.name = body.name.strip()
    subsection.description = (body.description or "").strip() or None
    db.commit()
    db.refresh(subsection)
    return contract_subsection_row(subsection)


@router.delete("/contract-subsections/{ssid}", status_code=204)
def delete_contract_subsection(ssid: int, db: Session = Depends(get_db)):
    subsection = find_contract_subsection(db, ssid)
    assigned = db.scalar(
        select(func.count())
        .select_from(ProjectContractItem)
        .where(ProjectContractItem.subsection_id == ssid)
    ) or 0
    if assigned:
        raise HTTPException(
            409,
            f"Cannot delete this subsection: {assigned} item(s) are assigned to it. "
            "Reassign those items first.",
        )
    db.delete(subsection)
    db.commit()


# ---------------------------------------------------------------- subcontractors (added and managed by Admin only)

class SubIn(BaseModel):
    number: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=2, max_length=160)
    scope: str = Field(min_length=2, max_length=300)
    unit: Literal["m", "m2", "m3", "kg", "Ls", "pcs"]
    rate: Decimal = Field(gt=0, le=10**10)
    agreed_amount: Decimal = Field(gt=0, le=10**11)
    start_date: date | None = None
    end_date: date | None = None
    status: Literal[
        "Planned",
        "Active",
        "Completed",
        "Terminated",
    ] = "Active"
    notes: str | None = Field(default=None, max_length=1000)

    @field_validator("number", "name", "scope")
    @classmethod
    def strip_text(cls, v: str):
        v = v.strip()
        if len(v) < 2:
            raise ValueError("is too short")
        return v

    @model_validator(mode="after")
    def check_dates(self):
        if (
            self.start_date
            and self.end_date
            and self.end_date < self.start_date
        ):
            raise ValueError(
                "the end date must not be before the start date"
            )
        return self


class SubCostIn(BaseModel):
    cost_date: date
    description: str = Field(min_length=2, max_length=200)
    quantity: float | None = Field(default=None, gt=0, le=10**9)
    unit: str | None = Field(default=None, max_length=20)
    rate: Decimal | None = Field(default=None, gt=0, le=10**10)
    amount: Decimal | None = Field(default=None, gt=0, le=10**11)
    notes: str | None = Field(default=None, max_length=1000)

    @field_validator("description")
    @classmethod
    def strip_text(cls, v: str):
        v = v.strip()
        if len(v) < 2:
            raise ValueError("is too short")
        return v

    @model_validator(mode="after")
    def check_amounts(self):
        if (self.quantity is None) != (self.rate is None):
            raise ValueError(
                "enter both a quantity and a rate, or neither"
            )

        if self.quantity is not None and not (self.unit or "").strip():
            raise ValueError("enter the unit for the quantity")

        if self.quantity is None and self.amount is None:
            raise ValueError(
                "enter an amount, or a quantity and a rate"
            )

        return self

    def total(self) -> Decimal:
        return (
            Decimal(str(self.quantity)) * self.rate
        ).quantize(Decimal("0.01")) if self.quantity is not None else self.amount


class SubItemIn(BaseModel):
    description: str = Field(min_length=2, max_length=300)
    unit: Literal["m", "m2", "m3", "kg", "Ls", "pcs"]
    quantity: Decimal = Field(gt=0, le=10**10)
    rate: Decimal = Field(gt=0, le=10**10)

    @field_validator("description")
    @classmethod
    def strip_description(cls, v: str):
        v = v.strip()

        if len(v) < 2:
            raise ValueError("Description is too short.")

        return v

    def total(self) -> Decimal:
        return (
            self.quantity * self.rate
        ).quantize(Decimal("0.01"))


def find_sub(db: Session, sid: int) -> Subcontractor:
    s = db.get(Subcontractor, sid)

    if not s:
        raise HTTPException(404, "Subcontractor not found.")

    return s


def sub_item_row(item: SubcontractorItem) -> dict:
    return {
        "id": item.id,
        "subcontractor_id": item.subcontractor_id,
        "description": item.description,
        "unit": item.unit,
        "quantity": float(item.quantity),
        "rate": float(item.rate),
        "amount": float(item.amount),
    }


def find_sub_item(
    db: Session,
    item_id: int,
) -> SubcontractorItem:
    item = db.get(SubcontractorItem, item_id)

    if not item:
        raise HTTPException(
            404,
            "Subcontractor work item not found.",
        )

    return item


# ---------------------------------------------------------------- subcontractor contracted work items
# These are agreed work-scope items, NOT actual spending records.
# They must never be included in subcontractor spending calculations.

@router.get("/subcontractors/{sid}/items")
def list_sub_items(
    sid: int,
    db: Session = Depends(get_db),
):
    s = find_sub(db, sid)

    items = db.scalars(
        select(SubcontractorItem)
        .where(SubcontractorItem.subcontractor_id == s.id)
        .order_by(SubcontractorItem.id)
    ).all()

    return [
        sub_item_row(item)
        for item in items
    ]


@router.post("/subcontractors/{sid}/items", status_code=201)
def add_sub_item(
    sid: int,
    body: SubItemIn,
    db: Session = Depends(get_db),
):
    s = find_sub(db, sid)

    if s.status == "Terminated":
        raise HTTPException(
            409,
            "Work items cannot be added to a terminated subcontractor.",
        )

    item = SubcontractorItem(
        subcontractor_id=s.id,
        description=body.description,
        unit=body.unit,
        quantity=body.quantity,
        rate=body.rate,
        amount=body.total(),
    )

    db.add(item)
    db.commit()
    db.refresh(item)

    return sub_item_row(item)


@router.put("/subcontractor-items/{item_id}")
def edit_sub_item(
    item_id: int,
    body: SubItemIn,
    db: Session = Depends(get_db),
):
    item = find_sub_item(db, item_id)
    s = find_sub(db, item.subcontractor_id)

    if s.status == "Terminated":
        raise HTTPException(
            409,
            "Work items cannot be edited for a terminated subcontractor.",
        )

    item.description = body.description
    item.unit = body.unit
    item.quantity = body.quantity
    item.rate = body.rate
    item.amount = body.total()

    db.commit()
    db.refresh(item)

    return sub_item_row(item)


@router.delete("/subcontractor-items/{item_id}", status_code=204)
def delete_sub_item(
    item_id: int,
    db: Session = Depends(get_db),
):
    item = find_sub_item(db, item_id)

    db.delete(item)
    db.commit()


# ---------------------------------------------------------------- subcontractor management and actual spending records

def sub_dup(
    db: Session,
    pid: int,
    number: str,
    name: str,
    except_id: int | None = None,
):
    q = select(Subcontractor.id).where(
        Subcontractor.project_id == pid,
        func.lower(Subcontractor.name) == name.strip().lower(),
    )

    if except_id:
        q = q.where(Subcontractor.id != except_id)

    if db.scalar(q):
        raise HTTPException(
            409,
            "This project already has a subcontractor with that name.",
        )

    nq = select(Subcontractor.id).where(
        Subcontractor.project_id == pid,
        func.lower(Subcontractor.number) == number.strip().lower(),
    )

    if except_id:
        nq = nq.where(Subcontractor.id != except_id)

    if db.scalar(nq):
        raise HTTPException(
            409,
            "This project already has that subcontractor number.",
        )


@router.post("/projects/{code}/subcontractors", status_code=201)
def add_sub(
    code: str,
    body: SubIn,
    db: Session = Depends(get_db),
):
    p = find_project(db, code)
    sub_dup(db, p.id, body.number, body.name)

    s = Subcontractor(
        project_id=p.id,
        number=body.number.strip(),
        name=body.name,
        scope=body.scope,
        unit=body.unit,
        rate=body.rate,
        agreed_amount=body.agreed_amount,
    )

    db.add(s)
    db.commit()

    return {"id": s.id}


@router.put("/subcontractors/{sid}")
def edit_sub(
    sid: int,
    body: SubIn,
    db: Session = Depends(get_db),
):
    s = find_sub(db, sid)
    sub_dup(db, s.project_id, body.number, body.name, sid)

    s.number = body.number.strip()
    s.name = body.name
    s.scope = body.scope
    s.unit = body.unit
    s.rate = body.rate
    s.agreed_amount = body.agreed_amount

    db.commit()

    return {"id": s.id}


@router.delete("/subcontractors/{sid}", status_code=204)
def delete_sub(
    sid: int,
    db: Session = Depends(get_db),
):
    s = find_sub(db, sid)

    cost_count = db.scalar(
        select(func.count())
        .select_from(SubcontractorCost)
        .where(SubcontractorCost.subcontractor_id == s.id)
    ) or 0

    if cost_count:
        raise HTTPException(
            409,
            "This subcontractor has cost history and cannot be deleted. "
            "Change its status to Terminated instead.",
        )

    # Contracted items are removed through the Subcontractor.items
    # delete-orphan relationship when the subcontractor is deleted.
    db.delete(s)
    db.commit()


def check_date(d: date):
    if d > date.today() + timedelta(days=1):
        raise HTTPException(
            422,
            "cost_date: a cost can't be dated in the future.",
        )


def apply_sub_cost(
    c: SubcontractorCost,
    b: SubCostIn,
):
    c.cost_date = b.cost_date
    c.description = b.description.strip()
    c.quantity = b.quantity
    c.unit = (b.unit or "").strip() or None
    c.rate = b.rate
    c.amount = b.total()
    c.notes = (b.notes or "").strip() or None


@router.post("/subcontractors/{sid}/costs", status_code=201)
def add_sub_cost(
    sid: int,
    body: SubCostIn,
    db: Session = Depends(get_db),
):
    s = find_sub(db, sid)

    if s.status == "Terminated":
        raise HTTPException(
            409,
            "New costs cannot be added to a terminated subcontractor.",
        )

    require_approved_report(db, s.project_id)
    check_date(body.cost_date)

    c = SubcontractorCost(subcontractor_id=s.id)
    apply_sub_cost(c, body)

    db.add(c)
    db.commit()

    return sub_row(c)


def find_sub_cost(
    db: Session,
    cid: int,
) -> SubcontractorCost:
    c = db.get(SubcontractorCost, cid)

    if not c:
        raise HTTPException(
            404,
            "Cost record not found.",
        )

    return c


@router.put("/subcontractor-costs/{cid}")
def edit_sub_cost(
    cid: int,
    body: SubCostIn,
    db: Session = Depends(get_db),
):
    c = find_sub_cost(db, cid)
    s = find_sub(db, c.subcontractor_id)

    require_approved_report(db, s.project_id)
    check_date(body.cost_date)

    apply_sub_cost(c, body)

    db.commit()

    return sub_row(c)


@router.delete("/subcontractor-costs/{cid}", status_code=204)
def delete_sub_cost(
    cid: int,
    db: Session = Depends(get_db),
):
    db.delete(find_sub_cost(db, cid))
    db.commit()


# ---------------------------------------------------------------- reviewing daily reports

class ReturnIn(BaseModel):
    note: str = Field(min_length=3, max_length=500)


def history_out(db: Session, r: Report) -> list[dict]:
    return [
        dict(
            action=e.action,
            note=e.note,
            by=e.by,
            at=e.at,
        )
        for e in db.scalars(
            select(ReportEvent)
            .where(ReportEvent.report_id == r.id)
            .order_by(ReportEvent.id.desc())
        )
    ]


def snapshot_report_rates(
    db: Session,
    report: Report,
) -> None:
    rates = list(
        db.scalars(
            select(ProjectRate).where(
                ProjectRate.project_id == report.project_id
            )
        )
    )

    equipment_rates = {
        rate.key: rate
        for rate in rates
        if rate.kind == "equipment"
    }

    material_rates = {
        rate.key: rate
        for rate in rates
        if rate.kind == "material"
    }

    equipment_lines = db.scalars(
        select(ReportEquipment).where(
            ReportEquipment.report_id == report.id
        )
    )

    for line in equipment_lines:
        # The price Admin recorded in the Equipment register comes first;
        # the project rate list is the fallback.
        register = (
            db.get(EquipmentRegister, line.equipment_register_id)
            if line.equipment_register_id
            else None
        )
        priced = register_equipment_price(register) if register else None

        if priced:
            line.rate_snapshot, line.rate_unit = priced
            line.rate_source = "approval_snapshot"
            continue

        rate = equipment_rates.get(norm(line.name))
        line.rate_snapshot = int(rate.rate) if rate else None
        line.rate_unit = "hour" if rate else None
        line.rate_source = "approval_snapshot" if rate else None

    material_lines = db.scalars(
        select(ReportMaterial).where(
            ReportMaterial.report_id == report.id
        )
    )

    for line in material_lines:
        # The price Admin recorded in the Materials register comes first;
        # the project rate list is the fallback.
        register = (
            db.get(MaterialRegister, line.material_register_id)
            if line.material_register_id
            else None
        )
        if register is not None and register.rate is not None:
            line.rate_snapshot = round(float(register.rate))
            line.rate_source = "approval_snapshot"
            continue

        rate = material_rates.get(mkey(line.name, line.unit))
        line.rate_snapshot = int(rate.rate) if rate else None
        line.rate_source = "approval_snapshot" if rate else None

    # Subcontracted work is priced at the contract rate of its contracted item.
    for line, contract_rate in db.execute(
        select(ReportSubcontractWork, ProjectContractItem.rate)
        .join(
            ProjectContractItem,
            ProjectContractItem.id == ReportSubcontractWork.contract_item_id,
        )
        .where(ReportSubcontractWork.report_id == report.id)
    ).all():
        line.rate_snapshot = contract_rate


@router.post("/reports/{code}/approve")
def approve_report(
    code: str,
    db: Session = Depends(get_db),
    admin: AdminUser = Depends(admin_only),
):
    r = find_report(db, code)

    if r.status == "Approved":
        raise HTTPException(
            409,
            "This report is already approved.",
        )

    if r.status == "Returned":
        raise HTTPException(
            409,
            "This report was returned for correction. "
            "It must be corrected and resubmitted before it can be approved.",
        )

    snapshot_report_rates(db, r)

    r.status = "Approved"
    r.return_note = None
    r.reviewed_at = now()
    r.reviewed_by = admin.email

    log_event(db, r, "approved", admin.email)

    db.commit()

    return {
        "id": r.code,
        "status": r.status,
    }


@router.post("/reports/{code}/return")
def return_report(
    code: str,
    body: ReturnIn,
    db: Session = Depends(get_db),
    admin: AdminUser = Depends(admin_only),
):
    r = find_report(db, code)

    if r.status == "Returned":
        raise HTTPException(
            409,
            "This report has already been returned for correction.",
        )

    has_verified_work = db.scalar(
        select(ReportWorkVerification.id)
        .join(
            ReportWork,
            ReportWork.id == ReportWorkVerification.report_work_id,
        )
        .where(ReportWork.report_id == r.id)
        .limit(1)
    )

    if has_verified_work:
        raise HTTPException(
            409,
            "This report has verified work quantities and cannot be returned. "
            "Its verification history must be preserved.",
        )

    r.status = "Returned"
    r.return_note = body.note.strip()
    r.reviewed_at = now()
    r.reviewed_by = admin.email

    log_event(
        db,
        r,
        "returned",
        admin.email,
        r.return_note,
    )

    db.commit()

    return {
        "id": r.code,
        "status": r.status,
    }


@router.post("/reports/{code}/resubmit")
def resubmit_report(
    code: str,
    db: Session = Depends(get_db),
    admin: AdminUser = Depends(admin_only),
):
    r = find_report(db, code)

    if r.status != "Returned":
        raise HTTPException(
            409,
            "Only a returned report can be resubmitted.",
        )

    ensure_one_report_per_day(db, r.project_id, r.site_id, r.report_date, r.supervisor_id, r.id)

    r.status = "Pending"
    r.return_note = None
    r.reviewed_at = None
    r.reviewed_by = None

    log_event(
        db,
        r,
        "resubmitted",
        admin.email,
    )

    db.commit()

    return {
        "id": r.code,
        "status": r.status,
    }


@router.get("/reports/{code}/history")
def report_history(
    code: str,
    db: Session = Depends(get_db),
):
    return history_out(db, find_report(db, code))


# ---------------------------------------------------------------- progress over time

@router.get("/projects/{code}/progress")
def project_progress(
    code: str,
    db: Session = Depends(get_db),
):
    p = find_project(db, code)

    # Manual BOQ quantity verifications, grouped by the date Admin verified them.
    manual_rows = db.execute(
        select(
            BoqVerifiedProgress.verification_date,
            func.sum(
                BoqVerifiedProgress.verified_quantity * BoqItem.rate
            ),
        )
        .join(
            BoqItem,
            BoqItem.id == BoqVerifiedProgress.boq_item_id,
        )
        .where(BoqItem.project_id == p.id)
        .group_by(BoqVerifiedProgress.verification_date)
    ).all()

    # Report-work verifications, grouped by verification date.
    report_rows = db.execute(
        select(
            ReportWorkVerification.verification_date,
            func.sum(
                ReportWorkVerification.verified_quantity * BoqItem.rate
            ),
            func.count(func.distinct(Report.id)),
        )
        .join(
            ReportWork,
            ReportWork.id == ReportWorkVerification.report_work_id,
        )
        .join(
            Report,
            Report.id == ReportWork.report_id,
        )
        .join(
            BoqItem,
            BoqItem.id == ReportWork.boq_item_id,
        )
        .where(
            Report.project_id == p.id,
            Report.status == APPROVED,
        )
        .group_by(ReportWorkVerification.verification_date)
    ).all()

    # Combine both verification sources by date.
    daily = {}

    for verification_date, value in manual_rows:
        daily.setdefault(
            verification_date,
            {"value": 0.0, "reports": 0},
        )
        daily[verification_date]["value"] += float(value or 0)

    for verification_date, value, report_count in report_rows:
        daily.setdefault(
            verification_date,
            {"value": 0.0, "reports": 0},
        )
        daily[verification_date]["value"] += float(value or 0)
        daily[verification_date]["reports"] += report_count or 0

    cum = 0.0
    timeline = []

    for verification_date in sorted(daily):
        value = daily[verification_date]["value"]
        cum += value

        timeline.append(
            dict(
                date=verification_date,
                work_value=int(round(value)),
                cumulative=int(round(cum)),
                progress=(
                    min(
                        100,
                        round(cum * 100 / p.contract_value),
                    )
                    if p.contract_value
                    else 0
                ),
                reports=daily[verification_date]["reports"],
            )
        )

    by_status = {
        k: v
        for k, v in db.execute(
            select(
                Report.status,
                func.count(),
            )
            .where(Report.project_id == p.id)
            .group_by(Report.status)
        ).all()
    }

    # Recorded costs (shown next to turnover; no longer the basis of financial progress).
    events = cost_events(db, [p.id])
    total_costs = sum(
        amt for _, _, _, amt in events
    )

    # Financial progress = turnover (revenue earned) / contract value.
    # Same turnover figure as the project list and the Overview page.
    turnover = stats(db, [p.id])[p.id]["earned"]
    fin_pct = fin_progress(p.contract_value, turnover)

    return {
        "contract_value": p.contract_value,
        "timeline": timeline,
        "reports": {
            k: by_status.get(k, 0)
            for k in ("Pending", "Approved", "Returned")
        },
        "physical": {
            "verified_work_value": int(round(cum)),
            "pct": (
                min(
                    100,
                    round(cum * 100 / p.contract_value),
                )
                if p.contract_value
                else 0
            ),
        },
        "financial": {
            "turnover": int(round(turnover)),
            "total_costs": total_costs,
            "budget": p.contract_value,
            "remaining": p.contract_value - int(round(turnover)),
            "pct": fin_pct,
        },
    }