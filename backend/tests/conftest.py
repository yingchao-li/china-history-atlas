import os
import sys
import tempfile
from pathlib import Path

os.environ.setdefault("ATLAS_EXPORT_DIR", tempfile.mkdtemp(prefix="atlas-test-exports-"))

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


@pytest.fixture(scope="session")
def store():
    from atlas.services.store import get_store
    return get_store()


@pytest.fixture(scope="session")
def client():
    from fastapi.testclient import TestClient
    from atlas.api.main import app
    return TestClient(app)
