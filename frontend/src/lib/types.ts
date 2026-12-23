export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface BoxSize {
  width: number;
  height: number;
  depth: number;
}

export interface Obstacle {
  footprint?: Vec2[];
  id: string;
  name: string;
  kind: "building" | "wall" | "partition" | "hedge" | "pillar";
  center: Vec2;
  base_y: number;
  size: BoxSize;
  color: string;
  opacity: number;
  blocks_movement: boolean;
  blocks_sight: boolean;
  aliases: string[];
}

export interface MotionKeyframe {
  t: number;
  x: number;
  z: number;
  y: number;
  yaw: number;
}

export interface DynamicOccluder {
  id: string;
  name: string;
  kind: "truck" | "van" | "bus" | "sedan";
  size: BoxSize;
  color: string;
  keyframes: MotionKeyframe[];
}

export interface Landmark {
  id: string;
  name: string;
  aliases: string[];
  position: Vec3;
  eye_height: number;
  radius: number;
  description: string;
}

export interface Actor {
  id: string;
  name: string;
  role: "suspect" | "witness" | "vehicle" | "victim" | "security";
  color: string;
  max_speed_mps: number;
  height: number;
  keyframes: MotionKeyframe[];
}

export interface Camera {
  position: Vec3;
  yaw: number;
  pitch: number;
  fov: number;
  range_m: number;
}
export interface Claim {
  camera?: Camera | null;
  check?: "sight" | "plate" | "face" | "sound";
  night?: boolean;
  source_db?: number;
  ambient_db?: number;
  loss_per_wall_db?: number;
  id: string;
  source_id: string;
  source_name: string;
  source_type: "witness" | "suspect" | "sensor" | "gps" | "keycard" | "camera";
  claim_type: "presence" | "observation";
  actor_id: string;
  observer_id?: string | null;
  landmark_id: string;
  observer_landmark_id?: string | null;
  observer_pos_override?: Vec3 | null;
  target_pos_override?: Vec3 | null;
  t_center_sec: number;
  uncertainty_sec: number;
  transport_mode: "walk" | "run" | "vehicle" | "indoor_walk";
  max_speed_override_mps?: number | null;
  verbatim_quote: string;
  quote_verified: boolean;
  quote_source: "statement" | "transcription";
  /** Empty when the claim is tested. Otherwise it is recorded only. */
  untested_reason:
    | ""
    | "negated"
    | "direction"
    | "hearsay"
    | "not_named"
    | "no_time"
    | "outside_case"
    | "quote_missing";
  quote_span?: [number, number] | null;
  ambiguity_notes: string[];
  confidence: number;
  enabled: boolean;
  is_hard_evidence: boolean;
}

export interface WitnessDocument {
  id: string;
  author_name: string;
  role: string;
  source_type: "witness" | "suspect" | "sensor" | "gps" | "keycard" | "camera";
  raw_text: string;
  submitted_label: string;
}

export interface SceneBounds {
  min_x: number;
  max_x: number;
  min_z: number;
  max_z: number;
  grid_step: number;
}

export interface ForensicCase {
  roads: Vec2[][];
  attribution: string;
  id: string;
  title: string;
  subtitle: string;
  category: "outdoor_street" | "indoor_floorplan" | "consistent_control";
  epoch_label: string;
  epoch_start_sec: number;
  initial_time: number;
  moments: Record<string, number>;
  duration_sec: number;
  summary: string;
  bounds: SceneBounds;
  obstacles: Obstacle[];
  dynamic_occluders: DynamicOccluder[];
  landmarks: Landmark[];
  actors: Actor[];
  documents: WitnessDocument[];
  claims: Claim[];
  suggested_live_prompts: string[];
}

export interface BlockedInterval {
  t_start: number;
  t_end: number;
  occluder_id: string;
  occluder_name: string;
  occluder_kind: string;
}

export interface RayHitProof {
  in_frame: boolean;
  plausible: boolean;
  measurement: string;
  nearest_clear: number | null;
  claim_id: string;
  source_name: string;
  observer_landmark_name: string;
  target_actor_name: string;
  target_landmark_name: string;
  t_eval_sec: number;
  origin: Vec3;
  target: Vec3;
  ray_length_m: number;
  status: "CLEAR" | "BLOCKED_STATIC" | "BLOCKED_DYNAMIC";
  hit_point?: Vec3 | null;
  hit_distance_m?: number | null;
  occluder_id?: string | null;
  occluder_name?: string | null;
  occluder_kind?: string | null;
  occluder_height_m?: number | null;
  clearance_margin_m?: number | null;
  window_clear_ratio: number;
  blocked_intervals: BlockedInterval[];
  verbatim_quote: string;
  explanation: string;
}

export interface KinematicProof {
  reach: number[][];
  contradiction_id: string;
  actor_id: string;
  actor_name: string;
  claim_ids: string[];
  unsat_core_labels: string[];
  from_landmark_id: string;
  from_landmark_name: string;
  to_landmark_id: string;
  to_landmark_name: string;
  euclidean_distance_m: number;
  navigable_distance_m: number;
  navigable_path: Vec2[];
  t1_interval: [number, number];
  t2_interval: [number, number];
  max_available_time_sec: number;
  min_required_time_sec: number;
  max_speed_mps: number;
  required_speed_mps: number;
  min_clock_drift_sec: number;
  min_total_drift_sec?: number | null;
  z3_smt_trace: string;
  explanation: string;
}

export interface SourceCredibility {
  source_id: string;
  source_name: string;
  source_type: string;
  total_claims: number;
  contradicted_claims: number;
  in_minimal_correction_set: boolean;
  retained_pct: number;
}

export interface MaxSATResult {
  global_status: "CONSISTENT_SAT" | "CONTRADICTION_UNSAT";
  minimal_correction_set: string[];
  consistent_claim_ids: string[];
  source_credibility: SourceCredibility[];
  summary: string;
}

export interface AmbiguityAlert {
  claim_id: string;
  source_name: string;
  note: string;
  verbatim_quote: string;
}

export interface Brief {
  id: string;
  fact: string;
  questions: [string, string];
  basis: string[];
  provider: string;
}
export interface AnalysisReport {
  briefs: Brief[];
  case_id: string;
  global_status: "CONSISTENT_SAT" | "CONTRADICTION_UNSAT";
  total_claims_evaluated: number;
  kinematic_contradictions: KinematicProof[];
  optical_proofs: RayHitProof[];
  maxsat: MaxSATResult;
  ambiguity_alerts: AmbiguityAlert[];
  solver_runtime_ms: number;
  responsible_ai_disclaimer: string;
}

export interface ProviderStatus {
  primary_provider: string;
  openai_configured: boolean;
  openai_model: string;
  deepseek_configured: boolean;
  deepseek_model: string;
  offline_fallback_ready: boolean;
}

export interface HealthResponse {
  status: string;
  engine: string;
  providers: ProviderStatus;
}

export interface ExtractStatementResponse {
  provider_used: string;
  model_used: string;
  document: WitnessDocument;
  extracted_claims: Claim[];
  ambiguity_notes: string[];
  estimated_cost_usd: number;
  latency_ms: number;
}

export interface BenchmarkCaseResult {
  id: string;
  name: string;
  category: string;
  expected_status: string;
  actual_status: string;
  expected_contradiction_type: string;
  passed: boolean;
  runtime_ms: number;
  detail: string;
}

export interface ExtractionScore {
  model: string;
  statements: number;
  statements_correct: number;
  claims_expected: number;
  claims_found: number;
  claims_correct: number;
  untested_expected: number;
  untested_correct: number;
  wrongly_tested: number;
  quotes_verified: number;
}

export interface BenchmarkSuiteReport {
  extraction_evaluation: {
    recorded_on: string;
    note: string;
    scores: ExtractionScore[];
  } | null;
  control_count: number;
  extraction_passed: number;
  extraction_total: number;
  total_cases: number;
  passed_cases: number;
  accuracy_pct: number;
  control_false_positive_rate_pct: number;
  contradiction_recall_pct: number;
  total_runtime_ms: number;
  results: BenchmarkCaseResult[];
}
