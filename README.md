# ChronoTrace

Test witness statements against the physics of the scene. ChronoTrace rebuilds an incident in 3D, traces every sightline through buildings and passing traffic, checks every travel time, and shows which statements cannot all be true in that scene. Ray tests find the blocked views. The Z3 solver checks the timing and finds the smallest set of claims to review.

[![Live demo](https://img.shields.io/badge/Live_demo-chronotrace.duckdns.org-007c66)](https://chronotrace.duckdns.org)
[![Demo video](https://img.shields.io/badge/Demo_video-YouTube-c4302b)](https://youtu.be/6hu1_QKn0Uk)
![SLAY HACKS 2026](https://img.shields.io/badge/SLAY_HACKS-2026-7356ed)
[![License: MIT](https://img.shields.io/badge/License-MIT-195fa1)](LICENSE)
![Automated benchmarks](https://img.shields.io/badge/Automated_benchmarks-54%2F54-007c66)
![Control false positives](https://img.shields.io/badge/Control_false_positives-0%25-007c66)
![Tests](https://img.shields.io/badge/Tests-156_passing-007c66)
![Z3 SMT/MaxSAT](https://img.shields.io/badge/Z3-SMT%2FMaxSAT-195fa1)

![Harbor Street reconstruction with sightlines, CCTV feed and the case timeline](docs/screenshots/overview.jpg)

**[Watch the demo video (2:42)](https://youtu.be/6hu1_QKn0Uk)**

## Why it matters

Eyewitness misidentification played a role in about 69% of the US wrongful convictions later overturned by DNA evidence ([Innocence Project](https://innocenceproject.org/eyewitness-identification-reform/)). Honest witnesses still misjudge what they could see, where they stood and when. Checking that by hand means site visits, scale drawings and stopwatch arithmetic, and it rarely happens before a statement is relied on.

ChronoTrace gives investigators, defence teams and journalists that check in minutes. It reads a statement, places each claim in space and time, and tests it against the scene. Each finding names the wall or vehicle in the way, the distance and the seconds that do not add up. AI reads, a person confirms, and geometry and the solver decide what conflicts.

### How AI powers ChronoTrace

- **It reads messy human language.** GPT-6 Luna turns a statement or photo into structured claims about who, where and when. On 48 labelled text statements, including denials, hearsay and hidden instructions, it reads **47 fully correctly** and DeepSeek Flash reads 46. The rule-based offline parser reads 38, so AI adds **19 percentage points**. [See the results](#how-well-does-the-ai-read-statements).
- **Every claim is grounded and confirmed.** Quotes from typed statements are checked against the original text, and a claim with an invented quote is held back from the Z3 proof and the ray tests. Quotes read from a photo are labelled as the AI's transcription. A person confirms or corrects every claim before anything is tested.
- **It prepares the cross-examination.** Opt-in AI Counsel writes two neutral questions per finding, each tied to a measured fact. Code drops any question with a number or name that is not in the evidence.

| Through the witness's eyes | A truck crosses the sightline |
| --- | --- |
| ![The view from a witness position, with the warehouse blocking the crossing](docs/screenshots/witness-eye.jpg) | ![A moving truck intercepting a witness sightline](docs/screenshots/moving-obstruction.jpg) |
| **Real cities from OpenStreetMap** | **A person confirms what the AI understood** |
| ![Times Square rebuilt from OpenStreetMap with findings](docs/screenshots/real-city.jpg) | ![The review step, showing a claim, its quote and the choice to test or only record it](docs/screenshots/ai-intake.jpg) |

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

## Not everything a witness says is testable

Treating every sentence as a sighting would accuse honest people. ChronoTrace records these but does not test them, and says why:

| The words | What happens |
| --- | --- |
| "I did **not** see the sedan" | Recorded. Not seeing something contradicts nothing. |
| "He was walking **toward** the garage" | Recorded. A direction is not a position. |
| "**Omar told me** Marcus was there" | Recorded. The speaker did not see it. |
| "**Someone** was at the café" | Recorded. The statement never says who. |
| No time, or a time outside the case | Recorded until a person sets a time. |

A sighting is flagged only when the view stays blocked for the whole time window the witness gave. If it opens at any moment inside that window, the witness gets the benefit of the doubt.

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
  B --> Q[Quotes checked against the original]
  Q --> C[A person confirms or corrects each claim]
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
| Intake | FastAPI and Pydantic stream each stage over NDJSON. The studio pauses for a person to check the claims before anything is tested. The trace reports UTC times, elapsed milliseconds, provider, model and estimated cost. |
| Geometry | Segment intersections with boxes and extruded polygons, interpolated vehicle poses, camera cones, sound and angular detail tests. |
| Proof | A separate Z3 context per analysis, tracked assertions, pairwise and joint schedules, minimum clock adjustments and weighted evidence retention. |

## Verification

### How well does the AI read statements?

48 labelled statements across the three built-in cases cover plain sightings, several claims at once, denials, directions, second-hand accounts, vague and impossible times, strangers and instructions hidden in the text.

| Reader | Statements fully correct | Claims correct | Tested but should not have been |
| --- | ---: | ---: | ---: |
| GPT-6 Luna (default) | 47 / 48 | 48 / 49 | 0 |
| DeepSeek Flash (first fallback) | 46 / 48 | 49 / 49 | 1 |
| Offline parser (no keys) | 38 / 48 | 40 / 49 | 1 |

Recorded on 23 December 2026. Scoring is strict: a statement counts only when every claim, person, place, time and reason is right and nothing is added. We wrote and labelled the set to cover both plain sightings and the cases that most often trip up a reader. It measures those cases, not real-world testimony.

The test also improved the product. In an earlier run, where GPT-6 Luna scored 48, DeepSeek turned two unnamed strangers into a named suspect. ChronoTrace now tests nobody the statement does not name, and the scores above include that rule. Model answers vary between runs, and the confirm step catches what remains.

The labels are in [statements.json](backend/app/evaluation/statements.json). Rerun with `.\.venv\Scripts\python.exe -m scripts.evaluate_extraction offline openai deepseek` in `backend`. The two AI readers cost about five US cents in total.

### Geometry and solver

| Regression check | Result |
| --- | ---: |
| Scenario verdict and expected contradiction type | 54 / 54 |
| Contradictions detected | 35 / 35 |
| False positives among consistent controls | 0 / 19 (0.0%) |
| Offline extraction fixtures | 5 / 5 |

Open **Benchmark** or call `GET /api/benchmark`. The suite includes all 17 Times Square and 56 Shibuya buildings, an extruded floorplan and a three-stop schedule where every pair fits but the joint constraints fail. The five extraction fixtures check scene IDs, timing, uncertainty and quote provenance. These curated scenes guard against regressions.

![The benchmark panel with 54 of 54 scenarios passing](docs/screenshots/benchmark.jpg)

### Automated tests

Two test suites back the benchmark, and CI runs both on every push.

| Suite | Tests | What it checks |
| --- | ---: | --- |
| Backend (`pytest`) | 104 | Proof invariants on all 7 scenes: the correction set restores consistency, wider time windows never add travel conflicts, results are deterministic. Also API contracts, forwarded-IP rate limits, offline cap bypass, input caps, SMT replay, clock parsing and 12-thread analysis. The fairness tests cover denials, directions, second-hand accounts, missing times, views that open inside the window, invented quotes and the rules for AI-written questions. |
| Studio (`vitest`) | 52 | The browser raycaster against 428 rays cast by the backend, the Director script, map framing, log import validation, the rules for confirming and correcting a claim, and API error and stream handling. |

Run `.\.venv\Scripts\python.exe -m pytest` in `backend`. In `frontend`, run `npm test`, `npx tsc --noEmit`, `npx eslint src` and `npm run build`. After changing scenes or geometry, refresh the studio fixtures with `.\.venv\Scripts\python.exe -m scripts.export_frontend_fixtures` in `backend`.

## Review boundaries and responsible AI

- **Evidence**. All incidents are fictional. Conclusions depend on the supplied map, positions and uncertainty. Weighted MaxSAT gives one correction set. It is a starting point for review, not a finding that someone lied. The share of claims kept per source does not measure truthfulness or establish guilt. Review original quotes, alternative explanations and the underlying data.
- **Privacy**. Auto uses configured providers and falls back to the scene catalog. Select Offline for local typed statements. Online extraction can send statements, images and scene context to providers. Browser dictation may use a remote service. AI Counsel is opt-in. It writes two questions for a finding, each tied to one measured fact shown beneath it. A question is dropped if it uses a number or name that is not in the evidence, loaded wording, or terms a witness could not answer. It cannot change facts or verdicts, and the standard questions remain on failure.

<details>
<summary>Model assumptions & responsible AI boundaries</summary>

- **Sensors**. CCTV uses a circular cone. Detail thresholds are 5 arcminutes for plate characters and 20 for faces, doubled at night. Sound assumes 343 m/s, free-field spreading and configurable loss per static barrier. A passing vehicle is flagged only if the view never opens inside the claim window.
- **Travel**. The planar eight-neighbor model smooths A* paths and accounts for landmark radii. Grid estimates may differ near corners. The overlay includes the smoothed midpoint for a pair and samples the ordered itinerary for a chain. Vertical travel between floors is outside the model. GPU viewsheds and intake’s radial preview illustrate visibility. The solver uses the individual ray tests.
- **Maps**. Cached building and road extracts come from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under [ODbL](https://opendatacommons.org/licenses/odbl/). Custom lookup uses Nominatim, Overpass and a map API fallback. Heights can be estimated from levels or default to 12 m. Single ways omit courtyard holes and complex relations. Review scale and openings before using a traced plan.

</details>

## Hosting

The live demo runs on one Ubuntu 24.04 VM. [deploy/setup-vm.sh](deploy/setup-vm.sh) installs Node.js 22, Python and Caddy, builds the studio and runs the API and studio under systemd. Caddy serves both from one HTTPS origin and proxies `/api/*` to the API. Copy the source archive, `backend.env` and the script to `/tmp` on the VM, then run `sudo bash /tmp/setup-vm.sh your.domain`.

Use [render.yaml](render.yaml) as a Render Blueprint. The [API container](backend/Dockerfile) listens on `PORT` (default 8010) and exposes `/api/health`. For Fly.io, use `backend` as the Docker build context and match the internal port. Set `ALLOWED_ORIGINS` to a comma-separated list of exact studio origins without trailing slashes.

Set Vercel’s project root to `frontend` and define `NEXT_PUBLIC_API_URL` as the API origin before building. The studio retries cold starts. Keep `OPENAI_API_KEY` and `DEEPSEEK_API_KEY` in backend secrets or local `backend/.env`. Both are optional. The demo API has no authentication. Per-client rate limits protect the AI endpoints (6 intakes a minute, by default), and a shared daily cap of 300 paid calls keeps costs bounded. Statements are capped at 4,000 characters and uploads at 6 MB. Adjust the limits with `RATE_INTAKE_PER_MIN`, `RATE_COUNSEL_PER_MIN`, `RATE_SCENE_PER_MIN`, `RATE_BENCHMARK_PER_MIN` and `PAID_DAILY_CAP`. Restrict access before handling sensitive inputs.

## License

[MIT](LICENSE). Map data © OpenStreetMap contributors, available under the ODbL.
