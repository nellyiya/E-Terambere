from app.db import engine
from sqlalchemy import text

queries = {
    "PROJECTS": """
        SELECT id, code, name FROM projects ORDER BY id
    """,
    "BOQ BILLS": """
        SELECT project_id, id, bill_number, name, sort_order
        FROM boq_bills ORDER BY project_id, sort_order, id
    """,
    "SECTIONS": """
        SELECT id, project_id, name, sort_order
        FROM boq_sections ORDER BY project_id, sort_order, id
    """,
    "SUBSECTIONS": """
        SELECT s.project_id, sub.section_id, sub.id, sub.name, sub.sort_order
        FROM boq_subsections sub
        JOIN boq_sections s ON s.id = sub.section_id
        ORDER BY s.project_id, s.sort_order, sub.sort_order
    """,
    "BOQ ITEMS": """
        SELECT project_id, bill_id, item_no, description, unit,
               section_id, subsection_id
        FROM boq_items ORDER BY project_id, item_no
    """
}

with engine.connect() as conn:
    for title, query in queries.items():
        print(f"\n===== {title} =====")
        try:
            rows = conn.execute(text(query)).mappings().all()
            for row in rows:
                print(dict(row))
        except Exception as exc:
            print(f"Query error: {exc}")
