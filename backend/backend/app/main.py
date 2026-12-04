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


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Create any missing tables without deleting existing tables or records.
    Base.metadata.create_all(bind=engine)

    # Add missing columns to existing tables.
    ensure_columns()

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
