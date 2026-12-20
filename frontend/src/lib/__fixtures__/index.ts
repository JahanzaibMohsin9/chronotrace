// Scenes and backend results written by backend/scripts/export_frontend_fixtures.py.
import type { AnalysisReport, ForensicCase, Vec3 } from "../types";
import scenesJson from "./scenes.json";
import reportJson from "./flagship-report.json";

export interface BackendRay {
  t: number;
  origin: Vec3;
  target: Vec3;
  status: "CLEAR" | "BLOCKED_STATIC" | "BLOCKED_DYNAMIC";
  hit_distance_m: number | null;
  occluder_name: string | null;
}

export interface SceneFixture {
  case: ForensicCase;
  global_status: string;
  rays: BackendRay[];
  proofs: {
    claim_id: string;
    t_eval_sec: number;
    origin: Vec3;
    target: Vec3;
    status: BackendRay["status"];
    hit_distance_m: number | null;
    occluder_name: string | null;
    measurement: string;
  }[];
}

export const scenes = scenesJson as unknown as SceneFixture[];
export const flagship = scenes[0].case;
export const flagshipReport = reportJson as unknown as AnalysisReport;
