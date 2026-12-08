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
    "report_photos": [
        ("content_type", "VARCHAR(50)"),
        ("data", BLOB),
    ],
    "supervisors": [
        ("password_hash", "VARCHAR(300)"),
        ("must_change_password", "BOOLEAN NOT NULL DEFAULT FALSE"),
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
    ],
      "report_materials": [
        ("rate_snapshot", "BIGINT"),
        ("rate_source", "VARCHAR(24)"),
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



def migrate_boq_item_no_to_text():
    """Store tender BOQ codes as text, preserving values such as 1.0."""
    if engine.dialect.name != "postgresql":
        return

    inspector = inspect(engine)
    if "boq_items" not in inspector.get_table_names():
        return

    columns = {column["name"]: column for column in inspector.get_columns("boq_items")}
    item_no = columns.get("item_no")
    if item_no is None:
        raise RuntimeError("Database migration failed: boq_items.item_no is missing.")

    type_name = type(item_no["type"]).__name__.lower()
    if type_name not in {"varchar", "string", "text"}:
        with engine.begin() as connection:
            connection.execute(text(
                "ALTER TABLE boq_items ALTER COLUMN item_no "
                "TYPE VARCHAR(50) USING item_no::text"
            ))
        print("Database migration: converted boq_items.item_no to VARCHAR(50).")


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
@asynccontextmanager
async def lifespan(_: FastAPI):
    # Create any missing tables without deleting existing tables or records.
    Base.metadata.create_all(bind=engine)

    # Add missing columns to existing tables.
    ensure_columns()
    migrate_boq_item_no_to_text()
    # migrate_boq_bills() remains disabled: tender BOQ items are not grouped into Bills.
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

