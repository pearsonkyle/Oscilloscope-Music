"""Tests for the stems-hd stub: version sync, job registry thread safety, API contract."""

from __future__ import annotations

import re
import threading
import tomllib
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import stems_hd
from stems_hd.app import create_app
from stems_hd.jobs import JobRegistry, JobState

ROOT = Path(__file__).resolve().parents[1]


def test_version_matches_pyproject() -> None:
    with (ROOT / "pyproject.toml").open("rb") as f:
        assert tomllib.load(f)["project"]["version"] == stems_hd.__version__
    assert re.fullmatch(r"\d+\.\d+\.\d+", stems_hd.__version__)


def test_registry_create_get_update() -> None:
    reg = JobRegistry()
    job = reg.create(model="bs_roformer")
    assert reg.get(job.id).state is JobState.QUEUED
    reg.update(job.id, state=JobState.RUNNING, progress=0.5)
    assert reg.get(job.id).progress == 0.5
    with pytest.raises(KeyError):
        reg.get("missing")


def test_registry_rejects_bad_progress() -> None:
    reg = JobRegistry()
    job = reg.create(model="bs_roformer")
    with pytest.raises(ValueError):
        reg.update(job.id, progress=1.5)


def test_registry_is_thread_safe() -> None:
    reg = JobRegistry()
    ids: list[str] = []
    lock = threading.Lock()

    def worker() -> None:
        for _ in range(200):
            job = reg.create(model="bs_roformer")
            with lock:
                ids.append(job.id)

    threads = [threading.Thread(target=worker) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(set(ids)) == 1600
    assert len(reg) == 1600


@pytest.fixture
def client() -> TestClient:
    with TestClient(create_app()) as c:
        yield c


def test_health_reports_version(client: TestClient) -> None:
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json() == {"ok": True, "version": stems_hd.__version__, "models": []}


def test_split_validates_model_name(client: TestClient) -> None:
    r = client.post("/v1/split", json={"model": "../../etc/passwd"})
    assert r.status_code == 422


def test_split_is_not_implemented_yet(client: TestClient) -> None:
    r = client.post("/v1/split", json={"model": "bs_roformer"})
    assert r.status_code == 501
    assert "Phase 3" in r.json()["detail"]


def test_never_accepts_api_keys(client: TestClient) -> None:
    r = client.post("/v1/split", json={"model": "bs_roformer", "api_key": "sk-123"})
    assert r.status_code == 422
