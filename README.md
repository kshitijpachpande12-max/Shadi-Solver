# Shaadi Seating Solver

Seat about 400 wedding guests, then re-seat after late RSVPs while moving as few people as possible. Shows who moved, dotted trails on the floor plan, and why.

## Architecture

```mermaid
flowchart LR
  Browser["React + Vite (localhost:5173)"] -->|HTTP JSON| SAM["SAM Local API (localhost:3000)"]
  SAM --> Lambda["Python 3.12 Lambda runtime container"]
  Lambda -->|shaadi-local Docker network| DDB[("DynamoDB Local (localhost:8000)")]
```

### Runs locally on SAM; no cloud deployment

The browser calls SAM Local's API Gateway emulator. SAM starts the actual Python 3.12 Lambda runtime in Docker; it is not an in-process handler mock. The function connects to DynamoDB Local over the `shaadi-local` Docker network. DynamoDB Local stores data in the persistent Docker volume `shaadi-dynamodb-data`.

No AWS account, cloud credentials, or deployment is needed. The startup script sets `DYNAMODB_ENDPOINT` to DynamoDB Local; the SAM template defaults that variable to an empty value for a future AWS deployment. The UI labels successful API solves `Solved by Lambda (SAM local)` and labels its in-browser backup `offline fallback`.

## Hard rules

- Table capacity cannot be exceeded.
- Guests who need wheelchair access sit only at accessible tables.
- Guests in a keep-apart pair never share a table.
- Hard rules are checked again after solving. A plan that breaks one is never shown.

Soft wishes and the move penalty are weighted in `solver/shaadi_solver/models.py` (`SolverConfig`).

## Measured SAM Local run

Measured in Chromium against the local SAM API and DynamoDB Local, using the synthetic 400-guest, 42-table demo (420 seats). The late RSVP added four guests requiring accessible seating. UI elapsed time is measured from clicking the action to the completed status; Lambda solve time is the handler's `solve_time_ms`.

| Action | UI elapsed | Lambda solve time | Re-seat guests moved | Fresh-plan comparison |
|---|---:|---:|---:|---:|
| Initial solve (400 guests) | 20.408 s | 2.407 s | — | — |
| Late accessible family (404 guests) | 16.476 s | 2.317 s | 15 | 326 existing guests moved from scratch |

The from-scratch comparison took 2.292 s in the Lambda handler. These timings are from this SAM Local run, not AWS cloud measurements; local Docker startup and API/DynamoDB calls are included only in UI elapsed time. The initial action included one injected transient HTTP 503 and its successful retry.

The browser offline solver and Lambda did **not** produce identical initial assignments: 370 of 400 guests had different table IDs. Both assignments passed the checked hard rules, but the fallback is not solver-equivalent and is clearly labelled when used.

Verified in the same run: capacity, wheelchair accessibility, and keep-apart checks passed before and after the late RSVP; the event returned 404 guests after stopping and restarting the local services; the UI had no horizontal overflow at 360×800 or 1280×800. Two simulated HTTP 503 responses on solve were retried once, then the UI displayed `offline fallback`.

## Offline solver benchmarks (not SAM Lambda)

The following Python and browser solver numbers are offline runs on synthetic data; they are not Lambda timings.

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
- `scripts/local-up.ps1`, `scripts/local-down.ps1` — start/stop SAM Local, DynamoDB Local, and Vite
- `infra/local-env.json` — DynamoDB Local endpoint override for SAM

## Start the local demo (Windows PowerShell)

Install and start Docker Desktop with Linux containers, AWS SAM CLI, AWS CLI v2, and Node.js 18+ (npm is included). The tested setup used Docker 29.10.2, SAM CLI 1.175.0, AWS CLI 2.44.5, and Node 24.13.0. A local Python installation and AWS account/credentials are not required to run the demo; SAM builds the Python 3.12 Lambda in a Docker container.

From the repository root, install frontend dependencies once and start all services:

```powershell
npm ci --prefix frontend
npm --prefix frontend run local:up
```

The script creates/starts the `shaadi-local` Docker network and persistent DynamoDB Local volume, creates `SeatingTable` from the SAM template, runs `sam build --use-container`, starts `sam local start-api`, and launches Vite with `VITE_API_BASE_URL=http://127.0.0.1:3000`. Open `http://127.0.0.1:5173`.

Click **Load demo event** for 400 synthetic guests, then **Seat everyone**. To test a late RSVP, click **Late RSVP**, enter a family size, optionally check **Needs accessible seating**, and select **Seat late family**. The API saves events, guests, tables, and plans in DynamoDB Local.

Stop the API, frontend, and DynamoDB Local container with:

```powershell
npm --prefix frontend run local:down
```

The named data volume is intentionally preserved across stop/start. The local-only endpoint is set through `DYNAMODB_ENDPOINT` in `infra/local-env.json`; the template's default is empty so normal AWS SDK endpoint resolution is used outside SAM Local.

## Tests and offline development

Python 3.11+ and Node 18+ are required for the local test commands below, but not to run the SAM demo.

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

# Frontend UI only (offline fallback; does not start SAM or DynamoDB Local)
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173`.
- Click **Load demo event** for the 400-guest, 42-table (95.2% full) synthetic event.
- Click **Load sample** for the compact 49-guest, 12-table sample.
- Click **Late RSVP**, enter a family size (e.g. `4`), check **Needs accessible seating**, and click **Seat late family** to trigger a move trail and see the comparison against re-solving from scratch.

## What would change for an AWS deployment

No deployment was performed. A future deployment would build and deploy `infra/template.yaml` with AWS credentials and a chosen region, use the provisioned AWS DynamoDB table (with `DYNAMODB_ENDPOINT` unset), host the frontend, and set `VITE_API_BASE_URL` to the stack's `ApiBaseUrl`. Before exposing it publicly, add event authorization and replace the template's permissive CORS origin with the deployed frontend origin.

## Privacy

- Do not log guest names. The Lambda handler logs counts, IDs, and metadata only.
- Event IDs use `secrets.token_urlsafe`.
- Input is validated and row-level errors are returned without guest names.
- DynamoDB has SSE enabled. The Lambda has a least-privilege CRUD policy on the seating table.
- No secrets in git.
