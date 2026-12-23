from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field


class Vec3(BaseModel):
    x: float
    y: float
    z: float


class Vec2(BaseModel):
    x: float
    z: float


class BoxSize(BaseModel):
    width: float  # along X axis (meters)
    height: float  # along Y axis (meters)
    depth: float  # along Z axis (meters)


class Obstacle(BaseModel):
    footprint: list[Vec2] = Field(default_factory=list)
    id: str
    name: str
    kind: Literal["building", "wall", "partition", "hedge", "pillar"] = "building"
    center: Vec2
    base_y: float = 0.0
    size: BoxSize
    color: str = "#334155"
    opacity: float = 1.0
    blocks_movement: bool = True
    blocks_sight: bool = True
    aliases: list[str] = Field(default_factory=list)


class MotionKeyframe(BaseModel):
    t: float  # seconds from case epoch
    x: float
    z: float
    y: float = 0.0
    yaw: float = 0.0  # radians around Y axis


class DynamicOccluder(BaseModel):
    id: str
    name: str
    kind: Literal["truck", "van", "bus", "sedan"] = "truck"
    size: BoxSize
    color: str = "#cbd5e1"
    keyframes: list[MotionKeyframe]


class Landmark(BaseModel):
    id: str
    name: str
    aliases: list[str] = Field(default_factory=list)
    position: Vec3  # floor/ground position; eye_y = position.y + eye_height
    eye_height: float = 1.65
    radius: float = 2.0
    description: str = ""


class Actor(BaseModel):
    id: str
    name: str
    role: Literal["suspect", "witness", "vehicle", "victim", "security"] = "witness"
    color: str = "#38bdf8"
    max_speed_mps: float = 2.2
    height: float = 1.75
    keyframes: list[MotionKeyframe] = Field(default_factory=list)


class Camera(BaseModel):
    position: Vec3
    yaw: float = 0  # degrees clockwise from north (-Z)
    pitch: float = 0
    fov: float = Field(default=70, gt=0, lt=180)
    range_m: float = Field(default=60, gt=0)


class Claim(BaseModel):
    camera: Camera | None = None
    check: Literal["sight", "plate", "face", "sound"] = "sight"
    night: bool = False
    source_db: float = 90
    ambient_db: float = 40
    loss_per_wall_db: float = Field(default=12, ge=0)
    id: str
    source_id: str
    source_name: str
    source_type: Literal["witness", "suspect", "sensor", "gps", "keycard", "camera"] = (
        "witness"
    )
    claim_type: Literal["presence", "observation"] = "presence"
    actor_id: str
    observer_id: Optional[str] = None
    landmark_id: str
    observer_landmark_id: Optional[str] = None
    observer_pos_override: Optional[Vec3] = None
    target_pos_override: Optional[Vec3] = None
    t_center_sec: float
    uncertainty_sec: float = Field(default=30, ge=0)
    transport_mode: Literal["walk", "run", "vehicle", "indoor_walk"] = "walk"
    max_speed_override_mps: Optional[float] = None
    verbatim_quote: str = ""
    quote_verified: bool = False
    # Where the quote was found: the submitted text, or the AI's reading of a photo.
    quote_source: Literal["statement", "transcription"] = "statement"
    # Set when the words cannot support a physical test. The claim stays on the
    # record, but the ray tests and the solver skip it until a person changes it.
    untested_reason: Literal[
        "",
        "negated",
        "direction",
        "hearsay",
        "not_named",
        "no_time",
        "outside_case",
        "quote_missing",
    ] = ""
    quote_span: Optional[tuple[int, int]] = None
    ambiguity_notes: list[str] = Field(default_factory=list)
    confidence: float = 0.9
    enabled: bool = True
    is_hard_evidence: bool = (
        False  # GPS/keycard logs carry higher reliability weight in MaxSAT
    )


class WitnessDocument(BaseModel):
    id: str
    author_name: str
    role: str
    source_type: Literal["witness", "suspect", "sensor", "gps", "keycard", "camera"] = (
        "witness"
    )
    raw_text: str
    submitted_label: str = ""


class SceneBounds(BaseModel):
    min_x: float
    max_x: float
    min_z: float
    max_z: float
    grid_step: float = 2.0


class ForensicCase(BaseModel):
    roads: list[list[Vec2]] = Field(default_factory=list)
    attribution: str = ""
    id: str
    title: str
    subtitle: str
    category: Literal["outdoor_street", "indoor_floorplan", "consistent_control"]
    epoch_label: str  # e.g. "20:10:00"
    epoch_start_sec: float = 0.0
    initial_time: float = 0
    moments: dict[str, float] = Field(default_factory=dict)
    duration_sec: float = 360.0
    summary: str
    bounds: SceneBounds
    obstacles: list[Obstacle]
    dynamic_occluders: list[DynamicOccluder] = Field(default_factory=list)
    landmarks: list[Landmark]
    actors: list[Actor]
    documents: list[WitnessDocument]
    claims: list[Claim]
    suggested_live_prompts: list[str] = Field(default_factory=list)


class BlockedInterval(BaseModel):
    t_start: float
    t_end: float
    occluder_id: str
    occluder_name: str
    occluder_kind: str


class RayHitProof(BaseModel):
    in_frame: bool = True
    plausible: bool = True
    measurement: str = ""
    nearest_clear: float | None = None
    claim_id: str
    source_name: str
    observer_landmark_name: str
    target_actor_name: str
    target_landmark_name: str
    t_eval_sec: float
    origin: Vec3
    target: Vec3
    ray_length_m: float
    status: Literal["CLEAR", "BLOCKED_STATIC", "BLOCKED_DYNAMIC"]
    hit_point: Optional[Vec3] = None
    hit_distance_m: Optional[float] = None
    occluder_id: Optional[str] = None
    occluder_name: Optional[str] = None
    occluder_kind: Optional[str] = None
    occluder_height_m: Optional[float] = None
    clearance_margin_m: Optional[float] = None
    window_clear_ratio: float = 1.0
    blocked_intervals: list[BlockedInterval] = Field(default_factory=list)
    verbatim_quote: str = ""
    explanation: str


class KinematicProof(BaseModel):
    min_total_drift_sec: float | None = None
    reach: list[tuple[float, float, float, float]] = Field(default_factory=list)
    contradiction_id: str
    actor_id: str
    actor_name: str
    claim_ids: list[str]
    unsat_core_labels: list[str]
    from_landmark_id: str
    from_landmark_name: str
    to_landmark_id: str
    to_landmark_name: str
    euclidean_distance_m: float
    navigable_distance_m: float
    navigable_path: list[Vec2]
    t1_interval: tuple[float, float]
    t2_interval: tuple[float, float]
    max_available_time_sec: float
    min_required_time_sec: float
    max_speed_mps: float
    required_speed_mps: float
    min_clock_drift_sec: float
    z3_smt_trace: str
    explanation: str


class SourceCredibility(BaseModel):
    source_id: str
    source_name: str
    source_type: str
    total_claims: int
    contradicted_claims: int
    in_minimal_correction_set: bool
    retained_pct: float  # share of this source's claims kept, 0 to 100


class MaxSATResult(BaseModel):
    global_status: Literal["CONSISTENT_SAT", "CONTRADICTION_UNSAT"]
    minimal_correction_set: list[
        str
    ]  # smallest set of claim IDs whose removal makes case SAT
    consistent_claim_ids: list[str]
    source_credibility: list[SourceCredibility]
    summary: str


class AmbiguityAlert(BaseModel):
    claim_id: str
    source_name: str
    note: str
    verbatim_quote: str


class Brief(BaseModel):
    id: str
    fact: str
    questions: tuple[str, str]
    # The measured fact behind each AI-written question.
    basis: list[str] = Field(default_factory=list)
    provider: str = "deterministic"


class AnalysisReport(BaseModel):
    briefs: list[Brief] = Field(default_factory=list)
    case_id: str
    global_status: Literal["CONSISTENT_SAT", "CONTRADICTION_UNSAT"]
    total_claims_evaluated: int
    kinematic_contradictions: list[KinematicProof]
    optical_proofs: list[RayHitProof]
    maxsat: MaxSATResult
    ambiguity_alerts: list[AmbiguityAlert]
    solver_runtime_ms: float
    responsible_ai_disclaimer: str = (
        "ChronoTrace is an investigative spatial-temporal auditing assistant. "
        "Formal proofs depend on modeled scene geometry and uncertainty bounds, "
        "and highlight physical inconsistencies for human review—not legal determinations of guilt."
    )


class AnalyzeRequest(BaseModel):
    case: ForensicCase
    t_focus_sec: Optional[float] = None


# Input caps for requests that reach paid AI providers. A 6 MiB image is about
# 8.4 million characters as a base64 data URL.
MAX_STATEMENT_CHARS = 4000
MAX_IMAGE_CHARS = 9_000_000


class ExtractStatementRequest(BaseModel):
    case: ForensicCase
    author_name: str = Field("New Witness", max_length=80)
    source_type: Literal["witness", "suspect", "sensor", "gps", "keycard", "camera"] = (
        "witness"
    )
    statement_text: str = Field("", max_length=MAX_STATEMENT_CHARS)
    # Optional photo of a handwritten note or floorplan for vision extraction.
    image_base64: Optional[str] = Field(None, max_length=MAX_IMAGE_CHARS)
    preferred_provider: Literal["auto", "openai", "deepseek", "offline"] = "auto"
    # Intake only: stop after extraction so a person can check the claims first.
    review: bool = False


class ExtractStatementResponse(BaseModel):
    provider_used: str
    model_used: str
    document: WitnessDocument
    extracted_claims: list[Claim]
    ambiguity_notes: list[str]
    estimated_cost_usd: float
    latency_ms: float


class BenchmarkCaseResult(BaseModel):
    id: str
    name: str
    category: str
    expected_status: str
    actual_status: str
    expected_contradiction_type: str
    passed: bool
    runtime_ms: float
    detail: str


class ExtractionScore(BaseModel):
    model: str
    statements: int
    statements_correct: int
    claims_expected: int
    claims_found: int
    claims_correct: int
    untested_expected: int
    untested_correct: int
    wrongly_tested: int
    quotes_verified: int


class ExtractionEvaluation(BaseModel):
    recorded_on: str
    note: str
    scores: list[ExtractionScore]


class BenchmarkSuiteReport(BaseModel):
    extraction_evaluation: Optional[ExtractionEvaluation] = None
    control_count: int
    extraction_passed: int
    extraction_total: int
    total_cases: int
    passed_cases: int
    accuracy_pct: float
    control_false_positive_rate_pct: float
    contradiction_recall_pct: float
    total_runtime_ms: float
    results: list[BenchmarkCaseResult]
