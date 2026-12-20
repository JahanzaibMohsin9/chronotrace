# ChronoTrace

Test witness statements against the physics of the scene. ChronoTrace rebuilds an incident in 3D, traces every sightline through buildings and passing traffic, checks every travel time, and uses the Z3 solver to prove which statements cannot all be true.

[![Live demo](https://img.shields.io/badge/Live_demo-chronotrace.duckdns.org-007c66)](https://chronotrace.duckdns.org)
[![Demo video](https://img.shields.io/badge/Demo_video-YouTube-c4302b)](https://youtu.be/T7tgdG8Zj0c)
![SLAY HACKS 2026](https://img.shields.io/badge/SLAY_HACKS-2026-7356ed)
[![License: MIT](https://img.shields.io/badge/License-MIT-195fa1)](LICENSE)
![Automated benchmarks](https://img.shields.io/badge/Automated_benchmarks-54%2F54-007c66)
![Control false positives](https://img.shields.io/badge/Control_false_positives-0%25-007c66)
![Tests](https://img.shields.io/badge/Tests-108_passing-007c66)
![Z3 SMT/MaxSAT](https://img.shields.io/badge/Z3-SMT%2FMaxSAT-195fa1)

![Harbor Street reconstruction with sightlines, CCTV feed and the case timeline](docs/screenshots/overview.jpg)

**[Watch the 2-minute demo video](https://youtu.be/T7tgdG8Zj0c)**

## Why it matters

Eyewitness misidentification played a role in about 69% of the US wrongful convictions later overturned by DNA evidence ([Innocence Project](https://innocenceproject.org/eyewitness-identification-reform/)). Honest witnesses still misjudge what they could see, where they stood and when. Checking that by hand means site visits, scale drawings and stopwatch arithmetic, and it rarely happens before a statement is relied on.

ChronoTrace gives investigators, defence teams and journalists that check in minutes. It reads a statement, places each claim in space and time, and tests it against the scene. Each finding names the wall or vehicle in the way, the distance and the seconds that do not add up. The solver decides what conflicts. The AI only reads the statements, and every claim keeps the exact quote it came from.

| Through the witness's eyes | A truck crosses the sightline |
| --- | --- |
| ![The view from a witness position, with the warehouse blocking the crossing](docs/screenshots/witness-eye.jpg) | ![A moving truck intercepting a witness sightline](docs/screenshots/moving-obstruction.jpg) |
| **Real cities from OpenStreetMap** | **A statement read by AI, checked by the solver** |
| ![Times Square rebuilt from OpenStreetMap with findings](docs/screenshots/real-city.jpg) | ![A new statement streamed through the four intake stages](docs/screenshots/ai-intake.jpg) |

## A 35-second case review

Open **Harbor Street Hit-and-Run** and select **Director**. Turn on voice for narration where the browser supports it. The briefing follows the evidence in the current case.

| 00–07 s · Establish | 07–14 s · Inspect | 14–26 s · Replay | 26–35 s · Test |
| --- | --- | --- | --- |
| Locate the crosswalk in the live CCTV feed. | Look through David’s eyes. The warehouse intercepts the ray 33.276 m away. | Watch the truck block Priya’s view. The plate detail spans 10.11 arcminutes against a 10 arcminute night threshold. | Marcus needs 37.92 s for the modeled route. His records allow 35 s. |

In **Findings**, expand Marcus’s route and widen the windows by 1.46 s each. The green meeting point marks where the two travel budgets overlap. The two sightline conflicts remain. **Export** opens a printable exhibit with captured WebGL views, proof traces and a JSON download.

## Local quickstart

Use PowerShell 7 with Python 3.12, Node.js 22 and npm on PATH. Run one command per terminal from the repository root. The scripts install missing dependencies on the first run.

```powershell
./start-api.ps1
./start-studio.ps1
```

Open [the studio](http://localhost:3000) or [the API explorer](http://127.0.0.1:8010/docs). Once dependencies are installed, the built-in cases, cached maps, sample floorplan, local text parser, proofs and PDF export work without keys or external data services. Use a WebGL 2 browser. **Lower resolution** bypasses bloom and shadows.

## Try a different question

- **Could a guard hear the vault latch?** In Meridian Gallery, expand Tomas Bell’s latch finding. A 62 dB source reaches the desk at 8.5 dB against 40 dB ambient noise. Adjust wall loss and source level in **Evidence**.
- **What blocked the crossing?** In **Scene**, open Times Square or Shibuya Crossing. Compare a polygonal building hit, a passing bus and an elevated clear sightline. Use the monitor arrows, drag in POV and select **Reset Look**. The playhead drives the monitor. Findings refer to the reported time.
- **What would change the proof?** Drag a claim window or its right edge to edit time or tolerance. Move a witness pin, adjust a CCTV cone or place a wall. Select Greenway Crosswalk for a consistent control. Edits are in memory.
- **Can records corroborate testimony?** Use **Evidence → Add evidence → Batch Import → Load Sample GPS + Keycard CSV**. Import up to 100 simple unquoted CSV rows or a JSON array with the same fields. Use case seconds and either a landmark or local coordinates in metres.

```csv
source_type,actor_id,t,landmark_id,x,z
gps,ACT_MARCUS,0,,-24,-12
keycard,ACT_MARCUS,25,LM_GARAGE_GATE,,
```

## From testimony to a replayable proof

```mermaid
flowchart LR
  A[Text or optional photo] --> B[Local parser or structured AI extraction]
  B --> C[Quote spans and scene IDs]
  D[GPS and keycard records] --> E
  C --> E[Claims in x, y, z and time]
  F[OSM polygons or floorplan] --> G[Scene geometry and moving occluders]
  G --> H[3D raycasts and sensor tests]
  E --> H
  E --> I[A* travel bounds and time windows]
  G --> I
  I --> J[Z3 SMT cores and clock sensitivity]
  H --> K[Weighted MaxSAT]
  J --> K
  K --> L[AnalysisReport and SMT-LIB2]
  G --> M[Three.js replay and GPU viewsheds]
  L --> M
  L --> N[Cross-examination briefs]
  M --> O[Printable exhibit and JSON]
  N --> P[Human review]
  O --> P
```

| Layer | Implementation |
| --- | --- |
| Studio | Next.js, React, TypeScript, Tailwind CSS and Three.js. One WebGL renderer handles the main view and scissored camera feed. |
| Intake | FastAPI and Pydantic stream four stages over NDJSON. The trace reports UTC times, elapsed milliseconds, provider, model and estimated cost. |
| Geometry | Segment intersections with boxes and extruded polygons, interpolated vehicle poses, camera cones, sound and angular detail tests. |
| Proof | A separate Z3 context per analysis, tracked assertions, pairwise and joint schedules, minimum clock adjustments and weighted evidence retention. |

## Verification

| Regression check | Result |
| --- | ---: |
| Scenario verdict and expected contradiction type | 54 / 54 |
| Contradictions detected | 35 / 35 |
| False positives among consistent controls | 0 / 19 (0.0%) |
| Offline extraction fixtures | 5 / 5 |

Open **Benchmark** or call `GET /api/benchmark`. The suite includes all 17 Times Square and 56 Shibuya buildings, an extruded floorplan and a three-stop schedule where every pair fits but the joint constraints fail. The five extraction fixtures check scene IDs, timing, uncertainty and quote provenance. These curated results measure regression behavior only.

![The benchmark panel with 54 of 54 scenarios passing](docs/screenshots/benchmark.jpg)

Two test suites back the benchmark, and CI runs both on every push.

| Suite | Tests | What it checks |
| --- | ---: | --- |
| Backend (`pytest`) | 63 | Proof invariants on all 7 scenes: the correction set restores consistency, wider time windows never add travel conflicts, results are deterministic. Also API contracts, forwarded-IP rate limits, offline cap bypass, input caps, SMT replay, clock parsing and 12-thread analysis. |
| Studio (`vitest`) | 45 | The browser raycaster against 428 rays cast by the backend, the Director script, map framing, log import validation, and API error and stream handling. |

Run `.\.venv\Scripts\python.exe -m pytest` in `backend`. In `frontend`, run `npm test`, `npx tsc --noEmit`, `npx eslint src` and `npm run build`. After changing scenes or geometry, refresh the studio fixtures with `.\.venv\Scripts\python.exe -m scripts.export_frontend_fixtures` in `backend`.

## Review boundaries and responsible AI

- **Evidence**. All incidents are fictional. Conclusions depend on the supplied map, positions and uncertainty. Weighted MaxSAT gives one correction set. A retention fraction does not measure truthfulness or establish guilt. Review original quotes, alternative explanations and the underlying data.
- **Privacy**. Auto uses configured providers and falls back to the scene catalog. Select Offline for local typed statements. Online extraction can send statements, images and scene context to providers. Browser dictation may use a remote service. AI Counsel is opt-in. It selects reviewed follow-ups from the relevant proof and cannot rewrite facts or verdicts. The local brief remains available on failure.
- **Sensors**. CCTV uses a circular cone. Detail thresholds are 5 arcminutes for plate characters and 20 for faces, doubled at night. Sound assumes 343 m/s, free-field spreading and configurable loss per static barrier. A dynamic hit at claim time is flagged if at least 40% of window samples are blocked.
- **Travel**. The planar eight-neighbor model smooths A* paths and accounts for landmark radii. Grid estimates may differ near corners. The overlay includes the smoothed midpoint for a pair and samples the ordered itinerary for a chain. Vertical travel between floors is outside the model. GPU viewsheds and intake’s radial preview illustrate visibility. The solver uses the individual ray tests.
- **Maps**. Cached building and road extracts come from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under [ODbL](https://opendatacommons.org/licenses/odbl/). Custom lookup uses Nominatim, Overpass and a map API fallback. Heights can be estimated from levels or default to 12 m. Single ways omit courtyard holes and complex relations. Review scale and openings before using a traced plan.

## Hosting

The live demo runs on one Ubuntu 24.04 VM. [deploy/setup-vm.sh](deploy/setup-vm.sh) installs Node.js 22, Python and Caddy, builds the studio and runs the API and studio under systemd. Caddy serves both from one HTTPS origin and proxies `/api/*` to the API. Copy the source archive, `backend.env` and the script to `/tmp` on the VM, then run `sudo bash /tmp/setup-vm.sh your.domain`.

Use [render.yaml](render.yaml) as a Render Blueprint. The [API container](backend/Dockerfile) listens on `PORT` (default 8010) and exposes `/api/health`. For Fly.io, use `backend` as the Docker build context and match the internal port. Set `ALLOWED_ORIGINS` to a comma-separated list of exact studio origins without trailing slashes.

Set Vercel’s project root to `frontend` and define `NEXT_PUBLIC_API_URL` as the API origin before building. The studio retries cold starts. Keep `OPENAI_API_KEY` and `DEEPSEEK_API_KEY` in backend secrets or local `backend/.env`. Both are optional. The demo API has no authentication. Per-client rate limits protect the AI endpoints (6 intakes a minute, by default), and a shared daily cap of 300 paid calls keeps costs bounded. Statements are capped at 4,000 characters and uploads at 6 MB. Adjust the limits with `RATE_INTAKE_PER_MIN`, `RATE_COUNSEL_PER_MIN`, `RATE_SCENE_PER_MIN`, `RATE_BENCHMARK_PER_MIN` and `PAID_DAILY_CAP`. Restrict access before handling sensitive inputs.

## License

[MIT](LICENSE). Map data © OpenStreetMap contributors, available under the ODbL.
