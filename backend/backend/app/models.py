
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    LargeBinary,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


class Supervisor(Base):
    __tablename__ = "supervisors"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True, index=True, default="TMP")
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(160), unique=True)
    phone: Mapped[str] = mapped_column(String(30))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    status: Mapped[str] = mapped_column(String(20), default="active")  # pending | active | disabled
    password_hash: Mapped[str | None] = mapped_column(String(300), nullable=True)
    must_change_password: Mapped[bool] = mapped_column(default=False, nullable=False)
    token_version: Mapped[int] = mapped_column(default=0)


class ProjectSupervisor(Base):
    __tablename__ = "project_supervisors"
    __table_args__ = (UniqueConstraint("project_id", "supervisor_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    supervisor_id: Mapped[int] = mapped_column(
        ForeignKey("supervisors.id", ondelete="CASCADE"), index=True
    )


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120))
    district: Mapped[str] = mapped_column(String(60))
    status: Mapped[str] = mapped_column(String(20), default="Planning")
    contract_value: Mapped[int] = mapped_column(BigInteger)
    supervisor_id: Mapped[int | None] = mapped_column(
        ForeignKey("supervisors.id"), nullable=True
    )
    project_type: Mapped[str | None] = mapped_column(String(80), nullable=True)
    client: Mapped[str | None] = mapped_column(String(160), nullable=True)
    consultant: Mapped[str | None] = mapped_column(String(160), nullable=True)
    location: Mapped[str | None] = mapped_column(String(200), nullable=True)
    start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    end_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    supervisor: Mapped[Supervisor | None] = relationship(
        foreign_keys=[supervisor_id]
    )
    supervisors: Mapped[list["Supervisor"]] = relationship(
        secondary="project_supervisors",
        order_by="Supervisor.name",
    )
    sites: Mapped[list["Site"]] = relationship(
        cascade="all, delete-orphan",
        order_by="Site.id",
    )
    boq_items: Mapped[list["BoqItem"]] = relationship(
        cascade="all, delete-orphan",
        order_by="BoqItem.item_no",
    )
    boq_bills: Mapped[list["BoqBill"]] = relationship(
        cascade="all, delete-orphan",
        order_by="BoqBill.sort_order",
    )
    costs: Mapped[list["CostEntry"]] = relationship(
        cascade="all, delete-orphan"
    )
    subcontractors: Mapped[list["Subcontractor"]] = relationship(
        cascade="all, delete-orphan"
    )
    rates: Mapped[list["ProjectRate"]] = relationship(
        cascade="all, delete-orphan"
    )


class Site(Base):
    __tablename__ = "sites"
    __table_args__ = (UniqueConstraint("project_id", "name"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(60))


class BoqBill(Base):
    __tablename__ = "boq_bills"
    __table_args__ = (UniqueConstraint("project_id", "bill_number"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"),
        index=True,
    )
    bill_number: Mapped[int]
    name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    sort_order: Mapped[int] = mapped_column(default=0)

    items: Mapped[list["BoqItem"]] = relationship(
        back_populates="bill",
        order_by="BoqItem.bill_order",
    )


class BoqItem(Base):
    __tablename__ = "boq_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"),
        index=True,
    )

    section_id: Mapped[int | None] = mapped_column(
        ForeignKey("boq_sections.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    subsection_id: Mapped[int | None] = mapped_column(
        ForeignKey("boq_subsections.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    # Original tender item code. Never automatically renumber.
    item_no: Mapped[str] = mapped_column(String(50))

    bill_id: Mapped[int | None] = mapped_column(
        ForeignKey("boq_bills.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    bill_order: Mapped[int | None] = mapped_column(nullable=True)

    bill: Mapped["BoqBill | None"] = relationship(back_populates="items")

    description: Mapped[str] = mapped_column(Text)
    unit: Mapped[str] = mapped_column(String(20))

    # Unconstrained decimal precision for BOQ rates and quantities.
    rate: Mapped[Decimal] = mapped_column(Numeric(), nullable=False)
    quantity: Mapped[Decimal | None] = mapped_column(
        Numeric(), nullable=True
    )


class Report(Base):
    __tablename__ = "reports"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"), index=True)
    site_id: Mapped[int] = mapped_column(ForeignKey("sites.id"))
    supervisor_id: Mapped[int | None] = mapped_column(
        ForeignKey("supervisors.id"), nullable=True
    )
    report_date: Mapped[date] = mapped_column(Date, index=True)
    activity: Mapped[str] = mapped_column(String(120))
    status: Mapped[str] = mapped_column(String(20), default="Pending")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    number: Mapped[int | None] = mapped_column(nullable=True)
    start_time: Mapped[str | None] = mapped_column(String(5), nullable=True)
    end_time: Mapped[str | None] = mapped_column(String(5), nullable=True)
    challenge: Mapped[str | None] = mapped_column(Text, nullable=True)
    return_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    reviewed_by: Mapped[str | None] = mapped_column(String(254), nullable=True)


class ReportWork(Base):
    __tablename__ = "report_work"
    __table_args__ = (UniqueConstraint("report_id", "boq_item_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    report_id: Mapped[int] = mapped_column(
        ForeignKey("reports.id", ondelete="CASCADE"), index=True
    )
    boq_item_id: Mapped[int] = mapped_column(
        ForeignKey("boq_items.id", ondelete="CASCADE"), index=True
    )

    # Supervisor-reported quantity: preserve decimal precision.
    quantity: Mapped[Decimal] = mapped_column(Numeric(), nullable=False)


class ReportWorkVerification(Base):
    __tablename__ = "report_work_verifications"

    id: Mapped[int] = mapped_column(primary_key=True)
    report_work_id: Mapped[int] = mapped_column(
        ForeignKey("report_work.id", ondelete="RESTRICT"),
        index=True,
    )

    # Admin-verified quantity: preserve decimal precision.
    verified_quantity: Mapped[Decimal] = mapped_column(Numeric(), nullable=False)

    verification_date: Mapped[date] = mapped_column(Date, index=True)
    verified_by: Mapped[str] = mapped_column(String(160))
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class CostEntry(Base):
    __tablename__ = "cost_entries"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    site_id: Mapped[int | None] = mapped_column(ForeignKey("sites.id"), nullable=True)
    report_id: Mapped[int | None] = mapped_column(
        ForeignKey("reports.id"), nullable=True
    )
    category: Mapped[str] = mapped_column(String(20), index=True)
    description: Mapped[str] = mapped_column(Text)
    amount: Mapped[float] = mapped_column(Numeric(18, 2))
    cost_date: Mapped[date] = mapped_column(Date, index=True)
    quantity: Mapped[float | None] = mapped_column(Numeric(14, 2), nullable=True)
    unit: Mapped[str | None] = mapped_column(String(20), nullable=True)
    rate: Mapped[float | None] = mapped_column(Numeric(18, 5), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    number: Mapped[int | None] = mapped_column(nullable=True)


class ReportActivity(Base):
    __tablename__ = "report_activities"

    id: Mapped[int] = mapped_column(primary_key=True)
    report_id: Mapped[int] = mapped_column(
        ForeignKey("reports.id", ondelete="CASCADE"), index=True
    )
    description: Mapped[str] = mapped_column(String(500))
    quantity: Mapped[str | None] = mapped_column(String(100), nullable=True)
    location: Mapped[str | None] = mapped_column(String(200), nullable=True)


class EquipmentRegister(Base):
    __tablename__ = "equipment_register"
    __table_args__ = (UniqueConstraint("project_id", "name", "plate_no"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(120))
    plate_no: Mapped[str] = mapped_column(String(40))
    unit: Mapped[str] = mapped_column(String(20))
    quantity: Mapped[float] = mapped_column(Numeric(14, 2))
    unit_price: Mapped[float] = mapped_column(Numeric(18, 2))


class MaterialRegister(Base):
    __tablename__ = "material_register"

    __table_args__ = (UniqueConstraint("project_id", "description", "unit"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    description: Mapped[str] = mapped_column(String(160))
    unit: Mapped[str] = mapped_column(String(20))
    opening_stock: Mapped[float] = mapped_column(Numeric(14, 2), default=0)

    # Admin-entered rate per unit. No fixed decimal scale.
    rate: Mapped[Decimal] = mapped_column(
        Numeric(), nullable=False, default=Decimal("0")
    )


class ReportEquipment(Base):
    __tablename__ = "report_equipment"

    id: Mapped[int] = mapped_column(primary_key=True)
    report_id: Mapped[int] = mapped_column(
        ForeignKey("reports.id", ondelete="CASCADE"), index=True
    )
    equipment_register_id: Mapped[int | None] = mapped_column(
        ForeignKey("equipment_register.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(120))
    details: Mapped[str | None] = mapped_column(String(200), nullable=True)
    hours: Mapped[float] = mapped_column(Numeric(6, 2), default=0)
    fuel_received: Mapped[float] = mapped_column(Numeric(10, 2), default=0)
    fuel_used: Mapped[float] = mapped_column(Numeric(10, 2), default=0)
    fuel_balance: Mapped[float] = mapped_column(Numeric(10, 2), default=0)
    kind: Mapped[str | None] = mapped_column(String(10), nullable=True)
    trips_sand: Mapped[int | None] = mapped_column(nullable=True)
    trips_stones: Mapped[int | None] = mapped_column(nullable=True)
    fuel_opening: Mapped[float | None] = mapped_column(
        Numeric(10, 2), nullable=True
    )
    rate_snapshot: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    rate_source: Mapped[str | None] = mapped_column(String(24), nullable=True)
    # "hour": cost = hours x rate. "day": cost = one rate per day worked.
    rate_unit: Mapped[str | None] = mapped_column(String(10), nullable=True)


class ReportMaterial(Base):
    __tablename__ = "report_materials"

    id: Mapped[int] = mapped_column(primary_key=True)
    report_id: Mapped[int] = mapped_column(
        ForeignKey("reports.id", ondelete="CASCADE"), index=True
    )
    material_register_id: Mapped[int | None] = mapped_column(
        ForeignKey("material_register.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    kind: Mapped[str] = mapped_column(String(10))
    name: Mapped[str] = mapped_column(String(100))
    quantity: Mapped[float] = mapped_column(Numeric(14, 2))
    unit: Mapped[str] = mapped_column(String(20))
    rate_snapshot: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    rate_source: Mapped[str | None] = mapped_column(String(24), nullable=True)


class ReportSubcontractWork(Base):
    """Subcontracted work done on the report day, chosen from the project's
    contracted items. The cost is quantity x the contract rate, counted once
    the report is approved."""

    __tablename__ = "report_subcontract_work"

    id: Mapped[int] = mapped_column(primary_key=True)
    report_id: Mapped[int] = mapped_column(
        ForeignKey("reports.id", ondelete="CASCADE"), index=True
    )
    contract_item_id: Mapped[int] = mapped_column(
        ForeignKey("project_contract_items.id", ondelete="RESTRICT"), index=True
    )
    quantity: Mapped[Decimal] = mapped_column(Numeric(78, 20), nullable=False)
    # Contract rate copied when the report is approved, so later rate edits
    # never change approved history.
    rate_snapshot: Mapped[Decimal | None] = mapped_column(
        Numeric(78, 20), nullable=True
    )


class ReportWorker(Base):
    __tablename__ = "report_workers"

    id: Mapped[int] = mapped_column(primary_key=True)
    report_id: Mapped[int] = mapped_column(
        ForeignKey("reports.id", ondelete="CASCADE"), index=True
    )
    labor_category_id: Mapped[int | None] = mapped_column(
        ForeignKey("project_labor_categories.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    role: Mapped[str] = mapped_column(String(100))
    headcount: Mapped[int]
    daily_wage: Mapped[int] = mapped_column(BigInteger)


class AdminSettings(Base):
    __tablename__ = "admin_settings"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120), default="Admin")
    email: Mapped[str] = mapped_column(String(160), default="")
    org: Mapped[str] = mapped_column(String(120), default="E-terambere")
    notify_flagged: Mapped[bool] = mapped_column(Boolean, default=True)
    notify_new_report: Mapped[bool] = mapped_column(Boolean, default=False)
    notify_weekly: Mapped[bool] = mapped_column(Boolean, default=True)


class AdminUser(Base):
    __tablename__ = "admin_users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(300))
    token_version: Mapped[int] = mapped_column(default=0)
    is_active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class LoginAttempt(Base):
    __tablename__ = "login_attempts"

    email: Mapped[str] = mapped_column(String(254), primary_key=True)
    failures: Mapped[int] = mapped_column(default=0)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class AuthToken(Base):
    """Hashed single-use tokens for invite and password-reset links."""
    __tablename__ = "auth_tokens"

    id: Mapped[int] = mapped_column(primary_key=True)
    supervisor_id: Mapped[int] = mapped_column(
        ForeignKey("supervisors.id", ondelete="CASCADE"), index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    type: Mapped[str] = mapped_column(String(20))  # invite | reset
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class AuditLog(Base):
    """Auth-related events for supervisors."""
    __tablename__ = "audit_log"

    id: Mapped[int] = mapped_column(primary_key=True)
    supervisor_id: Mapped[int | None] = mapped_column(
        ForeignKey("supervisors.id", ondelete="SET NULL"), nullable=True, index=True
    )
    event: Mapped[str] = mapped_column(String(40))  # invite_sent | password_set | password_reset | login | password_changed
    ip: Mapped[str | None] = mapped_column(String(45), nullable=True)
    detail: Mapped[str | None] = mapped_column(String(200), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class ReportEvent(Base):
    __tablename__ = "report_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    report_id: Mapped[int] = mapped_column(
        ForeignKey("reports.id", ondelete="CASCADE"), index=True
    )
    action: Mapped[str] = mapped_column(String(20))
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    by: Mapped[str | None] = mapped_column(String(254), nullable=True)
    at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class Subcontractor(Base):
    __tablename__ = "subcontractors"

    id: Mapped[int] = mapped_column(primary_key=True)
    number: Mapped[str | None] = mapped_column(String(50), nullable=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(160))
    scope: Mapped[str] = mapped_column(String(300))
    unit: Mapped[str | None] = mapped_column(String(20), nullable=True)
    rate: Mapped[float | None] = mapped_column(Numeric(18, 5), nullable=True)
    agreed_amount: Mapped[float] = mapped_column(Numeric(18, 2))
    start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    end_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="Active")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    costs: Mapped[list["SubcontractorCost"]] = relationship(
        cascade="all, delete-orphan",
        order_by="SubcontractorCost.cost_date",
    )
    items: Mapped[list["SubcontractorItem"]] = relationship(
        cascade="all, delete-orphan",
        order_by="SubcontractorItem.id",
    )


class SubcontractorCost(Base):
    __tablename__ = "subcontractor_costs"

    id: Mapped[int] = mapped_column(primary_key=True)
    subcontractor_id: Mapped[int] = mapped_column(
        ForeignKey("subcontractors.id", ondelete="CASCADE"), index=True
    )
    cost_date: Mapped[date] = mapped_column(Date, index=True)
    description: Mapped[str] = mapped_column(Text)
    quantity: Mapped[float | None] = mapped_column(Numeric(14, 2), nullable=True)
    unit: Mapped[str | None] = mapped_column(String(20), nullable=True)
    rate: Mapped[float | None] = mapped_column(Numeric(18, 5), nullable=True)
    amount: Mapped[float] = mapped_column(Numeric(18, 2))
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)


class SubcontractorItem(Base):
    __tablename__ = "subcontractor_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    subcontractor_id: Mapped[int] = mapped_column(
        ForeignKey("subcontractors.id", ondelete="CASCADE"), index=True
    )
    description: Mapped[str] = mapped_column(String(300), nullable=False)
    unit: Mapped[str] = mapped_column(String(20), nullable=False)
    quantity: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False)
    rate: Mapped[float] = mapped_column(Numeric(18, 5), nullable=False)
    amount: Mapped[float] = mapped_column(Numeric(18, 2), nullable=False)


class ProjectContractItem(Base):
    __tablename__ = "project_contract_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"),
        index=True,
    )
    item_no: Mapped[str] = mapped_column(String(50), nullable=False)
    description: Mapped[str] = mapped_column(String(300), nullable=False)
    unit: Mapped[str] = mapped_column(String(20), nullable=False)
    quantity: Mapped[Decimal] = mapped_column(Numeric(38, 10), nullable=False)
    rate: Mapped[Decimal] = mapped_column(Numeric(38, 10), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(78, 20), nullable=False)
    section_id: Mapped[int | None] = mapped_column(
        ForeignKey("contract_sections.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    subsection_id: Mapped[int | None] = mapped_column(
        ForeignKey("contract_subsections.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )


class ContractSection(Base):
    """A section of the project's contracted (subcontractor) work items."""

    __tablename__ = "contract_sections"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    number: Mapped[str] = mapped_column(String(30), default="")
    name: Mapped[str] = mapped_column(String(160))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    sort_order: Mapped[int] = mapped_column(default=1)

    subsections: Mapped[list["ContractSubsection"]] = relationship(
        cascade="all, delete-orphan",
        order_by="ContractSubsection.sort_order",
    )


class ContractSubsection(Base):
    __tablename__ = "contract_subsections"

    id: Mapped[int] = mapped_column(primary_key=True)
    section_id: Mapped[int] = mapped_column(
        ForeignKey("contract_sections.id", ondelete="CASCADE"), index=True
    )
    number: Mapped[str] = mapped_column(String(30), default="")
    name: Mapped[str] = mapped_column(String(160))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    sort_order: Mapped[int] = mapped_column(default=1)


class ProjectRate(Base):
    __tablename__ = "project_rates"
    __table_args__ = (UniqueConstraint("project_id", "kind", "key"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    kind: Mapped[str] = mapped_column(String(12))
    key: Mapped[str] = mapped_column(String(160))
    label: Mapped[str] = mapped_column(String(160))
    unit: Mapped[str | None] = mapped_column(String(20), nullable=True)
    rate: Mapped[int] = mapped_column(BigInteger)


class ReportPhoto(Base):
    __tablename__ = "report_photos"

    id: Mapped[int] = mapped_column(primary_key=True)
    report_id: Mapped[int] = mapped_column(
        ForeignKey("reports.id", ondelete="CASCADE"), index=True
    )
    path: Mapped[str] = mapped_column(String(300))
    caption: Mapped[str | None] = mapped_column(String(200), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    content_type: Mapped[str | None] = mapped_column(String(50), nullable=True)
    data: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True, deferred=True)


class BoqSection(Base):
    __tablename__ = "boq_sections"
    __table_args__ = (UniqueConstraint("project_id", "sort_order"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    number: Mapped[str] = mapped_column(String(30), default="")
    name: Mapped[str] = mapped_column(String(160))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    sort_order: Mapped[int] = mapped_column(default=1)

    subsections: Mapped[list["BoqSubsection"]] = relationship(
        cascade="all, delete-orphan",
        order_by="BoqSubsection.sort_order",
    )


class BoqSubsection(Base):
    __tablename__ = "boq_subsections"
    __table_args__ = (UniqueConstraint("section_id", "sort_order"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    section_id: Mapped[int] = mapped_column(
        ForeignKey("boq_sections.id", ondelete="CASCADE"), index=True
    )
    number: Mapped[str] = mapped_column(String(30), default="")
    name: Mapped[str] = mapped_column(String(160))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    sort_order: Mapped[int] = mapped_column(default=1)


class BoqVerifiedProgress(Base):
    __tablename__ = "boq_verified_progress"

    id: Mapped[int] = mapped_column(primary_key=True)
    boq_item_id: Mapped[int] = mapped_column(
        ForeignKey("boq_items.id", ondelete="CASCADE"), index=True
    )

    # Admin-verified BOQ quantity: preserve decimal precision.
    verified_quantity: Mapped[Decimal] = mapped_column(Numeric(), nullable=False)

    verification_date: Mapped[date] = mapped_column(Date, index=True)
    verified_by: Mapped[str] = mapped_column(String(160))
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    number: Mapped[int | None] = mapped_column(nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class WorkerCategory(Base):
    __tablename__ = "worker_categories"
    __table_args__ = (UniqueConstraint("name", name="uq_worker_categories_name"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    daily_wage: Mapped[int] = mapped_column(BigInteger, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    updated_at: Mapped[datetime | None] = mapped_column(
        DateTime,
        onupdate=func.now(),
        nullable=True,
    )


class Invoice(Base):
    __tablename__ = "invoices"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    invoice_no: Mapped[str] = mapped_column(String(80), nullable=False)
    invoice_date: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="Draft")  # Draft | Submitted | Paid
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    lines: Mapped[list["InvoiceLine"]] = relationship(
        cascade="all, delete-orphan",
        order_by="InvoiceLine.id",
    )


class InvoiceLine(Base):
    __tablename__ = "invoice_lines"

    id: Mapped[int] = mapped_column(primary_key=True)
    invoice_id: Mapped[int] = mapped_column(
        ForeignKey("invoices.id", ondelete="CASCADE"), index=True
    )
    # Set when the line bills a BOQ item. The other fields are a copy taken when billed.
    boq_item_id: Mapped[int | None] = mapped_column(
        ForeignKey("boq_items.id", ondelete="SET NULL"), nullable=True
    )
    item_no: Mapped[str | None] = mapped_column(String(50), nullable=True)
    boq_quantity: Mapped[Decimal | None] = mapped_column(Numeric(), nullable=True)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    unit: Mapped[str] = mapped_column(String(20), nullable=False)
    quantity: Mapped[Decimal] = mapped_column(Numeric(38, 10), nullable=False)
    rate: Mapped[Decimal] = mapped_column(Numeric(38, 10), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(78, 20), nullable=False)


class ProjectLaborCategory(Base):
    __tablename__ = "project_labor_categories"
    __table_args__ = (UniqueConstraint("project_id", "name"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"),
        index=True,
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    daily_wage: Mapped[int] = mapped_column(BigInteger, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    updated_at: Mapped[datetime | None] = mapped_column(
        DateTime,
        onupdate=func.now(),
        nullable=True,
    )
