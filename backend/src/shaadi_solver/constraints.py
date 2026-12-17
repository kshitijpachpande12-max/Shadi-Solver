from __future__ import annotations

from collections import defaultdict
from typing import Dict, Iterable, List, Tuple

from .models import Guest, HardConstraintViolation, Move, ScoreBreakdown, SolverConfig, Table


def build_indexes(guests: List[Guest], tables: List[Table]):
    guest_by_id = {g.guest_id: g for g in guests}
    table_by_id = {t.table_id: t for t in tables}
    return guest_by_id, table_by_id


def validate_inputs(guests: List[Guest], tables: List[Table]) -> List[HardConstraintViolation]:
    violations: List[HardConstraintViolation] = []
    guest_ids = [g.guest_id for g in guests]
    table_ids = [t.table_id for t in tables]

    if len(set(guest_ids)) != len(guest_ids):
        violations.append(HardConstraintViolation("input", "Duplicate guest IDs found."))
    if len(set(table_ids)) != len(table_ids):
        violations.append(HardConstraintViolation("input", "Duplicate table IDs found."))

    guest_id_set = set(guest_ids)
    for g in guests:
        for other in g.keep_apart_with:
            if other not in guest_id_set:
                violations.append(HardConstraintViolation(
                    "input",
                    "A keep-apart rule refers to a guest that is not in the guest list.",
                    {"guest_id": g.guest_id, "missing_guest_id": other},
                ))
        if not g.group_id:
            violations.append(HardConstraintViolation(
                "input",
                "Every guest must belong to a group/family.",
                {"guest_id": g.guest_id},
            ))
    for t in tables:
        if t.capacity < 1:
            violations.append(HardConstraintViolation(
                "input",
                "Table capacity must be at least 1.",
                {"table_id": t.table_id},
            ))
    return violations


def check_hard_constraints(
    assignment: Dict[str, str],
    guests: List[Guest],
    tables: List[Table],
) -> List[HardConstraintViolation]:
    """Independent hard-constraint check. Run after any solve/re-solve."""
    guest_by_id, table_by_id = build_indexes(guests, tables)
    violations: List[HardConstraintViolation] = []

    # assigned table exists
    for gid, tid in assignment.items():
        if gid not in guest_by_id:
            violations.append(HardConstraintViolation("input", "Assignment contains unknown guest.", {"guest_id": gid}))
        if tid not in table_by_id:
            violations.append(HardConstraintViolation("input", "Assignment contains unknown table.", {"guest_id": gid, "table_id": tid}))

    # capacity
    counts: Dict[str, int] = defaultdict(int)
    for gid, tid in assignment.items():
        if tid in table_by_id:
            counts[tid] += 1
    for tid, count in counts.items():
        t = table_by_id.get(tid)
        if t and count > t.capacity:
            violations.append(HardConstraintViolation(
                "capacity",
                f"Table '{t.name}' is over capacity ({count}/{t.capacity}).",
                {"table_id": tid, "count": str(count), "capacity": str(t.capacity)},
            ))

    # wheelchair accessibility
    for gid, tid in assignment.items():
        g = guest_by_id.get(gid)
        t = table_by_id.get(tid)
        if not g or not t:
            continue
        if g.needs_wheelchair and not t.is_accessible:
            violations.append(HardConstraintViolation(
                "accessibility",
                f"Guest requiring wheelchair access is seated at a non-accessible table ('{t.name}').",
                {"guest_id": gid, "table_id": tid},
            ))

    # keep apart
    # build table -> guest ids
    table_members: Dict[str, List[str]] = defaultdict(list)
    for gid, tid in assignment.items():
        table_members[tid].append(gid)
    for tid, members in table_members.items():
        member_set = set(members)
        t = table_by_id.get(tid)
        for gid in members:
            g = guest_by_id.get(gid)
            if not g:
                continue
            for other in g.keep_apart_with:
                if other in member_set and other != gid:
                    # report once per pair in deterministic order
                    if gid < other:
                        violations.append(HardConstraintViolation(
                            "keep_apart",
                            f"Two guests who must be kept apart are seated together at '{t.name if t else tid}'.",
                            {"guest_a": gid, "guest_b": other, "table_id": tid},
                        ))
    return violations


def score_assignment(
    assignment: Dict[str, str],
    guests: List[Guest],
    tables: List[Table],
    config: SolverConfig,
    previous_assignment: Dict[str, str] | None = None,
) -> ScoreBreakdown:
    """Lower is better. Hard constraints are checked separately."""
    guest_by_id, table_by_id = build_indexes(guests, tables)
    prev = previous_assignment or {}
    breakdown = ScoreBreakdown()

    # family together: penalty per group that is spread across tables (number of extra tables used)
    group_tables: Dict[str, set] = defaultdict(set)
    for g in guests:
        tid = assignment.get(g.guest_id)
        if tid:
            group_tables[g.group_id].add(tid)
    family_penalty = 0.0
    for _group, tids in group_tables.items():
        if len(tids) > 1:
            family_penalty += (len(tids) - 1)
    breakdown.family_together_penalty = family_penalty * config.weight_family_together

    # elders at warm tables: penalty per elder not at a warm table
    elders_penalty = 0.0
    for g in guests:
        if not g.is_elder:
            continue
        tid = assignment.get(g.guest_id)
        t = table_by_id.get(tid) if tid else None
        if not t or not t.is_warm:
            elders_penalty += 1
    breakdown.elders_warm_penalty = elders_penalty * config.weight_elders_warm

    # fewest tables split: penalize total number of split groups (distinct from spread amount)
    # also add a small penalty for number of tables used overall to prefer compact seating
    split_groups = sum(1 for tids in group_tables.values() if len(tids) > 1)
    used_tables = {tid for tid in assignment.values() if tid in table_by_id}
    breakdown.tables_split_penalty = (split_groups * 1.0 + max(0, len(used_tables) - 1) * 0.05) * config.weight_fewest_tables_split

    # move penalty on re-solve
    move_penalty = 0.0
    if prev:
        for g in guests:
            old = prev.get(g.guest_id)
            new = assignment.get(g.guest_id)
            if old and new and old != new:
                move_penalty += 1
    breakdown.move_penalty = move_penalty * config.weight_move_penalty

    breakdown.total = (
        breakdown.family_together_penalty
        + breakdown.elders_warm_penalty
        + breakdown.tables_split_penalty
        + breakdown.move_penalty
    )
    return breakdown


def describe_reason(
    guest: Guest,
    from_table: Table | None,
    to_table: Table | None,
    prev_assignment: Dict[str, str],
    assignment: Dict[str, str],
    guests: List[Guest],
    tables: List[Table],
) -> str:
    """Human-readable reason for a move. Uses only non-sensitive structural info."""
    reasons: List[str] = []
    _, table_by_id = build_indexes(guests, tables)
    if guest.needs_wheelchair and to_table and to_table.is_accessible:
        if not from_table or not from_table.is_accessible:
            reasons.append("needs an accessible table")
    if guest.is_elder and to_table and to_table.is_warm:
        if not from_table or not from_table.is_warm:
            reasons.append("seated at a warmer table")
    # family cohesion: moved to be with more of group
    group_members = [g for g in guests if g.group_id == guest.group_id and g.guest_id != guest.guest_id]
    if group_members and to_table:
        same_table_before = sum(1 for g in group_members if prev_assignment.get(g.guest_id) == prev_assignment.get(guest.guest_id))
        same_table_after = sum(1 for g in group_members if assignment.get(g.guest_id) == assignment.get(guest.guest_id))
        if same_table_after > same_table_before:
            reasons.append("seated closer to family")
    # keep apart (should not appear as a move reason in a valid plan, but be honest)
    for other_id in guest.keep_apart_with:
        if prev_assignment.get(other_id) == prev_assignment.get(guest.guest_id) and assignment.get(other_id) != assignment.get(guest.guest_id):
            reasons.append("kept apart as requested")
            break
    # capacity/space
    if to_table and from_table and to_table.table_id != from_table.table_id:
        # generic fallback
        pass
    if not reasons:
        reasons.append("to make room for seating changes")
    # dedupe while preserving order
    seen = set()
    out = []
    for r in reasons:
        if r not in seen:
            out.append(r)
            seen.add(r)
    return "; ".join(out)


def diff_moves(
    prev_assignment: Dict[str, str],
    new_assignment: Dict[str, str],
    guests: List[Guest],
    tables: List[Table],
) -> List[Move]:
    guest_by_id, table_by_id = build_indexes(guests, tables)
    moves: List[Move] = []
    for g in guests:
        old = prev_assignment.get(g.guest_id)
        new = new_assignment.get(g.guest_id)
        if old and new and old != new:
            from_t = table_by_id.get(old)
            to_t = table_by_id.get(new)
            reason = describe_reason(g, from_t, to_t, prev_assignment, new_assignment, guests, tables)
            moves.append(Move(
                guest_id=g.guest_id,
                guest_name=g.name,
                from_table=from_t.name if from_t else old,
                to_table=to_t.name if to_t else new,
                reason=reason,
            ))
    # stable ordering for display
    moves.sort(key=lambda m: (m.from_table, m.to_table, m.guest_name.lower()))
    return moves
