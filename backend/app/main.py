from __future__ import annotations

import os
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.responses import StreamingResponse
from .counsel import briefs, enhance
from .intake import events
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .benchmark import run_benchmark_suite
from .cases import get_all_cases
from .extractor import extract_witness_statement, get_provider_status
from .geometry import evaluate_observation_claim
from .guard import rate_limit
from .models import (
    AnalysisReport,
    AnalyzeRequest,
    BenchmarkSuiteReport,
    Brief,
    ExtractStatementRequest,
    ExtractStatementResponse,
    MAX_IMAGE_CHARS,
    ForensicCase,
    RayHitProof,
)
from .solver import analyze_case

load_dotenv()

app = FastAPI(
    title="ChronoTrace Formal Verification API",
    description=(
        "Neuro-Symbolic 3D Spatial-Temporal Incident Reconstruction & Formal Contradiction Engine "
        "(Z3 SMT Unsat Cores + Parametric Sensitivity + MaxSAT + 3D Optical Raycasting)."
    ),
    version="1.0.0",
)

# Registered before CORS so that 429 responses still carry CORS headers.
app.middleware("http")(rate_limit)

allowed_origins = [
    o.strip()
    for o in os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000,http://localhost:3001",
    ).split(",")
    if o.strip()
]

# Origins come only from ALLOWED_ORIGINS. The API uses no cookies or auth
# headers, so credentials stay off.
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


class LiveRaycastRequest(BaseModel):
    case: ForensicCase
    t_eval_sec: float


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "engine": "ChronoTrace Z3 + 3D Raycaster",
        "providers": get_provider_status(),
    }


@app.get("/api/cases", response_model=list[ForensicCase])
def list_cases():
    return get_all_cases()


@app.get("/api/cases/{case_id}", response_model=ForensicCase)
def get_case(case_id: str):
    for c in get_all_cases():
        if c.id == case_id:
            return c
    raise HTTPException(status_code=404, detail=f"Case '{case_id}' not found")


@app.post("/api/analyze", response_model=AnalysisReport)
def analyze(req: AnalyzeRequest):
    return analyze_case(req.case, t_focus_sec=req.t_focus_sec)


@app.post("/api/raycast-live", response_model=list[RayHitProof])
def raycast_live(req: LiveRaycastRequest):
    """Evaluate all enabled observation sightlines at a scrubbed timestamp t_eval_sec."""
    proofs: list[RayHitProof] = []
    for claim in req.case.claims:
        if claim.enabled and not claim.untested_reason and claim.claim_type == "observation":
            res = evaluate_observation_claim(req.case, claim, t_override=req.t_eval_sec)
            if res is not None:
                proofs.append(res)
    return proofs


@app.post("/api/extract", response_model=ExtractStatementResponse)
def extract(req: ExtractStatementRequest):
    return extract_witness_statement(req)


@app.get("/api/benchmark", response_model=BenchmarkSuiteReport)
def benchmark():
    return run_benchmark_suite()


@app.get("/api/scenes/preset/{key}", response_model=ForensicCase)
def preset_scene(key: str):
    from .scenes import PRESETS, preset

    if key not in PRESETS:
        raise HTTPException(404, "Unknown scene")
    return preset(key)


class SceneRequest(BaseModel):
    query: str = Field("", max_length=200)
    floorplan: bool = False
    image: str | None = Field(None, max_length=MAX_IMAGE_CHARS)


@app.post("/api/scene", response_model=ForensicCase)
def import_scene(req: SceneRequest):
    from .scenes import floorplan, lookup

    try:
        return floorplan(req.image) if req.floorplan else lookup(req.query.strip())
    except Exception as exc:
        raise HTTPException(
            422,
            "Scene import failed. Check the address or image, or use an offline preset.",
        ) from exc


class CounselRequest(BaseModel):
    report: AnalysisReport
    claim_id: str = Field(max_length=80)
    enhance: bool = False


@app.post("/api/cross-examine", response_model=Brief)
def cross_examine(req: CounselRequest):
    brief = next((b for b in briefs(req.report) if b.id == req.claim_id), None)
    if not brief:
        raise HTTPException(404, "No contradicted proof with this ID")
    return enhance(req.report, brief) if req.enhance else brief


@app.post("/api/intake")
async def intake(req: ExtractStatementRequest):
    return StreamingResponse(
        events(req),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )
