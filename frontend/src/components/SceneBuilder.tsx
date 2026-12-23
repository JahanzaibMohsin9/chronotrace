import { useState } from "react";
import { ApiError, MAX_UPLOAD_BYTES, importScene } from "@/lib/api";
import type { Claim, ForensicCase, Vec3 } from "@/lib/types";

export type Placement = "Witness" | "Camera" | "Vehicle" | "Wall" | "Target";
export function place(
  c: ForensicCase,
  kind: Placement,
  p: Vec3,
  t: number,
): ForensicCase {
  const id = crypto.randomUUID().slice(0, 8),
    position = { ...p, y: 0 },
    name = kind + " " + (c.actors.length + 1);
  if (kind === "Wall")
    return {
      ...c,
      obstacles: [
        ...c.obstacles,
        {
          id,
          name: "New wall " + c.obstacles.length,
          kind: "wall",
          center: position,
          base_y: 0,
          size: { width: 6, height: 3, depth: 0.4 },
          blocks_movement: true,
          blocks_sight: true,
          aliases: [],
          color: "#8397ad",
          opacity: 1,
        },
      ],
    };
  const actor = {
    id,
    name,
    role: kind === "Target" ? ("suspect" as const) : ("witness" as const),
    color: "#59ddff",
    max_speed_mps: 2.2,
    height: 1.75,
    keyframes: [{ ...position, t, yaw: 0 }],
  };
  if (kind === "Vehicle")
    return {
      ...c,
      dynamic_occluders: [
        ...c.dynamic_occluders,
        {
          id,
          name: "Van " + id,
          kind: "van",
          size: { width: 5.6, height: 2.8, depth: 2.3 },
          keyframes: actor.keyframes,
          color: "#dddde5",
        },
      ],
    };
  const landmark = {
    id,
    name,
    position,
    eye_height: 1.65,
    aliases: [],
    description: "Placed point",
    radius: 1,
  };
  const updated = {
    ...c,
    landmarks: [landmark, ...c.landmarks],
    actors: [actor, ...c.actors],
  };
  if (kind === "Target") return updated;
  const target = c.actors.find((a) => a.name.startsWith("Target "));
  const q = c.claims.find((q) => q.claim_type === "observation");
  let subject =
    target ??
    c.actors.find((a) => a.id === q?.actor_id) ??
    c.actors.find((a) => a.role !== "witness");
  let site =
    c.landmarks.find((l) => l.id === (target?.id ?? q?.landmark_id)) ??
    c.landmarks[0];
  const point = site?.position ?? { x: 0, y: 0, z: 0 };
  if (!site) {
    site = {
      ...landmark,
      id: "site-" + id,
      name: "Scene center",
      position: point,
    };
    updated.landmarks.push(site);
  }
  if (!subject) {
    subject = {
      ...actor,
      id: "subject-" + id,
      role: "suspect",
      name: "Subject",
      keyframes: [{ ...point, t: 0, yaw: 0 }],
    };
    updated.actors.push(subject);
  }
  const camera =
    kind === "Camera"
      ? {
          position: { ...p, y: 3 },
          yaw: (Math.atan2(point.x - p.x, p.z - point.z) * 180) / Math.PI,
          pitch: -4,
          fov: 60,
          range_m: 75,
        }
      : undefined;
  const claim: Claim = {
    claim_type: "observation",
    quote_source: "statement",
    untested_reason: "",
    transport_mode: "walk",
    confidence: 1,
    is_hard_evidence: !!camera,
    id,
    actor_id: subject.id,
    landmark_id: site.id,
    source_id: id,
    source_name: name,
    source_type: camera ? "camera" : "witness",
    check: "sight",
    source_db: 90,
    ambient_db: 40,
    loss_per_wall_db: 12,
    camera,
    observer_id: id,
    observer_landmark_id: id,
    observer_pos_override: null,
    target_pos_override: null,
    verbatim_quote: "",
    quote_span: null,
    quote_verified: false,
    ambiguity_notes: [],
    enabled: true,
    t_center_sec: Math.round(t),
    uncertainty_sec: 0,
  };
  return {
    ...updated,
    claims: [claim, ...c.claims],
    documents: [
      {
        id,
        source_type: claim.source_type,
        author_name: name,
        role: kind,
        raw_text: "Placed observation",
        submitted_label: "Scene edit",
      },
      ...c.documents,
    ],
  };
}
export default function SceneBuilder({
  load,
  begin,
  close,
  undo,
}: {
  load: (c: ForensicCase) => void;
  begin: (kind: Placement) => void;
  close: () => void;
  undo?: () => void;
}) {
  const [query, setQuery] = useState(""),
    [status, message] = useState("");
  async function open(key: string, floor = false, file?: File) {
    if (file && file.size > MAX_UPLOAD_BYTES)
      return message("The plan image is larger than 6 MB. Use a smaller file.");
    message("Reading geometry…");
    try {
      const image = file
        ? await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = reject;
            reader.readAsDataURL(file);
          })
        : undefined;
      load(await importScene(key, floor, image));
    } catch (e) {
      message(
        e instanceof ApiError && e.status === 429
          ? e.message
          : "Import unavailable. Use an offline preset or check the address and Vision configuration.",
      );
    }
  }
  return (
    <aside className="left glass builder">
      <button className="studio-btn float-right" onClick={close}>
        Close
      </button>
      <h3>Scene builder</h3>
      <p>
        Place a target first to direct new observations to it. Otherwise the
        first observation or landmark sets the target. Empty scenes use the
        scene center.
      </p>
      {(["Target", "Witness", "Camera", "Vehicle", "Wall"] as const).map(
        (k) => (
          <button className="studio-btn" key={k} onClick={() => begin(k)}>
            + {k}
          </button>
        ),
      )}
      {undo && (
        <button className="studio-btn" onClick={undo}>
          Undo placement
        </button>
      )}
      <h3>Offline scenes</h3>
      {Object.entries({
        times: "Times Square",
        shibuya: "Shibuya Crossing",
        trafalgar: "Trafalgar Square",
        marina: "Marina Bay",
      }).map(([k, v]) => (
        <button key={k} className="studio-btn" onClick={() => open(k)}>
          {v}
        </button>
      ))}
      <button className="studio-btn" onClick={() => open("", true)}>
        Sample floorplan
      </button>
      <h3>Online import</h3>
      <p>
        Send an address or coordinates to OpenStreetMap, or a plan image to
        OpenAI Vision. Review the scale and openings.
      </p>
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Address or lat, lon"
      />
      <button
        className="studio-btn"
        disabled={!query}
        onClick={() => open(query)}
      >
        Load map
      </button>
      <label>
        Floorplan image
        <input
          type="file"
          accept="image/*"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) open("", true, f);
          }}
        />
      </label>
      <p role="status">{status}</p>
    </aside>
  );
}
