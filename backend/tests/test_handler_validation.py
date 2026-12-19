from __future__ import annotations

import json
from types import SimpleNamespace
from src.handler import handler


def make_event(method, path, body=None, path_params=None):
    return {
        "requestContext": {"http": {"method": method}},
        "rawPath": path,
        "pathParameters": path_params or {},
        "body": json.dumps(body) if body is not None else None,
        "isBase64Encoded": False,
    }


def test_health_route():
    resp = handler(make_event("GET", "/health"), None)
    assert resp["statusCode"] == 200
    body = json.loads(resp["body"])
    assert body["ok"] is True


def test_validation_tables_row_errors():
    # simulate direct handler validation
    from src.handler import validate_tables_payload
    cleaned, errors = validate_tables_payload({"tables": [
        {"name": "", "capacity": 0, "is_accessible": "yes", "is_warm": True},
    ]})
    assert cleaned is None
    fields = {(e["row"], e["field"]) for e in errors}
    assert (1, "name") in fields
    assert (1, "capacity") in fields
    assert (1, "is_accessible") in fields


def test_validation_guests_row_errors():
    from src.handler import validate_guests_payload
    cleaned, errors = validate_guests_payload({"guests": [
        {"name": "", "group_id": "", "is_elder": "no", "needs_wheelchair": False, "keep_apart_with": "x"},
        {"guest_id": "g1", "name": "A", "group_id": "fam", "is_elder": False, "needs_wheelchair": False, "keep_apart_with": ["missing"]},
    ]})
    assert cleaned is None
    # row 1 has multiple issues
    assert any(e["row"] == 1 and e["field"] == "name" for e in errors)
    assert any(e["row"] == 1 and e["field"] == "keep_apart_with" for e in errors)
    # row 2 unknown keep_apart ref
    assert any(e["row"] == 2 and e["field"] == "keep_apart_with" for e in errors)


def test_local_dynamodb_endpoint_is_used(monkeypatch):
    import src.handler as handler_module

    calls = {}

    class FakeTable:
        pass

    def fake_resource(service, **options):
        calls["service"] = service
        calls["options"] = options
        return SimpleNamespace(Table=lambda name: FakeTable())

    monkeypatch.setattr(handler_module, "boto3", SimpleNamespace(resource=fake_resource))
    monkeypatch.setattr(handler_module, "_table", None)
    monkeypatch.setattr(handler_module, "_dynamodb", None)
    monkeypatch.setenv("TABLE_NAME", "LocalSeating")
    monkeypatch.setenv("DYNAMODB_ENDPOINT", "http://dynamodb-local:8000")

    table = handler_module._get_table()

    assert isinstance(table, FakeTable)
    assert calls["service"] == "dynamodb"
    assert calls["options"] == {
        "endpoint_url": "http://dynamodb-local:8000",
        "region_name": "ap-south-1",
        "aws_access_key_id": "local",
        "aws_secret_access_key": "local",
    }
