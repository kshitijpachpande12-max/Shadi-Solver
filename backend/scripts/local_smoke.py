from __future__ import annotations

import json
import os
import copy

# Local smoke test for handler flow (no AWS). Uses an in-memory fake DynamoDB table.
os.environ.setdefault("TABLE_NAME", "local-test")

import src.handler as h

STORE = {}

class FakeTable:
    def put_item(self, Item):
        STORE[(Item["PK"], Item["SK"])] = copy.deepcopy(Item)
    def get_item(self, Key):
        item = STORE.get((Key["PK"], Key["SK"]))
        return {"Item": copy.deepcopy(item)} if item else {}

h._table = FakeTable()
h._dynamodb = object()

def call(method, path, body=None, path_params=None):
    event = {
        "requestContext": {"http": {"method": method}},
        "rawPath": path,
        "pathParameters": path_params or {},
        "body": json.dumps(body) if body is not None else None,
        "isBase64Encoded": False,
    }
    resp = h.handler(event, None)
    return resp["statusCode"], json.loads(resp["body"])

# health
status, body = call("GET", "/health")
assert status == 200 and body["ok"]

# create event
status, body = call("POST", "/events", {"name": "Test Wedding"})
assert status == 201
event_id = body["event_id"]
print("event_id(created):", len(event_id), "chars")

# put tables
status, body = call("PUT", f"/events/{event_id}/tables", {"tables": [
    {"table_id": "t1", "name": "Table 1", "capacity": 4, "is_accessible": True, "is_warm": True},
    {"table_id": "t2", "name": "Table 2", "capacity": 4, "is_accessible": False, "is_warm": False},
]})
assert status == 200, body

# put guests (sample names, not real data)
status, body = call("PUT", f"/events/{event_id}/guests", {"guests": [
    {"guest_id": "g1", "name": "Asha Sample", "group_id": "fam1", "is_elder": True, "needs_wheelchair": False, "keep_apart_with": []},
    {"guest_id": "g2", "name": "Ravi Sample", "group_id": "fam1", "is_elder": False, "needs_wheelchair": False, "keep_apart_with": []},
    {"guest_id": "g3", "name": "Meera Sample", "group_id": "fam2", "is_elder": False, "needs_wheelchair": True, "keep_apart_with": []},
    {"guest_id": "g4", "name": "Kabir Sample", "group_id": "fam2", "is_elder": False, "needs_wheelchair": False, "keep_apart_with": ["g5"]},
    {"guest_id": "g5", "name": "Zoya Sample", "group_id": "fam3", "is_elder": False, "needs_wheelchair": False, "keep_apart_with": ["g4"]},
]})
assert status == 200, body

# solve
status, body = call("POST", f"/events/{event_id}/solve", {"seed": 42}, )
assert status == 200, body
plan = body["plan"]
print("solve ok:", plan["ok"])
print("moves:", len(plan["moves"]))
print("hard_violations:", len(body.get("violations", [])))

# add late RSVP
status, body = call("POST", f"/events/{event_id}/guests", {"guest_id": "g6", "name": "Late Sample", "group_id": "fam1", "is_elder": False, "needs_wheelchair": False, "keep_apart_with": []})
assert status == 200, body

# re-solve
status, body = call("POST", f"/events/{event_id}/solve", {"seed": 42})
assert status == 200
plan2 = body["plan"]
print("re-solve ok:", plan2["ok"])
print("re-solve moves:", len(plan2["moves"]))
for m in plan2["moves"]:
    print(f"  move: {m['guest_name']}: {m['from_table']} to {m['to_table']} ({m['reason']})")

# get event
status, body = call("GET", f"/events/{event_id}", None, {"eventId": event_id})
assert status == 200
assert body["event"]["event_id"] == event_id
print("get event guests:", len(body["guests"]))
print("SMOKE OK")
