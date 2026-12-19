from __future__ import annotations

import copy
import json
import os
import secrets
import time
from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple

try:
    import boto3
    from boto3.dynamodb.conditions import Key
except Exception:  # allows local validation tests without AWS SDK installed
    boto3 = None
    Key = None

# Solver is packaged alongside the handler (copied in by build script / or shared layer in real deploy).
# For SAM, we place a copy under backend/src/shaadi_solver.
from .shaadi_solver.models import Guest, Table, SolverConfig
from .shaadi_solver.solver import solve_seating

TABLE_NAME = os.environ.get("TABLE_NAME", "")
LOG_LEVEL = os.environ.get("LOG_LEVEL", "INFO")

_dynamodb = None
_table = None


def _get_table():
    global _dynamodb, _table
    if _table is None:
        endpoint = os.environ.get("DYNAMODB_ENDPOINT")
        options = {}
        if endpoint:
            options.update({
                "endpoint_url": endpoint,
                "region_name": "ap-south-1",
                "aws_access_key_id": "local",
                "aws_secret_access_key": "local",
            })
        _dynamodb = boto3.resource("dynamodb", **options)
        _table = _dynamodb.Table(TABLE_NAME)
    return _table


def _log(level: str, msg: str, **fields):
    # Never log guest names or PII. Only IDs/counts/meta.
    levels = {"DEBUG": 10, "INFO": 20, "WARN": 30, "ERROR": 40}
    if levels.get(level, 20) < levels.get(LOG_LEVEL, 20):
        return
    payload = {"level": level, "msg": msg, **fields}
    print(json.dumps(payload, default=str))


def _json_default(obj):
    if isinstance(obj, Decimal):
        if obj % 1 == 0:
            return int(obj)
        return float(obj)
    raise TypeError(f"Not JSON serializable: {type(obj)}")


def _sanitize_for_ddb(value):
    """Convert floats to Decimal for DynamoDB; leave other types intact."""
    if isinstance(value, float):
        # avoid binary float artifacts
        return Decimal(str(value))
    if isinstance(value, dict):
        return {k: _sanitize_for_ddb(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_sanitize_for_ddb(v) for v in value]
    return value


def _response(status: int, body: Dict[str, Any]):
    return {
        "statusCode": status,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "content-type",
            "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
        },
        "body": json.dumps(body, default=_json_default),
    }


def _parse_body(event) -> Tuple[Optional[dict], Optional[str]]:
    raw = event.get("body") or ""
    if event.get("isBase64Encoded"):
        import base64
        raw = base64.b64decode(raw).decode("utf-8")
    if not raw.strip():
        return {}, None
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        return None, "Request body must be valid JSON."
    if not isinstance(data, dict):
        return None, "Request body must be a JSON object."
    return data, None


def _new_event_id() -> str:
    # Unguessable event id
    return secrets.token_urlsafe(16)


def _pk(event_id: str) -> str:
    return f"EVENT#{event_id}"


def _now_iso() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


# -------- validation (no names in errors; row-level) --------

def _err(row: int, field: str, message: str) -> Dict[str, Any]:
    return {"row": row, "field": field, "message": message}


def validate_tables_payload(payload: dict) -> Tuple[Optional[List[dict]], List[dict]]:
    errors: List[dict] = []
    tables = payload.get("tables")
    if not isinstance(tables, list) or len(tables) == 0:
        return None, [_err(0, "tables", "Provide a 'tables' list with at least one table.")]
    cleaned = []
    seen_ids = set()
    for i, t in enumerate(tables, start=1):
        if not isinstance(t, dict):
            errors.append(_err(i, "table", "Each table must be an object."))
            continue
        name = t.get("name")
        capacity = t.get("capacity")
        table_id = t.get("table_id") or f"t{i}"
        is_accessible = t.get("is_accessible", False)
        is_warm = t.get("is_warm", False)
        if not isinstance(name, str) or not name.strip():
            errors.append(_err(i, "name", "Table name is required."))
        if not isinstance(capacity, int) or capacity < 1 or capacity > 50:
            errors.append(_err(i, "capacity", "Capacity must be a whole number between 1 and 50."))
        if not isinstance(is_accessible, bool):
            errors.append(_err(i, "is_accessible", "is_accessible must be true or false."))
        if not isinstance(is_warm, bool):
            errors.append(_err(i, "is_warm", "is_warm must be true or false."))
        if not isinstance(table_id, str) or not table_id.strip():
            errors.append(_err(i, "table_id", "table_id must be a non-empty string."))
        if table_id in seen_ids:
            errors.append(_err(i, "table_id", f"Duplicate table_id '{table_id}'."))
        seen_ids.add(table_id)
        cleaned.append({
            "table_id": table_id.strip(),
            "name": name.strip() if isinstance(name, str) else "",
            "capacity": capacity if isinstance(capacity, int) else 0,
            "is_accessible": bool(is_accessible),
            "is_warm": bool(is_warm),
        })
    return (None if errors else cleaned), errors


def validate_guests_payload(payload: dict) -> Tuple[Optional[List[dict]], List[dict]]:
    errors: List[dict] = []
    guests = payload.get("guests")
    if not isinstance(guests, list):
        return None, [_err(0, "guests", "Provide a 'guests' list.")]
    cleaned = []
    seen_ids = set()
    for i, g in enumerate(guests, start=1):
        if not isinstance(g, dict):
            errors.append(_err(i, "guest", "Each guest must be an object."))
            continue
        guest_id = g.get("guest_id") or f"guest_{i}"
        name = g.get("name")
        group_id = g.get("group_id")
        is_elder = g.get("is_elder", False)
        needs_wheelchair = g.get("needs_wheelchair", False)
        keep_apart_with = g.get("keep_apart_with", [])
        if not isinstance(name, str) or not name.strip():
            errors.append(_err(i, "name", "Guest name is required."))
        elif len(name.strip()) > 120:
            errors.append(_err(i, "name", "Guest name is too long (max 120 characters)."))
        if not isinstance(group_id, str) or not group_id.strip():
            errors.append(_err(i, "group_id", "group_id (family/group) is required."))
        elif len(group_id.strip()) > 120:
            errors.append(_err(i, "group_id", "group_id is too long (max 120 characters)."))
        if not isinstance(is_elder, bool):
            errors.append(_err(i, "is_elder", "is_elder must be true or false."))
        if not isinstance(needs_wheelchair, bool):
            errors.append(_err(i, "needs_wheelchair", "needs_wheelchair must be true or false."))
        if not isinstance(keep_apart_with, list) or not all(isinstance(x, str) and x.strip() for x in keep_apart_with):
            errors.append(_err(i, "keep_apart_with", "keep_apart_with must be a list of guest IDs."))
        if not isinstance(guest_id, str) or not guest_id.strip():
            errors.append(_err(i, "guest_id", "guest_id must be a non-empty string."))
        if guest_id in seen_ids:
            errors.append(_err(i, "guest_id", f"Duplicate guest_id '{guest_id}'."))
        seen_ids.add(guest_id)
        cleaned.append({
            "guest_id": guest_id.strip(),
            "name": name.strip() if isinstance(name, str) else "",
            "group_id": group_id.strip() if isinstance(group_id, str) else "",
            "is_elder": bool(is_elder),
            "needs_wheelchair": bool(needs_wheelchair),
            "keep_apart_with": [x.strip() for x in keep_apart_with] if isinstance(keep_apart_with, list) else [],
        })
    # validate keep_apart references
    id_set = {g["guest_id"] for g in cleaned}
    for i, g in enumerate(cleaned, start=1):
        for other in g["keep_apart_with"]:
            if other not in id_set:
                errors.append(_err(i, "keep_apart_with", f"keep_apart_with refers to unknown guest_id '{other}'."))
            if other == g["guest_id"]:
                errors.append(_err(i, "keep_apart_with", "A guest cannot be listed in keep_apart_with for themselves."))
    return (None if errors else cleaned), errors


# -------- persistence --------

def _get_event(event_id: str) -> Optional[dict]:
    table = _get_table()
    resp = table.get_item(Key={"PK": _pk(event_id), "SK": "META"})
    return resp.get("Item")


def _put_event_meta(event_id: str, name: str) -> dict:
    item = {
        "PK": _pk(event_id),
        "SK": "META",
        "entity": "event",
        "event_id": event_id,
        "name": name,
        "created_at": _now_iso(),
        "updated_at": _now_iso(),
    }
    _get_table().put_item(Item=item)
    return item


def _put_tables(event_id: str, tables: List[dict]):
    item = {
        "PK": _pk(event_id),
        "SK": "TABLES",
        "entity": "tables",
        "event_id": event_id,
        "tables": tables,
        "updated_at": _now_iso(),
    }
    _get_table().put_item(Item=item)
    return item


def _put_guests(event_id: str, guests: List[dict]):
    item = {
        "PK": _pk(event_id),
        "SK": "GUESTS",
        "entity": "guests",
        "event_id": event_id,
        "guests": guests,
        "updated_at": _now_iso(),
    }
    _get_table().put_item(Item=item)
    return item


def _get_tables(event_id: str) -> List[dict]:
    resp = _get_table().get_item(Key={"PK": _pk(event_id), "SK": "TABLES"})
    return (resp.get("Item") or {}).get("tables", [])


def _get_guests(event_id: str) -> List[dict]:
    resp = _get_table().get_item(Key={"PK": _pk(event_id), "SK": "GUESTS"})
    return (resp.get("Item") or {}).get("guests", [])


def _get_plan(event_id: str) -> Optional[dict]:
    resp = _get_table().get_item(Key={"PK": _pk(event_id), "SK": "PLAN"})
    return resp.get("Item")


def _put_plan(event_id: str, plan: dict):
    item = {
        "PK": _pk(event_id),
        "SK": "PLAN",
        "entity": "plan",
        "event_id": event_id,
        **plan,
        "updated_at": _now_iso(),
    }
    _get_table().put_item(Item=_sanitize_for_ddb(item))
    return item


# -------- solver wiring --------

def _to_solver_models(guests: List[dict], tables: List[dict]):
    g = [Guest(
        guest_id=x["guest_id"],
        name=x["name"],
        group_id=x["group_id"],
        is_elder=bool(x.get("is_elder", False)),
        needs_wheelchair=bool(x.get("needs_wheelchair", False)),
        keep_apart_with=tuple(x.get("keep_apart_with", [])),
    ) for x in guests]
    t = [Table(
        table_id=x["table_id"],
        name=x["name"],
        capacity=int(x["capacity"]),
        is_accessible=bool(x.get("is_accessible", False)),
        is_warm=bool(x.get("is_warm", False)),
    ) for x in tables]
    return g, t


def _plan_public(plan_item: Optional[dict]) -> Optional[dict]:
    if not plan_item:
        return None
    # Return only safe/needed fields
    return {
        "assignment": plan_item.get("assignment", {}),
        "moves": plan_item.get("moves", []),
        "summary": plan_item.get("summary", {}),
        "score": plan_item.get("score", {}),
        "ok": plan_item.get("ok", False),
        "message": plan_item.get("message", ""),
        "blocking_rule": plan_item.get("blocking_rule"),
        "updated_at": plan_item.get("updated_at"),
        "solve_time_ms": plan_item.get("solve_time_ms"),
    }


# -------- route handlers --------

def handle_health(_event):
    return _response(200, {"ok": True, "service": "shaadi-seating-solver"})


def handle_create_event(event):
    payload, err = _parse_body(event)
    if err:
        return _response(400, {"ok": False, "error": err})
    name = (payload or {}).get("name") or "Wedding seating"
    if not isinstance(name, str) or len(name.strip()) < 1 or len(name.strip()) > 120:
        return _response(400, {"ok": False, "error": "Event name must be 1-120 characters."})
    event_id = _new_event_id()
    _put_event_meta(event_id, name.strip())
    _log("INFO", "event_created")
    return _response(201, {"ok": True, "event_id": event_id, "name": name.strip()})


def handle_get_event(event_id: str):
    meta = _get_event(event_id)
    if not meta:
        return _response(404, {"ok": False, "error": "Event not found."})
    tables = _get_tables(event_id)
    guests = _get_guests(event_id)
    plan = _get_plan(event_id)
    return _response(200, {
        "ok": True,
        "event": {
            "event_id": event_id,
            "name": meta.get("name"),
            "created_at": meta.get("created_at"),
            "updated_at": meta.get("updated_at"),
        },
        "tables": tables,
        "guests": guests,
        "plan": _plan_public(plan),
    })


def handle_put_tables(event_id: str, event):
    if not _get_event(event_id):
        return _response(404, {"ok": False, "error": "Event not found."})
    payload, err = _parse_body(event)
    if err:
        return _response(400, {"ok": False, "error": err})
    cleaned, errors = validate_tables_payload(payload or {})
    if errors:
        return _response(400, {"ok": False, "error": "Some table rows need fixing.", "errors": errors})
    _put_tables(event_id, cleaned)
    _log("INFO", "tables_updated", table_count=len(cleaned))
    return _response(200, {"ok": True, "tables": cleaned, "count": len(cleaned)})


def handle_put_guests(event_id: str, event):
    if not _get_event(event_id):
        return _response(404, {"ok": False, "error": "Event not found."})
    payload, err = _parse_body(event)
    if err:
        return _response(400, {"ok": False, "error": err})
    cleaned, errors = validate_guests_payload(payload or {})
    if errors:
        # No guest names in errors
        return _response(400, {"ok": False, "error": "Some guest rows need fixing.", "errors": errors})
    _put_guests(event_id, cleaned)
    _log("INFO", "guests_updated", guest_count=len(cleaned))
    return _response(200, {"ok": True, "guests": cleaned, "count": len(cleaned)})


def handle_add_guest(event_id: str, event):
    if not _get_event(event_id):
        return _response(404, {"ok": False, "error": "Event not found."})
    payload, err = _parse_body(event)
    if err:
        return _response(400, {"ok": False, "error": err})
    # accept single guest or {guests:[...]}
    if "guests" in (payload or {}):
        new_guests_payload = payload
    else:
        new_guests_payload = {"guests": [payload or {}]}
    cleaned_new, errors = validate_guests_payload(new_guests_payload)
    if errors:
        return _response(400, {"ok": False, "error": "Some guest rows need fixing.", "errors": errors})
    existing = _get_guests(event_id)
    existing_ids = {g["guest_id"] for g in existing}
    # also guard within payload
    merged = list(existing)
    for g in cleaned_new:
        if g["guest_id"] in existing_ids:
            return _response(400, {"ok": False, "error": "Guest could not be added.", "errors": [_err(0, "guest_id", f"guest_id '{g['guest_id']}' already exists.")]})
        merged.append(g)
        existing_ids.add(g["guest_id"])
    # revalidate full list for keep-apart refs
    _, full_errors = validate_guests_payload({"guests": merged})
    if full_errors:
        return _response(400, {"ok": False, "error": "Guest could not be added because it conflicts with existing data.", "errors": full_errors})
    _put_guests(event_id, merged)
    _log("INFO", "guest_added", guest_count=len(merged), added=len(cleaned_new))
    return _response(200, {"ok": True, "guests": merged, "count": len(merged), "added": len(cleaned_new)})


def _summarize_plan(result, guests, tables) -> Dict[str, Any]:
    # counts only, no names
    assignment = result.assignment
    table_by_id = {t["table_id"]: t for t in tables}
    guest_by_id = {g["guest_id"]: g for g in guests}
    per_table = {}
    for tid, t in table_by_id.items():
        per_table[tid] = {"table_id": tid, "name": t["name"], "capacity": t["capacity"], "seated": 0, "is_accessible": t.get("is_accessible", False), "is_warm": t.get("is_warm", False)}
    for gid, tid in assignment.items():
        if tid in per_table:
            per_table[tid]["seated"] += 1
    elders_not_warm = 0
    for g in guests:
        if g.get("is_elder"):
            tid = assignment.get(g["guest_id"])
            t = table_by_id.get(tid)
            if not t or not t.get("is_warm"):
                elders_not_warm += 1
    split_groups = 0
    group_tables: Dict[str, set] = {}
    for g in guests:
        tid = assignment.get(g.get("guest_id"))
        if tid:
            group_tables.setdefault(g.get("group_id"), set()).add(tid)
    for tids in group_tables.values():
        if len(tids) > 1:
            split_groups += 1
    return {
        "guest_count": len(guests),
        "table_count": len(tables),
        "seated_count": len(assignment),
        "elders_not_at_warm_table": elders_not_warm,
        "family_groups_split": split_groups,
        "tables": list(per_table.values()),
    }


def handle_solve(event_id: str, event):
    if not _get_event(event_id):
        return _response(404, {"ok": False, "error": "Event not found."})
    payload, err = _parse_body(event)
    if err:
        return _response(400, {"ok": False, "error": err})
    payload = payload or {}
    seed = payload.get("seed", 42)
    if not isinstance(seed, int) or seed < 0 or seed > 2_000_000_000:
        return _response(400, {"ok": False, "error": "seed must be an integer between 0 and 2000000000."})
    compare_from_scratch = payload.get("compare_from_scratch", False)
    if not isinstance(compare_from_scratch, bool):
        return _response(400, {"ok": False, "error": "compare_from_scratch must be true or false."})

    tables = _get_tables(event_id)
    guests = _get_guests(event_id)
    if not tables:
        return _response(400, {"ok": False, "error": "Add tables before seating guests."})
    if not guests:
        return _response(400, {"ok": False, "error": "Add guests before seating."})

    prev_plan = _get_plan(event_id)
    prev_assignment = (prev_plan or {}).get("assignment") if prev_plan and prev_plan.get("ok") else None

    g_models, t_models = _to_solver_models(guests, tables)
    config = SolverConfig()  # single config source
    solve_started = time.perf_counter()
    result = solve_seating(g_models, t_models, config=config, previous_assignment=prev_assignment, seed=seed)
    solve_time_ms = round((time.perf_counter() - solve_started) * 1000, 3)

    plan = {
        "ok": result.ok,
        "assignment": result.assignment,
        "moves": [
            {
                "guest_id": m.guest_id,
                "guest_name": m.guest_name,
                "from_table": m.from_table,
                "to_table": m.to_table,
                "reason": m.reason,
            } for m in result.moves
        ],
        "violations": [{"rule": v.rule, "message": v.message, "details": v.details} for v in result.violations],
        "blocking_rule": result.blocking_rule,
        "message": result.message,
        "score": {
            "total": result.score.total,
            "family_together_penalty": result.score.family_together_penalty,
            "elders_warm_penalty": result.score.elders_warm_penalty,
            "tables_split_penalty": result.score.tables_split_penalty,
            "move_penalty": result.score.move_penalty,
        },
        "summary": _summarize_plan(result, guests, tables),
        "seed": seed,
        "iterations_run": result.iterations_run,
        "solve_time_ms": solve_time_ms,
    }
    # Store plan (including assignment/moves) so the event owner can view it; no names logged.
    _put_plan(event_id, plan)
    _log("INFO", "solve_completed", ok=result.ok, guest_count=len(guests), table_count=len(tables), move_count=len(result.moves), blocking_rule=result.blocking_rule)

    status = 200 if result.ok else 409
    response = {
        "ok": result.ok,
        "plan": _plan_public({**plan, "updated_at": _now_iso()}),
        "violations": plan["violations"],
    }
    if compare_from_scratch and result.ok and prev_assignment:
        scratch_started = time.perf_counter()
        scratch = solve_seating(g_models, t_models, config=config, seed=seed)
        scratch_time_ms = round((time.perf_counter() - scratch_started) * 1000, 3)
        moved_from_scratch = sum(
            1
            for guest_id, old_table in prev_assignment.items()
            if guest_id in scratch.assignment and scratch.assignment[guest_id] != old_table
        )
        response["comparison"] = {
            "guests_moved_from_scratch": moved_from_scratch,
            "scratch_solve_time_ms": scratch_time_ms,
        }
    return _response(status, response)


# -------- router --------

def handler(event, context):
    try:
        method = (event.get("requestContext", {}).get("http", {}).get("method") or event.get("httpMethod") or "GET").upper()
        path = event.get("rawPath") or event.get("path") or "/"
        path_params = event.get("pathParameters") or {}

        # normalize trailing slash
        if path != "/" and path.endswith("/"):
            path = path[:-1]

        if method == "GET" and path == "/health":
            return handle_health(event)

        if method == "POST" and path == "/events":
            return handle_create_event(event)

        # /events/{eventId}...
        event_id = path_params.get("eventId")
        if path.startswith("/events/") and not event_id:
            # fallback parse
            parts = path.strip("/").split("/")
            if len(parts) >= 2:
                event_id = parts[1]

        if not event_id:
            return _response(404, {"ok": False, "error": "Not found."})

        # basic event_id sanity (unguessable but also constrain charset/length)
        if not isinstance(event_id, str) or len(event_id) < 8 or len(event_id) > 128 or not all(c.isalnum() or c in "-_" for c in event_id):
            return _response(400, {"ok": False, "error": "Invalid event id."})

        if method == "GET" and path == f"/events/{event_id}":
            return handle_get_event(event_id)
        if method == "PUT" and path == f"/events/{event_id}/tables":
            return handle_put_tables(event_id, event)
        if method == "PUT" and path == f"/events/{event_id}/guests":
            return handle_put_guests(event_id, event)
        if method == "POST" and path == f"/events/{event_id}/guests":
            return handle_add_guest(event_id, event)
        if method == "POST" and path == f"/events/{event_id}/solve":
            return handle_solve(event_id, event)

        if method == "OPTIONS":
            return _response(200, {"ok": True})

        return _response(404, {"ok": False, "error": "Not found."})
    except Exception as e:
        # Do not leak internals/PII
        _log("ERROR", "unhandled_error", error_type=type(e).__name__)
        return _response(500, {"ok": False, "error": "Something went wrong. Please try again."})
