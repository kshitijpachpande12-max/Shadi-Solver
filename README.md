# Shaadi Seating Solver

Seat about 400 wedding guests, then re-seat after late RSVPs while moving as few people as possible. Shows who moved and why.

## Architecture

```mermaid
flowchart LR
  Browser[React + Vite on Amplify] -->|HTTPS JSON| API[API Gateway HTTP API]
  API --> Lambda[Python Lambda: solver + validation]
  Lambda --> DDB[(DynamoDB: events, tables, guests, plans)]
```

Region: `ap-south-1`. No Step Functions; solve time on the 400-guest sample is within the API timeout.

For the local Step 4 UI, the browser uses a labelled demo store in local storage. The deployed API wiring is in the backend code but is not enabled in the UI until deploy is approved.

## Hard rules

- Table capacity cannot be exceeded.
- Guests who need wheelchair access sit only at accessible tables.
- Guests in a keep-apart pair never share a table.
- Hard rules are checked again after solving. A plan that breaks one is never shown.

Soft wishes and the move penalty are weighted in `solver/shaadi_solver/models.py` (`SolverConfig`).

## Repo layout

- `solver/` pure Python solver, unit tests, benchmarks, sample data generator
- `backend/` Lambda handler, local handler tests, local smoke test
- `infra/template.yaml` AWS SAM template
- `frontend/` React + Vite UI

## Setup (local, no AWS cost)

Python 3.11+ and Node 18+ are required.

```powershell
# Solver tests
cd solver
$env:PYTHONPATH='.'
python -m pytest -q tests

# Benchmark (synthetic sample data)
python scripts/benchmark.py

# Backend tests + local smoke
cd ..
python backend/scripts/sync_solver.py
$env:PYTHONPATH='backend'
python -m pytest -q backend/tests
python backend/scripts/local_smoke.py

# UI
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173`. Use **Load sample** for labelled sample data.

## Deploy (creates billable AWS resources)

Ask before running. Requires AWS CLI and AWS SAM CLI.

```powershell
python backend/scripts/sync_solver.py
sam build -t infra/template.yaml
sam deploy --guided --region ap-south-1
```

Set the frontend API base URL to the `ApiBaseUrl` output when wiring the deployed API.

## Privacy

- Do not log guest names. The handler logs counts, IDs and metadata only.
- Event IDs use `secrets.token_urlsafe`.
- Input is validated and row-level errors are returned without guest names.
- DynamoDB has SSE enabled. The Lambda has a least-privilege CRUD policy on the seating table.
- No secrets in git.
