# Shaadi Seating Solver (backend)

Local backend for the wedding seating solver.

## What this contains
- `infra/template.yaml` - AWS SAM template (HTTP API + Lambda + DynamoDB), region target **ap-south-1**
- `backend/src/handler.py` - Lambda handler (validation, storage, solver wiring)
- `backend/src/shaadi_solver/` - solver package copy used by Lambda packaging
- `backend/scripts/sync_solver.py` - copies `solver/shaadi_solver` into `backend/src/shaadi_solver`

## API (planned)
- `GET /health`
- `POST /events` -> create event (returns unguessable event_id)
- `GET /events/{eventId}` -> event + tables + guests + current plan
- `PUT /events/{eventId}/tables` -> replace table setup (row-level validation errors)
- `PUT /events/{eventId}/guests` -> replace guest list (row-level validation errors)
- `POST /events/{eventId}/guests` -> add late RSVP guest(s)
- `POST /events/{eventId}/solve` -> run/re-run solver (re-solve keeps move penalty)

## Safety / privacy notes
- Guest data is treated as private. Handler logs only counts/IDs/meta, never guest names.
- Event IDs are generated with `secrets.token_urlsafe` (unguessable).
- Input is validated; row-level errors returned for table/guest uploads.
- DynamoDB uses SSE and least-privilege CRUD policy for the Lambda.
- No secrets in git.

## Local checks (no AWS needed)
```powershell
cd "C:\Users\KSHITIJ\OneDrive\Desktop\Personal projects\Winter hacks\solver"
$env:PYTHONPATH='.'
python -m pytest -q tests

cd "C:\Users\KSHITIJ\OneDrive\Desktop\Personal projects\Winter hacks"
python backend/scripts/sync_solver.py
$env:PYTHONPATH='backend'
python -m pytest -q backend/tests
```

## Deploy (costs money / creates AWS resources) - DO NOT RUN without explicit confirmation
Requires AWS CLI + AWS SAM CLI configured for ap-south-1.

```powershell
cd "C:\Users\KSHITIJ\OneDrive\Desktop\Personal projects\Winter hacks"
python backend/scripts/sync_solver.py
sam build -t infra/template.yaml
sam deploy --guided --region ap-south-1
```

This creates billable AWS resources (Lambda invocations, API Gateway requests, DynamoDB storage/requests, CloudWatch logs). Ask before running.
