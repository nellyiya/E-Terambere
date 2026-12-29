
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import inspect, text

from .db import Base, engine
from . import models  # noqa: F401 - registers all SQLAlchemy models
from .admin import router
from .auth import router as auth_router
from .management import router as management_router
from .supervisor_auth import photo_router
from .supervisor_auth import router as supervisor_router
from .password_reset import router as password_reset_router
from .security import jwt_secret


# Refuse to start without a proper JWT_SECRET in .env.
jwt_secret()


# Binary column type differs between databases.
BLOB = {
    "postgresql": "BYTEA",
    "mysql": "LONGBLOB",
}.get(engine.dialect.name, "BLOB")


# Columns introduced in later versions.
# create_all() creates missing tables but does not add columns
# to tables that already exist.
NEW_COLUMNS = {
    "invoice_lines": [
        ("boq_item_id", "INTEGER"),
        ("item_no", "VARCHAR(50)"),
        ("boq_quantity", "NUMERIC"),
    ],
    "report_photos": [
        ("content_type", "VARCHAR(50)"),
        ("data", BLOB),
    ],
    "supervisors": [
        ("password_hash", "VARCHAR(300)"),
        ("must_change_password", "BOOLEAN NOT NULL DEFAULT FALSE"),
        ("status", "VARCHAR(20) NOT NULL DEFAULT 'active'"),
        ("token_version", "INTEGER NOT NULL DEFAULT 0"),
    ],
    "report_workers": [
        (
            "labor_category_id",
            "INTEGER REFERENCES project_labor_categories(id) ON DELETE SET NULL",
        ),
    ],
    "reports": [
        ("number", "INTEGER"),
        ("start_time", "VARCHAR(5)"),
        ("end_time", "VARCHAR(5)"),
        ("challenge", "TEXT"),
        ("return_note", "TEXT"),
        ("reviewed_at", "TIMESTAMP"),
        ("reviewed_by", "VARCHAR(254)"),
    ],
    "cost_entries": [
        ("quantity", "NUMERIC(14,2)"),
        ("unit", "VARCHAR(20)"),
        ("rate", "BIGINT"),
        ("notes", "TEXT"),
        ("number", "INTEGER"),
    ],
    "material_register": [
        ("rate", "NUMERIC NOT NULL DEFAULT 0"),
    ],
    "project_contract_items": [
        (
            "section_id",
            "INTEGER REFERENCES contract_sections(id) ON DELETE SET NULL",
        ),
        (
            "subsection_id",
            "INTEGER REFERENCES contract_subsections(id) ON DELETE SET NULL",
        ),
    ],
    "boq_sections": [
        ("number", "VARCHAR(30) NOT NULL DEFAULT ''"),
    ],
    "boq_subsections": [
        ("number", "VARCHAR(30) NOT NULL DEFAULT ''"),
    ],
    "boq_items": [
        ("quantity", "NUMERIC(14,2)"),
        (
            "section_id",
            "INTEGER REFERENCES boq_sections(id) ON DELETE SET NULL",
        ),
        (
            "subsection_id",
            "INTEGER REFERENCES boq_subsections(id) ON DELETE SET NULL",
        ),
        (
            "bill_id",
            "INTEGER REFERENCES boq_bills(id) ON DELETE SET NULL",
        ),
        ("bill_order", "INTEGER"),
    ],
    "projects": [
        ("project_type", "VARCHAR(80)"),
        ("client", "VARCHAR(160)"),
        ("consultant", "VARCHAR(160)"),
        ("location", "VARCHAR(200)"),
        ("start_date", "DATE"),
        ("end_date", "DATE"),
    ],
    "report_activities": [
        ("quantity", "VARCHAR(100)"),
        ("location", "VARCHAR(200)"),
    ],
    "report_equipment": [
        ("kind", "VARCHAR(10)"),
        ("trips_sand", "INTEGER"),
        ("trips_stones", "INTEGER"),
        ("fuel_opening", "NUMERIC(10,2)"),
        ("rate_snapshot", "BIGINT"),
        ("rate_source", "VARCHAR(24)"),
        ("rate_unit", "VARCHAR(10)"),
        ("equipment_register_id", "INTEGER REFERENCES equipment_register(id) ON DELETE SET NULL"),
    ],
    "report_materials": [
        ("rate_snapshot", "BIGINT"),
        ("rate_source", "VARCHAR(24)"),
        ("material_register_id", "INTEGER REFERENCES material_register(id) ON DELETE SET NULL"),
    ],
    "boq_verified_progress": [
        ("number", "INTEGER"),
    ],
    "subcontractors": [
        ("unit", "VARCHAR(20)"),
        ("rate", "BIGINT"),
    ],
}


def migrate_subcontractor_columns():
    """Rename older subcontractor columns without losing their data."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())

    if "subcontractors" not in tables:
        return

    columns = {
        column["name"]
        for column in inspector.get_columns("subcontractors")
    }

    with engine.begin() as connection:
        if "company_name" in columns and "name" not in columns:
            connection.execute(
                text(
                    "ALTER TABLE subcontractors "
                    "RENAME COLUMN company_name TO name"
                )
            )

        if "scope_of_work" in columns and "scope" not in columns:
            connection.execute(
                text(
                    "ALTER TABLE subcontractors "
                    "RENAME COLUMN scope_of_work TO scope"
                )
            )


def ensure_columns():
    """
    Add missing columns to existing tables.

    This does not drop tables or delete existing records.
    New tables are created separately by Base.metadata.create_all().
    """
    migrate_subcontractor_columns()

    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())

    for table, columns in NEW_COLUMNS.items():

        if table not in existing_tables:
            raise RuntimeError(
                f"Database migration failed: expected table "
                f"'{table}' does not exist."
            )

        existing_columns = {
            column["name"]
            for column in inspector.get_columns(table)
        }

        for column_name, column_definition in columns:

            if column_name in existing_columns:
                continue

            statement = (
                f"ALTER TABLE {table} "
                f"ADD COLUMN {column_name} {column_definition}"
            )

            with engine.begin() as connection:
                connection.execute(text(statement))

            existing_columns.add(column_name)

            print(
                f"Database migration: added "
                f"{table}.{column_name}"
            )


def migrate_project_labor_categories():
    """
    Create project-specific labor categories for existing projects
    and link historical report workers without changing wage snapshots.

    Runs only once. The migration marker is committed together with
    the data changes, so a failure can safely be retried.
    """
    migration_name = "project_specific_labor_categories_v1"

    with engine.begin() as connection:
        connection.execute(text("""
            CREATE TABLE IF NOT EXISTS app_migrations (
                name VARCHAR(100) PRIMARY KEY,
                applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        """))

        already_applied = connection.execute(
            text("""
                SELECT 1
                FROM app_migrations
                WHERE name = :name
            """),
            {"name": migration_name},
        ).scalar_one_or_none()

        if already_applied:
            print("Project labor category migration already completed.")
            return

        # Copy global defaults into every existing project.
        # Preserve any customized rate already stored in ProjectRate.
        connection.execute(text("""
            INSERT INTO project_labor_categories
                (project_id, name, daily_wage, is_active)
            SELECT
                p.id,
                wc.name,
                COALESCE(pr.rate, wc.daily_wage),
                wc.is_active
            FROM projects p
            CROSS JOIN worker_categories wc
            LEFT JOIN project_rates pr
                ON pr.project_id = p.id
                AND pr.kind = 'labour'
                AND pr.key = 'worker-category:' || CAST(wc.id AS VARCHAR)
            ON CONFLICT (project_id, name) DO NOTHING
        """))

        # Link historical rows by project and category name.
        # Do not modify the saved role or daily_wage.
        connection.execute(text("""
            UPDATE report_workers AS rw
            SET labor_category_id = plc.id
            FROM reports AS r,
                 project_labor_categories AS plc
            WHERE rw.report_id = r.id
              AND plc.project_id = r.project_id
              AND LOWER(TRIM(plc.name)) = LOWER(TRIM(rw.role))
              AND rw.labor_category_id IS NULL
        """))

        connection.execute(
            text("""
                INSERT INTO app_migrations (name)
                VALUES (:name)
            """),
            {"name": migration_name},
        )

    print("Project-specific labor category migration completed.")


def migrate_boq_item_no_to_text():
    """Store tender BOQ codes as text, preserving values such as 1.0."""
    if engine.dialect.name != "postgresql":
        return

    inspector = inspect(engine)
    if "boq_items" not in inspector.get_table_names():
        return

    columns = {
        column["name"]: column
        for column in inspector.get_columns("boq_items")
    }
    item_no = columns.get("item_no")

    if item_no is None:
        raise RuntimeError(
            "Database migration failed: boq_items.item_no is missing."
        )

    type_name = type(item_no["type"]).__name__.lower()

    if type_name not in {"varchar", "string", "text"}:
        with engine.begin() as connection:
            connection.execute(text(
                "ALTER TABLE boq_items ALTER COLUMN item_no "
                "TYPE VARCHAR(50) USING item_no::text"
            ))

        print(
            "Database migration: converted "
            "boq_items.item_no to VARCHAR(50)."
        )


def backfill_register_rates():
    """Price report lines that were approved before the registers' prices were
    used for costing. Only unpriced lines linked to a register item with a
    usable price are touched; priced lines are never changed."""
    from sqlalchemy import select
    from sqlalchemy.orm import Session
    from .costing import APPROVED, register_equipment_price

    changed = 0
    with Session(engine) as db:
        for line, register in db.execute(
            select(models.ReportEquipment, models.EquipmentRegister)
            .join(models.EquipmentRegister, models.EquipmentRegister.id == models.ReportEquipment.equipment_register_id)
            .join(models.Report, models.Report.id == models.ReportEquipment.report_id)
            .where(models.Report.status == APPROVED, models.ReportEquipment.rate_snapshot.is_(None))
        ).all():
            priced = register_equipment_price(register)
            if priced:
                line.rate_snapshot, line.rate_unit = priced
                line.rate_source = "legacy_estimate"
                changed += 1

        for line, register in db.execute(
            select(models.ReportMaterial, models.MaterialRegister)
            .join(models.MaterialRegister, models.MaterialRegister.id == models.ReportMaterial.material_register_id)
            .join(models.Report, models.Report.id == models.ReportMaterial.report_id)
            .where(
                models.Report.status == APPROVED,
                models.ReportMaterial.kind == "received",
                models.ReportMaterial.rate_snapshot.is_(None),
            )
        ).all():
            if register.rate is not None:
                line.rate_snapshot = round(float(register.rate))
                line.rate_source = "legacy_estimate"
                changed += 1

        db.commit()

    if changed:
        print(f"Database migration: priced {changed} approved report line(s) from the registers.")


def migrate_item_no_not_unique():
    """Allow the same item number more than once in a project.

    Older databases have a unique constraint on (project_id, item_no) for
    contract items and BOQ items. Drop it if present. BOQ duplicates are
    still blocked inside one section by the application code.
    """
    if engine.dialect.name != "postgresql":
        return

    target = {"project_id", "item_no"}

    for table in ("project_contract_items", "boq_items"):
        inspector = inspect(engine)
        if table not in inspector.get_table_names():
            continue

        dropped = False

        for constraint in inspector.get_unique_constraints(table):
            if set(constraint["column_names"]) == target and constraint.get("name"):
                with engine.begin() as connection:
                    connection.execute(text(
                        f'ALTER TABLE {table} DROP CONSTRAINT "{constraint["name"]}"'
                    ))
                print(f"Database migration: dropped {table}.{constraint['name']}")
                dropped = True

        if dropped:
            inspector = inspect(engine)

        for index in inspector.get_indexes(table):
            if index.get("unique") and set(index["column_names"]) == target:
                with engine.begin() as connection:
                    connection.execute(text(f'DROP INDEX IF EXISTS "{index["name"]}"'))
                print(f"Database migration: dropped unique index {index['name']}")


def migrate_boq_bills():
    """Assign existing BOQ items to bills without changing tender codes."""
    with engine.begin() as connection:
        items = connection.execute(
            text("""
                SELECT id, project_id, item_no
                FROM boq_items
                WHERE bill_id IS NULL
                ORDER BY project_id, item_no, id
            """)
        ).mappings().all()

        bill_ids = {}
        next_orders = {}

        for item in items:
            project_id = item["project_id"]
            item_no = int(item["item_no"])
            bill_number = int(str(abs(item_no))[0])
            key = (project_id, bill_number)

            if key not in bill_ids:
                bill_id = connection.execute(
                    text("""
                        SELECT id FROM boq_bills
                        WHERE project_id = :project_id
                          AND bill_number = :bill_number
                    """),
                    {
                        "project_id": project_id,
                        "bill_number": bill_number,
                    },
                ).scalar_one_or_none()

                if bill_id is None:
                    connection.execute(
                        text("""
                            INSERT INTO boq_bills
                                (project_id, bill_number, sort_order)
                            VALUES
                                (:project_id, :bill_number, :sort_order)
                        """),
                        {
                            "project_id": project_id,
                            "bill_number": bill_number,
                            "sort_order": bill_number,
                        },
                    )

                    bill_id = connection.execute(
                        text("""
                            SELECT id FROM boq_bills
                            WHERE project_id = :project_id
                              AND bill_number = :bill_number
                        """),
                        {
                            "project_id": project_id,
                            "bill_number": bill_number,
                        },
                    ).scalar_one()

                bill_ids[key] = bill_id

                current_order = connection.execute(
                    text("""
                        SELECT COALESCE(MAX(bill_order), 0)
                        FROM boq_items
                        WHERE bill_id = :bill_id
                    """),
                    {"bill_id": bill_id},
                ).scalar_one()

                next_orders[key] = int(current_order) + 1

            connection.execute(
                text("""
                    UPDATE boq_items
                    SET bill_id = :bill_id,
                        bill_order = :bill_order
                    WHERE id = :item_id
                """),
                {
                    "bill_id": bill_ids[key],
                    "bill_order": next_orders[key],
                    "item_id": item["id"],
                },
            )

            next_orders[key] += 1

        # Projects using short tender codes (1, 2, 3...) belong to Bill 1.
        short_code_projects = connection.execute(
            text("""
                SELECT project_id
                FROM boq_items
                GROUP BY project_id
                HAVING MAX(ABS(item_no)) < 100
            """)
        ).scalars().all()

        for project_id in short_code_projects:
            bill_id = connection.execute(
                text("""
                    SELECT id FROM boq_bills
                    WHERE project_id = :project_id AND bill_number = 1
                """),
                {"project_id": project_id},
            ).scalar_one_or_none()

            if bill_id is None:
                connection.execute(
                    text("""
                        INSERT INTO boq_bills (project_id, bill_number, sort_order)
                        VALUES (:project_id, 1, 1)
                    """),
                    {"project_id": project_id},
                )

                bill_id = connection.execute(
                    text("""
                        SELECT id FROM boq_bills
                        WHERE project_id = :project_id AND bill_number = 1
                    """),
                    {"project_id": project_id},
                ).scalar_one()

            short_items = connection.execute(
                text("""
                    SELECT id FROM boq_items
                    WHERE project_id = :project_id
                    ORDER BY item_no, id
                """),
                {"project_id": project_id},
            ).scalars().all()

            for position, item_id in enumerate(short_items, start=1):
                connection.execute(
                    text("""
                        UPDATE boq_items
                        SET bill_id = :bill_id, bill_order = :position
                        WHERE id = :item_id
                    """),
                    {
                        "bill_id": bill_id,
                        "position": position,
                        "item_id": item_id,
                    },
                )

            connection.execute(
                text("""
                    DELETE FROM boq_bills
                    WHERE project_id = :project_id
                      AND bill_number <> 1
                      AND NOT EXISTS (
                          SELECT 1 FROM boq_items
                          WHERE boq_items.bill_id = boq_bills.id
                      )
                """),
                {"project_id": project_id},
            )

    print("BOQ bill migration completed.")


def migrate_invoice_description():
    """BOQ descriptions can be longer than the old 300 character limit."""
    if engine.dialect.name != "postgresql":
        return
    columns = {c["name"]: c for c in inspect(engine).get_columns("invoice_lines")}
    if getattr(columns["description"]["type"], "length", None):
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE invoice_lines ALTER COLUMN description TYPE TEXT"))


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Create any missing tables without deleting existing tables or records.
    Base.metadata.create_all(bind=engine)

    # Add missing columns to existing tables.
    ensure_columns()
    migrate_invoice_description()
    migrate_project_labor_categories()
    migrate_boq_item_no_to_text()
    migrate_item_no_not_unique()
    backfill_register_rates()

    # migrate_boq_bills() remains disabled:
    # tender BOQ items are not grouped into Bills.
    print("Database startup and migration checks completed.")

    yield


app = FastAPI(
    title="E-Terambere Admin API",
    lifespan=lifespan,
)


# Allow the React admin dashboard and Flutter mobile app.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
        "https://e-terambere.netlify.app",
        "https://e-terambereapp.netlify.app",
        "https://e-terambere-1.onrender.com",
    ],
    allow_origin_regex=r"http://192\.168\..*",
    allow_methods=[
        "GET",
        "POST",
        "PUT",
        "PATCH",
        "DELETE",
        "OPTIONS",
    ],
    allow_headers=[
        "Authorization",
        "Content-Type",
    ],
)


# Register API routers.
app.include_router(supervisor_router)
app.include_router(router)
app.include_router(management_router)
app.include_router(auth_router)
app.include_router(password_reset_router)
app.include_router(photo_router)


# Ensure the report photo directory exists before mounting it.
os.makedirs("uploads/reports", exist_ok=True)

# Serve uploaded report photos.
app.mount(
    "/uploads",
    StaticFiles(directory="uploads"),
    name="uploads",
)


@app.get("/health")
def health():
    return {"ok": True}
