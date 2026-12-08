import os

from fastapi import Request
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.engine import URL
from sqlalchemy.orm import declarative_base, sessionmaker


DATABASE_URL = os.getenv("DATABASE_URL")
if not DATABASE_URL and os.getenv("TIMELINE_DB_HOST"):
    DATABASE_URL = URL.create(
        "postgresql+psycopg2", username="user", password=os.environ["TIMELINE_DB_PASSWORD"],
        host=os.environ["TIMELINE_DB_HOST"], database="lore",
    )
DATABASE_URL = DATABASE_URL or "sqlite:///./lore.db"
IS_SQLITE = isinstance(DATABASE_URL, str) and DATABASE_URL.startswith("sqlite")
engine = create_engine(DATABASE_URL, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine)
Base = declarative_base()


if IS_SQLITE:
    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _record):
        with connection:
            connection.execute("PRAGMA foreign_keys=ON")
            connection.execute("PRAGMA busy_timeout=5000")


# Older databases need these columns in existing tables. New tables can be
# created directly from their models.
NOTEBOOK_COLUMNS = {
    "universes": {"default_view": "VARCHAR(20) NOT NULL DEFAULT 'timeline'"},
    "events": {
        "end_date": "DATE",
        "date_label": "VARCHAR(100)",
        "after_event_id": "INTEGER REFERENCES events(id) ON DELETE SET NULL",
        "place": "VARCHAR(100)",
        "author_notes": "TEXT",
    },
    "relations": {"starts_on": "DATE", "ends_on": "DATE"},
}

def initialize():
    from models import INDEXES

    with engine.begin() as connection:
        if IS_SQLITE:
            connection.execute(text("BEGIN IMMEDIATE"))
        else:
            connection.execute(text("SELECT pg_advisory_xact_lock(41766102)"))
        Base.metadata.create_all(connection)
        inspector = inspect(connection)
        for table, additions in NOTEBOOK_COLUMNS.items():
            columns = {column["name"] for column in inspector.get_columns(table)}
            for name, definition in additions.items():
                if name not in columns:
                    connection.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {definition}"))
        for index in INDEXES:
            index.create(connection, checkfirst=True)


def get_db(request: Request):
    with SessionLocal() as db:
        if IS_SQLITE:
            transaction = "BEGIN IMMEDIATE" if request.method in {"POST", "PUT", "DELETE"} else "BEGIN"
            db.execute(text(transaction))
        yield db
