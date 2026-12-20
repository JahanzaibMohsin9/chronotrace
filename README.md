# ChronoTrace — 3D Spatial-Temporal Incident Reconstruction & Formal Contradiction Solver

> **Built for SLAY HACKS 2026** · *Neuro-Symbolic Formal AI + Shared-Geometry 3D Optical Raycasting + Verifiable Witness Provenance*

ChronoTrace transforms messy, conflicting witness statements, timestamps, and a 3D urban street block or indoor architectural floorplan into an **interactive 3D replayable timeline**—and uses **formal logic (Z3 SMT/MaxSAT)** plus **exact 3D static & dynamic line-of-sight raycasting** to mathematically prove impossible alibis, speed violations, and obstructed sightlines with **exact verbatim quote provenance**.

---

## Why ChronoTrace?

Reconciling witness accounts requires reasoning about space, time and line of sight together. Language models on their own are unreliable at spatial reasoning and can flag false contradictions when witnesses give approximate times (*"around 8:15 PM"*).

**ChronoTrace separates perception from proof:**
1. **Neuro-Symbolic Interval Extraction (`gpt-6-luna` → `deepseek-flash` → Deterministic Fallback)**: Grounds free-text witness prose (or uploaded photos of handwritten notes via `gpt-6-luna` Vision) into **uncertainty-bounded** spatio-temporal claims bound strictly to the active Scene Landmark Registry, with deterministic verbatim character-span verification and explicit **Ambiguity Cards**.
2. **Shared-Geometry 3D Optical Raycasting (Static + Dynamic Occlusion)**: Casts exact 3D slab AABB & rotated OBB rays from the witness's eye height (`1.65m` sidewalk / `5.65m` 2nd-floor balcony) across solid buildings, indoor partitions, low hedges, and **moving 3D vehicles** (e.g., a 3.6m delivery box truck rolling across Harbor Street at `20:14:15`). Switch directly into **First-Person Witness Eye POV** with an **X-Ray Wireframe toggle** to inspect the exact crimson laser hit-point on the occluding wall.
3. **3-Pass Z3 Formal Verification + Navigable Obstacle-Avoiding Kinematics**:
   - **Pass 1 — Z3 SMT Unsat Core (`assert_and_track`)**: Routes around solid buildings/walls via 8-connected A* + string-pull smoothing (never straight-line Euclidean shortcuts through concrete walls) to extract the exact Minimal Unsatisfiable Core.
   - **Pass 2 — Z3 Optimize Parametric Sensitivity Margin**: Solves for the exact minimum clock drift (`+Δt` seconds) or impossible physical speed (`m/s`) required to reconcile a contradiction.
   - **Pass 3 — Z3 Weighted MaxSAT Witness Credibility Graph**: Computes the exact **Minimal Correction Set (MCS)**—the smallest subset of claims whose removal restores 100% global physical & temporal consistency.

---

## Verification Benchmark Results (25 Automated Test Cases)

ChronoTrace ships with a live, reproducible **25-case verification benchmark** (`/api/benchmark` & interactive UI modal) covering:
- **8 Consistent Control Cases** (fuzzy time windows, low 1.05m hedges cleared by 1.65m eye height, elevated balconies clearing 3.6m trucks, before/after moving-truck clearance)
- **6 Static 3D Optical Occlusion Cases**
- **4 Dynamic Moving-Occluder Temporal Cases**
- **5 Navigable-Path Kinematic Z3 UNSAT Cases** (including Euclidean-feasible / Corridor-UNSAT traps)
- **2 Weighted MaxSAT Minimal Correction Set Recovery Cases**

| Metric | Result |
| :--- | :---: |
| **Overall Benchmark Accuracy** | **25 / 25 (100.0%)** |
| **Consistent Control False-Positive Rate** | **0.0%** *(0 / 8)* |
| **Contradiction Recall** | **100.0%** *(17 / 17)* |
| **Total 25-Case Z3 + Raycast Runtime** | **< 200 ms** |

---

## Tech Stack

- **Backend**: Python 3.12 · FastAPI · `z3-solver` (SMT Unsat Core + Optimize Sensitivity + Weighted MaxSAT) · Custom 3D AABB/OBB Raycaster & 8-Connected A* Navigable Router · OpenAI SDK (`gpt-6-luna` primary with strict JSON schema & Vision, `deepseek-flash` fallback, zero-API-key deterministic catalog parser fallback).
- **Frontend**: Next.js (App Router, TypeScript, Tailwind CSS) · Three.js 3D Interactive Forensic Studio (First-Person Witness Eye POV, X-Ray Wireframe Mode, Live Dynamic Truck/Laser Scrubbing, Draggable Witness Pin Repositioning, Uncertainty Interval Sliders, Exportable Forensic Proof Dossiers).

---

## Quick Start (Local Development)

### 1. Backend (FastAPI + Z3)
```bash
cd backend
python -m venv .venv
# Windows:
.\.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env   # Optional: add OPENAI_API_KEY and/or DEEPSEEK_API_KEY
uvicorn app.main:app --reload --port 8000
```

Run the 25-case test suite:
```bash
python -m pytest -v
```

### 2. Frontend (Next.js + Three.js)
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:3000`.

---

## Responsible AI Notice

ChronoTrace is an investigative spatial-temporal auditing assistant designed to verify physical and geometric consistency across multi-source evidence. All formal proofs depend strictly on modeled scene geometry and explicitly editable uncertainty bounds, and surface inconsistencies for human investigator review—never automated legal determinations of guilt.
