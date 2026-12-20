# ChronoTrace — Frontend

Next.js (App Router) + Three.js client for the ChronoTrace forensic studio.

## Setup

```bash
npm install
cp .env.example .env.local   # points at the FastAPI backend (default http://127.0.0.1:8000)
npm run dev
```

Open http://localhost:3000. The backend must be running for extraction, solving and the benchmark modal.

## Scripts

| Command         | Purpose                    |
| --------------- | -------------------------- |
| `npm run dev`   | Start the dev server       |
| `npm run build` | Production build           |
| `npm run start` | Serve the production build |
| `npm run lint`  | Lint with ESLint           |
