from __future__ import annotations

import math
import random
from collections import defaultdict
from typing import Dict, List, Optional, Tuple

from .constraints import (
    check_hard_constraints,
    diff_moves,
    score_assignment,
    validate_inputs,
)
from .models import Guest, HardConstraintViolation, Move, ScoreBreakdown, SolveResult, SolverConfig, Table


def _table_free_seats(assignment: Dict[str, str], tables: List[Table]) -> Dict[str, int]:
    used = defaultdict(int)
    for tid in assignment.values():
        used[tid] += 1
    return {t.table_id: t.capacity - used.get(t.table_id, 0) for t in tables}


def _can_place(guest: Guest, table: Table, assignment: Dict[str, str], guests_by_id: Dict[str, Guest], tables_by_id: Dict[str, Table]) -> bool:
    # capacity
    free = _table_free_seats(assignment, list(tables_by_id.values()))
    if free.get(table.table_id, 0) <= 0:
        return False
    # accessibility
    if guest.needs_wheelchair and not table.is_accessible:
        return False
    # keep apart
    for other_id, tid in assignment.items():
        if tid != table.table_id:
            continue
        other = guests_by_id.get(other_id)
        if not other:
            continue
        if other_id in guest.keep_apart_with or guest.guest_id in other.keep_apart_with:
            return False
    return True


def greedy_initial_plan(
    guests: List[Guest],
    tables: List[Table],
    rng: random.Random,
    previous_assignment: Optional[Dict[str, str]] = None,
) -> Dict[str, str]:
    """Build a feasible-ish initial assignment. Hard constraints are validated after."""
    guests_by_id = {g.guest_id: g for g in guests}
    tables_by_id = {t.table_id: t for t in tables}
    assignment: Dict[str, str] = {}

    # Sort groups by size desc, but keep within-group order stable/randomized by seed
    groups: Dict[str, List[Guest]] = defaultdict(list)
    for g in guests:
        groups[g.group_id].append(g)
    group_items = list(groups.items())
    rng.shuffle(group_items)
    group_items.sort(key=lambda kv: len(kv[1]), reverse=True)

    # Order tables: accessible/warm first depending on need will be considered per guest
    tables_list = list(tables)

    def table_score_for_guest(g: Guest, t: Table) -> Tuple:
        # Prefer keeping near previous table on re-solve (softly) by scoring earlier
        prev_tid = (previous_assignment or {}).get(g.guest_id)
        prev_bonus = 0 if prev_tid == t.table_id else 1
        warm_penalty = 0 if (g.is_elder and t.is_warm) or (not g.is_elder) else 1
        access_penalty = 0 if (not g.needs_wheelchair or t.is_accessible) else 10
        # prefer tables that already contain same group
        same_group = sum(1 for gid, tid in assignment.items() if tid == t.table_id and guests_by_id[gid].group_id == g.group_id)
        # prefer emptier tables less than partially filled same-group tables
        fill = sum(1 for tid in assignment.values() if tid == t.table_id)
        return (access_penalty, warm_penalty, -same_group, prev_bonus, fill)

    # Place wheelchair users first, then elders, then others (harder constraints first)
    def guest_priority(g: Guest) -> Tuple:
        return (0 if g.needs_wheelchair else 1, 0 if g.is_elder else 1)

    ordered_guests: List[Guest] = []
    for _, members in group_items:
        # within group, prioritize constrained guests
        members_sorted = sorted(members, key=guest_priority)
        ordered_guests.extend(members_sorted)

    # But ensure globally wheelchair/elder first while keeping group clustering by trying group blocks
    # Rebuild: process groups, but within each group constrained first; also sort groups by having constrained members
    group_items.sort(key=lambda kv: (
        0 if any(m.needs_wheelchair for m in kv[1]) else 1,
        0 if any(m.is_elder for m in kv[1]) else 1,
        -len(kv[1]),
    ))
    ordered_guests = []
    for _, members in group_items:
        ordered_guests.extend(sorted(members, key=guest_priority))

    for g in ordered_guests:
        candidates = [t for t in tables_list if _can_place(g, t, assignment, guests_by_id, tables_by_id)]
        if not candidates:
            # allow over-capacity/soft violations as a last resort so annealing can try to repair;
            # hard check will catch if unrepaired.
            candidates = [t for t in tables_list if (not g.needs_wheelchair or t.is_accessible)]
            if not candidates:
                candidates = list(tables_list)
        candidates.sort(key=lambda t: table_score_for_guest(g, t))
        # small randomness among equal best
        best = candidates[0]
        best_score = table_score_for_guest(g, best)
        top = [t for t in candidates if table_score_for_guest(g, t) == best_score]
        chosen = rng.choice(top)
        assignment[g.guest_id] = chosen.table_id

    return assignment


def _random_neighbor(
    assignment: Dict[str, str],
    guests: List[Guest],
    tables: List[Table],
    rng: random.Random,
) -> Dict[str, str]:
    """Move one guest or swap two guests."""
    new_assign = dict(assignment)
    if not guests or not tables:
        return new_assign

    if len(guests) >= 2 and rng.random() < 0.5:
        a, b = rng.sample(guests, 2)
        ta = new_assign.get(a.guest_id)
        tb = new_assign.get(b.guest_id)
        if ta and tb and ta != tb:
            new_assign[a.guest_id] = tb
            new_assign[b.guest_id] = ta
            return new_assign
    # move
    g = rng.choice(guests)
    current = new_assign.get(g.guest_id)
    other_tables = [t.table_id for t in tables if t.table_id != current]
    if other_tables:
        new_assign[g.guest_id] = rng.choice(other_tables)
    return new_assign


def _hard_violation_count(violations: List[HardConstraintViolation]) -> int:
    # weight hard violations heavily so annealing prefers feasible plans
    weights = {"capacity": 10, "accessibility": 20, "keep_apart": 20, "input": 50}
    total = 0
    for v in violations:
        total += weights.get(v.rule, 10)
    return total


def solve_seating(
    guests: List[Guest],
    tables: List[Table],
    config: Optional[SolverConfig] = None,
    previous_assignment: Optional[Dict[str, str]] = None,
    seed: Optional[int] = None,
) -> SolveResult:
    """
    Greedy initial plan + simulated annealing (move/swap). Reproducible with seed.
    Hard constraints are checked independently after solving; never returns ok=True with violations.
    """
    config = config or SolverConfig()
    rng = random.Random(seed)

    input_violations = validate_inputs(guests, tables)
    if input_violations:
        return SolveResult(
            ok=False,
            assignment={},
            score=ScoreBreakdown(),
            violations=input_violations,
            moves=[],
            blocking_rule=input_violations[0].rule,
            message="Could not make a seating plan because the input data has a problem. " + input_violations[0].message,
            seed=seed,
            iterations_run=0,
        )

    # Quick feasibility checks
    total_capacity = sum(t.capacity for t in tables)
    if len(guests) > total_capacity:
        v = HardConstraintViolation(
            "capacity",
            f"Not enough seats: {len(guests)} guests for {total_capacity} seats.",
            {"guests": str(len(guests)), "total_capacity": str(total_capacity)},
        )
        return SolveResult(
            ok=False,
            assignment={},
            score=ScoreBreakdown(),
            violations=[v],
            moves=[],
            blocking_rule="capacity",
            message="No seating plan found. There are more guests than seats. Add seats or another table.",
            seed=seed,
            iterations_run=0,
        )

    wheelchair_guests = [g for g in guests if g.needs_wheelchair]
    accessible_capacity = sum(t.capacity for t in tables if t.is_accessible)
    if len(wheelchair_guests) > accessible_capacity:
        v = HardConstraintViolation(
            "accessibility",
            f"Not enough accessible seats: {len(wheelchair_guests)} guests need wheelchair access but only {accessible_capacity} accessible seats are available.",
            {"wheelchair_guests": str(len(wheelchair_guests)), "accessible_capacity": str(accessible_capacity)},
        )
        return SolveResult(
            ok=False,
            assignment={},
            score=ScoreBreakdown(),
            violations=[v],
            moves=[],
            blocking_rule="accessibility",
            message="No seating plan found. Not enough accessible seats for guests who need wheelchair access. Mark more tables as accessible or add accessible tables.",
            seed=seed,
            iterations_run=0,
        )

    # keep-apart feasibility hint (not a full proof, but catches obvious cases)
    # if a guest is in keep-apart with more people than total tables? not decisive. skip heavy graph coloring.

    current = greedy_initial_plan(guests, tables, rng, previous_assignment)
    current_hard = check_hard_constraints(current, guests, tables)
    current_soft = score_assignment(current, guests, tables, config, previous_assignment)
    current_cost = current_soft.total + _hard_violation_count(current_hard) * 1000

    best = dict(current)
    best_hard = list(current_hard)
    best_soft = current_soft
    best_cost = current_cost

    temperature = config.initial_temperature
    iterations_run = 0
    stall = 0

    for i in range(config.iterations):
        iterations_run = i + 1
        candidate = _random_neighbor(current, guests, tables, rng)
        cand_hard = check_hard_constraints(candidate, guests, tables)
        cand_soft = score_assignment(candidate, guests, tables, config, previous_assignment)
        cand_cost = cand_soft.total + _hard_violation_count(cand_hard) * 1000

        delta = cand_cost - current_cost
        accept = delta <= 0 or (temperature > 1e-9 and rng.random() < math.exp(-delta / max(temperature, 1e-9)))
        if accept:
            current = candidate
            current_hard = cand_hard
            current_soft = cand_soft
            current_cost = cand_cost

        if cand_cost < best_cost:
            best = dict(candidate)
            best_hard = list(cand_hard)
            best_soft = cand_soft
            best_cost = cand_cost
            stall = 0
        else:
            stall += 1

        temperature *= config.cooling_rate
        if stall >= config.stall_iterations:
            break

    # Independent final hard-constraint check (never trust annealing state alone)
    final_hard = check_hard_constraints(best, guests, tables)
    final_soft = score_assignment(best, guests, tables, config, previous_assignment)
    moves = diff_moves(previous_assignment or {}, best, guests, tables) if previous_assignment else []

    if final_hard:
        # Name the likely blocking rule for the user
        rule = final_hard[0].rule
        rule_messages = {
            "capacity": "a table would be over capacity",
            "accessibility": "a guest who needs wheelchair access cannot be placed at an accessible table",
            "keep_apart": "guests who must be kept apart cannot be separated with the current tables",
            "input": "the seating data has a problem",
        }
        likely = rule_messages.get(rule, "the seating rules conflict")
        return SolveResult(
            ok=False,
            assignment=best,
            score=final_soft,
            violations=final_hard,
            moves=[],
            blocking_rule=rule,
            message=f"No seating plan found that satisfies all hard rules. Likely blocking rule: {likely}. Try adding tables/seats, marking more tables accessible, or relaxing a keep-apart rule.",
            seed=seed,
            iterations_run=iterations_run,
        )

    return SolveResult(
        ok=True,
        assignment=best,
        score=final_soft,
        violations=[],
        moves=moves,
        blocking_rule=None,
        message="Seating plan ready. Hard rules were checked and passed.",
        seed=seed,
        iterations_run=iterations_run,
    )
