"""Cache headers of the built frontend: hashed assets are immutable, the entry page is always revalidated."""
from __future__ import annotations

import re

import pytest

from atlas.api import main as api_main


@pytest.mark.skipif(not api_main.DIST.exists(), reason="frontend is not built")
def test_hashed_assets_are_immutable_and_index_is_revalidated(client):
    index = client.get("/")
    assert index.status_code == 200
    assert index.headers["cache-control"] == "no-cache"
    asset = re.search(r'/assets/[^"]+\.js', index.text)
    assert asset, "index.html references no js asset"
    r = client.get(asset.group(0))
    assert r.status_code == 200
    assert r.headers["cache-control"] == "public, max-age=31536000, immutable"


def test_api_responses_keep_their_short_cache(client):
    r = client.get("/api/years")
    assert r.headers["cache-control"] == "public, max-age=3600"
