"""Thread-safe in-memory job registry for separation jobs."""

from __future__ import annotations

import threading
import uuid
from dataclasses import dataclass, replace
from enum import Enum


class JobState(Enum):
    """Lifecycle of a separation job."""

    QUEUED = "queued"
    RUNNING = "running"
    DONE = "done"
    FAILED = "failed"


@dataclass(frozen=True)
class Job:
    """Immutable snapshot of a job; updates replace the snapshot under the lock."""

    id: str
    model: str
    state: JobState = JobState.QUEUED
    progress: float = 0.0
    error: str | None = None


class JobRegistry:
    """Stores jobs by id. Every read and write holds ``_lock`` (shared mutable state)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._jobs: dict[str, Job] = {}

    def __len__(self) -> int:
        with self._lock:
            return len(self._jobs)

    def create(self, model: str) -> Job:
        job = Job(id=uuid.uuid4().hex, model=model)
        with self._lock:
            self._jobs[job.id] = job
        return job

    def get(self, job_id: str) -> Job:
        with self._lock:
            return self._jobs[job_id]

    def update(
        self,
        job_id: str,
        *,
        state: JobState | None = None,
        progress: float | None = None,
        error: str | None = None,
    ) -> Job:
        if progress is not None and not 0.0 <= progress <= 1.0:
            raise ValueError(f"progress must be within 0..1, received {progress}")
        with self._lock:
            job = self._jobs[job_id]
            job = replace(
                job,
                state=state or job.state,
                progress=job.progress if progress is None else progress,
                error=error if error is not None else job.error,
            )
            self._jobs[job_id] = job
            return job
