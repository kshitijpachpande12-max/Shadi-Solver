# Shaadi Seating Solver

Seat about 400 wedding guests, then re-seat after late RSVPs while moving as few people as possible. Shows who moved, dotted trails on the floor plan, and why.

## Architecture

```mermaid
flowchart LR
  Browser["React + Vite (AWS Amplify Hosting)"] -->|HTTPS JSON| API["API Gateway HTTP API (ap-south-1)"]
  API --> Lambda["AWS Lambda · Python 3.12 · On-Demand (512 MB, 30s timeout)"]
  Lambda --> DDB[("DynamoDB PAY_PER_REQUEST (SSE enabled)")]
```

### Where AWS is used
- **AWS Amplify Hosting** (`amplify.yml`): builds and serves the `frontend/` React + Vite static bundle (`frontend/dist`).
- **Amazon API Gateway HTTP API** (`infra/template.yaml`): chosen over REST API for lower latency and lower per-request cost since this app needs CORS + Lambda proxy routes rather than WAF, API keys, or request transformation.
- **AWS Lambda (Event Functions · On-Demand, Python 3.12)**: runs `backend/src/handler.py` with the bundled `shaadi_solver` package. Bursty wedding-planning traffic scales to zero; 400-guest solves finish in ~2.2s, well inside the 30s timeout.
- **Amazon DynamoDB (`PAY_PER_REQUEST`, SSE enabled)**: stores event metadata, tables, guests, and plans with single-table `PK`/`SK` keys and least-privilege `DynamoDBCrudPolicy` for the Lambda role.

> Note: the current browser UI runs against a clearly labelled local demo store (`frontend/src/lib/demoStore.js` + `frontend/src/lib/solveLocal.js`) until AWS deployment is approved and the API base URL is wired.

## Hard rules

- Table capacity cannot be exceeded.
- Guests who need wheelchair access sit only at accessible tables.
- Guests in a keep-apart pair never share a table.
- Hard rules are checked again after solving. A plan that breaks one is never shown.

Soft wishes and the move penalty are weighted in `solver/shaadi_solver/models.py` (`SolverConfig`).

## Measured benchmarks

All numbers below come directly from runs in this repository on synthetic data (400 guests, 42 tables, 420 seats, 95.2% full, seed `42`).

### Python solver (`solver/scripts/benchmark.py`)

| Run | Solve time | Hard rules broken | Elders not at warm table | Family groups split | Guests moved vs original |
|---|---:|---:|---:|---:|---:|
| Initial solve (400 guests) | 2.1367 s | 0 | 0 | 17 | 0 |
| Re-solve after 6 late RSVPs (with move penalty) | 2.3322 s | 0 | 0 | 20 | **10** |
| Re-solve after 6 late RSVPs (from scratch) | 2.2665 s | 0 | 0 | 17 | **361** |

- Timing samples across seeds `[1, 2, 3]`: `2.21 s`, `2.3949 s`, `2.2499 s` (median **`2.2499 s`**).
- Hard-rule violations (capacity overflow, wheelchair misplacements, keep-apart violations): **`0`** in every run.
- Re-solving with the move penalty moved **10 guests instead of 361** (97.2% fewer guests displaced).

### Browser demo solver (`frontend/src/lib/solveLocal.js`, 400-guest Demo event)

Dataset: 400 synthetic guests, 81 families, 42 tables (420 seats, 95.2% full), 28 warm tables, 6 accessible tables (62 accessible seats), 66 elders, 9 wheelchair users, 8 keep-apart pairs.

| Late family scenario | Re-seat guests moved | From-scratch guests moved | Hard rules broken |
|---|---:|---:|---:|
| Size 4, non-accessible | 0 | 45 | 0 |
| Size 4, accessible (`Late RSVP`) | **1** (`Aarav Bhat: Table 28 to Table 36`) | **60** | 0 |
| Size 6, accessible | **1** | **60** | 0 |

### Automated tests (verified locally)
- `pytest -q solver/tests`: **9 passed** (0.79 s)
- `pytest -q backend/tests`: **3 passed** (0.05 s)
- `npm --prefix frontend run build`: **PASS** (2.52 s)
- `node scripts/ui-check.mjs`: **11/11 PASS** across 1280×800 and 360×800

## Repo layout

- `solver/` — pure Python solver, unit tests, benchmark, synthetic sample data generator
- `backend/` — Lambda handler, local handler tests, solver sync script, smoke test
- `infra/template.yaml` — AWS SAM template (HTTP API + Lambda + DynamoDB, `ap-south-1`)
- `amplify.yml` — AWS Amplify Hosting build spec for `frontend/`
- `frontend/` — React + Vite UI (49-guest sample + 400-guest demo event + late-family RSVP flow)
- `scripts/ui-check.mjs` — Playwright responsive & DOM sanity check

## Setup (local, no AWS cost)

Python 3.11+ and Node 18+ are required.

```powershell
# Solver tests
cd solver
$env:PYTHONPATH='.'
python -m pytest -q tests

# Benchmark (synthetic 400-guest data)
python scripts/benchmark.py

# Backend tests + local smoke
cd ..
python backend/scripts/sync_solver.py
$env:PYTHONPATH='backend'
python -m pytest -q backend/tests
python backend/scripts/local_smoke.py

# Frontend UI
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173`.
- Click **Load demo event** for the 400-guest, 42-table (95.2% full) synthetic event.
- Click **Load sample** for the compact 49-guest, 12-table sample.
- Click **Late RSVP**, enter a family size (e.g. `4`), check **Needs accessible seating**, and click **Seat late family** to trigger a move trail and see the comparison against re-solving from scratch.

## Deploy (creates AWS resources — confirm before running)

Requires AWS CLI and AWS SAM CLI authenticated for `ap-south-1`. Confirm potential charges first (Lambda invocations, API Gateway requests, DynamoDB requests/storage, CloudWatch Logs, Amplify build/hosting).

```powershell
# 1. Bundle latest solver into backend and deploy API + Lambda + DynamoDB
python backend/scripts/sync_solver.py
sam build -t infra/template.yaml
sam deploy --guided --region ap-south-1
```

Record the `ApiBaseUrl` stack output.

```powershell
# 2. Frontend hosting (AWS Amplify Hosting)
# Connect this GitHub repository in AWS Amplify Console (region: ap-south-1).
# Amplify automatically detects amplify.yml at the repo root (appRoot: frontend, output: dist).
# Set env var VITE_API_BASE_URL=<ApiBaseUrl> once the frontend API client is switched from demoStore.
```

## Privacy

- Do not log guest names. The Lambda handler logs counts, IDs, and metadata only.
- Event IDs use `secrets.token_urlsafe`.
- Input is validated and row-level errors are returned without guest names.
- DynamoDB has SSE enabled. The Lambda has a least-privilege CRUD policy on the seating table.
- No secrets in git.
