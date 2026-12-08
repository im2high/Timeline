import os
import tempfile
from pathlib import Path

import pytest

# Use an isolated SQLite file for default test runs. Only opt into a disposable test DB.
DATABASE_DIR = tempfile.TemporaryDirectory(prefix="timeline-test-")
os.environ["DATABASE_URL"] = os.environ.get("TIMELINE_TEST_DATABASE_URL") or (
    "sqlite:///" + str(Path(DATABASE_DIR.name) / "test.db")
)
os.environ["TIMELINE_SECURE_COOKIE"] = "0"

from fastapi.testclient import TestClient

from database import Base, engine
from main import app


@pytest.fixture(scope="session", autouse=True)
def cleanup():
    yield
    Base.metadata.drop_all(engine)
    engine.dispose()
    DATABASE_DIR.cleanup()


@pytest.fixture
def client():
    with TestClient(app) as browser:
        yield browser
