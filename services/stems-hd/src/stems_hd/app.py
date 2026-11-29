"""FastAPI app. Phase 0: contract + validation only; RoFormer inference lands in Phase 3."""

from __future__ import annotations

from typing import Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict

from stems_hd import __version__
from stems_hd.jobs import JobRegistry


class SplitRequest(BaseModel):
    """Validated split request. Unknown fields (e.g. API keys) are rejected outright."""

    model_config = ConfigDict(extra="forbid")

    model: Literal["bs_roformer", "mel_roformer", "htdemucs"]


def create_app(registry: JobRegistry | None = None) -> FastAPI:
    """Build the app with its own registry (composition; no module-level state)."""
    app = FastAPI(title="PHOSPHOR stems-hd", version=__version__)
    jobs = registry or JobRegistry()
    app.state.jobs = jobs

    @app.get("/health")
    def health() -> dict[str, object]:
        return {"ok": True, "version": __version__, "models": []}

    @app.post("/v1/split", status_code=202)
    def split(req: SplitRequest) -> dict[str, str]:
        raise HTTPException(
            status_code=501,
            detail=f"{req.model} separation is planned for Phase 3; no models are loaded.",
        )

    return app
