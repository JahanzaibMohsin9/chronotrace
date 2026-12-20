# ChronoTrace

ChronoTrace reconstructs a timeline from statements and records. Three.js replays the geometry, a segment raycaster tests observations, and Z3 checks whether the time windows permit the claimed travel. Findings depend on the model and require human review.

## Local setup

Use Python 3.12 and a Node.js version supported by Next.js 16. From the repository root in PowerShell, start the API in one terminal.

```powershell
Set-Location backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\uvicorn app.main:app --port 8010
```

In another terminal, install and build the studio.

```powershell
Set-Location frontend
npm ci
npm run build
npm start
```

Open [the studio](http://localhost:3000). For development use `npm run dev`. Install dependencies and build once with internet access. The build bundles the fonts. Local playback, solving, text parsing, preset maps, the sample plan, Director and exhibit export run without external services.

## Review a case

- Select **Director** on the original Harbor Street case for the 35-second tour. Use **Moments** to replay the truck approach. Drag the scene to orbit, scroll to zoom, and right-drag to pan.
- Switch witnesses with the arrows above the monitor. Select the image to enter POV. The HUD shows world eye elevation and distance to the first hit or claimed target. Rays point at claimed locations. Moving actor tracks are separate replay data. Findings refer to the claim time, while the monitor follows the playhead.
- Use **Viewshed** to compare visible and blind surfaces. In **Findings**, expand a travel contradiction and choose **Inspect route**. Scrub between the two claims to compare forward and backward reach. Simulations apply to the current case until you end the simulation. Other contradictions can remain.
- Move a window by its body or drag its right edge to change uncertainty. The arrow keys change a focused handle in one-second steps. **Evidence** also exposes sliders, claim toggles, optical and sound tests, camera parameters and witness pin placement.
- **Scene** opens the map and floorplan imports and placement tools. Imported positions are examples. Place a target, then place witnesses or cameras. New walls and parked vehicles use fixed dimensions. Edits are in memory. Switching cases resets edits.
- **Export** opens a printable exhibit. Allow the local popup, then print, save as PDF or download the case and report as JSON.

## Inputs and assumptions

Text parsing defaults to the local catalog. Use **Evidence → Add evidence** for text and logs. CSV accepts simple unquoted rows. JSON takes an array of the same fields. Use case-relative seconds and either a landmark ID or local x and z coordinates in metres.

```csv
source_type,actor_id,t,landmark_id,x,z
gps,ACT_MARCUS,0,,-24,-12
keycard,ACT_MARCUS,25,LM_GARAGE_GATE,,
```

Dictation needs browser speech support and may use an online recognition service. For handwritten notes or a custom plan, configure `OPENAI_API_KEY` in `backend/.env` and select OpenAI for note photos. Fast text mode uses `DEEPSEEK_API_KEY`. Online features transmit the supplied evidence or location to the chosen service. When offline, use typed text and the bundled plan. Review image interpretations and calibrate scale before relying on them.

Preset geometry is derived from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under [ODbL](https://opendatacommons.org/licenses/odbl/). The four local JSON extracts contain projected building ways and selected highways. Custom searches use Nominatim for addresses and Overpass with a map API fallback for features. Heights use the tagged height, 3.2 m per level, or a 12 m default. Single closed ways omit complex relations and courtyard holes. Roads, furnishings and lighting are illustrative. Only registered obstacles and dynamic occluders block rays.

CCTV uses a circular viewing cone. Yaw is clockwise from north, pitch positive upward. Detail checks use assumed minimum angles of 5 arcminutes for plate characters and 20 for faces, doubled at night. Sound uses 343 m/s, free-field inverse-square intensity and configurable loss per intersected static barrier. These are adjustable screening assumptions. The optical window uses samples spaced at most one second apart. A dynamic hit at the nominal time is flagged when at least 40% of samples are blocked.

The travel model uses a planar eight-neighbour grid, A* smoothing and landmark radii. Reach overlays use unsmoothed grid distances and can differ near corners. Elevation affects line of sight. Stair and lift travel between floors is outside this model. Static map viewsheds sample a depth cube, while individual rays intersect prism sides and caps directly. MaxSAT retention is the fraction of a source's claims kept by a weighted solution, not a probability of truth.

## Verification

Run `.venv\Scripts\python -m pytest -v` in `backend`. In `frontend` run `npx tsc --noEmit`, `npx eslint src` and `npm run build`. The benchmark dialog and `GET /api/benchmark` report the local fixture results.

| Check | Fixture result |
| --- | --- |
| Geometry and solver scenarios | 50 / 50 |
| False positives on controls | 0 / 19 |
| Contradictions detected | 31 / 31 |
| Offline extraction matches | 5 / 5 |

The five text fixtures check actor, observer, target, time, uncertainty and quote verification. These small fixtures measure regression behaviour only.

## Deployment

Use the root `render.yaml` blueprint for the API. Set `ALLOWED_ORIGINS` to the comma-separated HTTPS frontend origins without trailing slashes. Set the Vercel project root to `frontend` and `NEXT_PUBLIC_API_URL` to the API origin before building. Keep provider keys on the server. The example service has no user authentication. Restrict public access before enabling paid providers or processing sensitive material.
