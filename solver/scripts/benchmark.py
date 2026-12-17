from __future__ import annotations

import json
import statistics
import time
from dataclasses import asdict
from typing import Dict, List

from shaadi_solver.sample_data import generate_sample_wedding, generate_late_rsvp
from shaadi_solver.solver import solve_seating
from shaadi_solver.constraints import check_hard_constraints, score_assignment
from shaadi_solver.models import SolverConfig


def count_family_splits(assignment: Dict[str, str], guests) -> int:
    group_tables: Dict[str, set] = {}
    for g in guests:
        tid = assignment.get(g.guest_id)
        if tid:
            group_tables.setdefault(g.group_id, set()).add(tid)
    return sum(1 for tids in group_tables.values() if len(tids) > 1)


def count_elders_not_warm(assignment: Dict[str, str], guests, tables) -> int:
    table_by_id = {t.table_id: t for t in tables}
    n = 0
    for g in guests:
        if not g.is_elder:
            continue
        t = table_by_id.get(assignment.get(g.guest_id))
        if not t or not t.is_warm:
            n += 1
    return n


def count_wheelchair_violations(assignment, guests, tables) -> int:
    table_by_id = {t.table_id: t for t in tables}
    n = 0
    for g in guests:
        if g.needs_wheelchair:
            t = table_by_id.get(assignment.get(g.guest_id))
            if not t or not t.is_accessible:
                n += 1
    return n


def count_keep_apart_violations(assignment, guests) -> int:
    # count violating pairs
    table_members: Dict[str, set] = {}
    for gid, tid in assignment.items():
        table_members.setdefault(tid, set()).add(gid)
    n = 0
    for members in table_members.values():
        for g in guests:
            if g.guest_id not in members:
                continue
            for other in g.keep_apart_with:
                if other in members and g.guest_id < other:
                    n += 1
    return n


def summarize(label: str, result, guests, tables, elapsed_s: float, prev_assignment=None) -> Dict:
    hard = check_hard_constraints(result.assignment, guests, tables)
    return {
        "label": label,
        "ok": result.ok,
        "solve_time_seconds": round(elapsed_s, 4),
        "iterations_run": result.iterations_run,
        "hard_rules_broken": len(hard),
        "hard_rule_details": [v.rule for v in hard],
        "capacity_overflow_tables": sum(1 for v in hard if v.rule == "capacity"),
        "wheelchair_misplacements": count_wheelchair_violations(result.assignment, guests, tables),
        "keep_apart_violations": count_keep_apart_violations(result.assignment, guests),
        "family_groups_split": count_family_splits(result.assignment, guests),
        "elders_not_at_warm_table": count_elders_not_warm(result.assignment, guests, tables),
        "total_seated": len(result.assignment),
        "guests_total": len(guests),
        "score_total": round(result.score.total, 3),
        "score_breakdown": {
            "family_together_penalty": round(result.score.family_together_penalty, 3),
            "elders_warm_penalty": round(result.score.elders_warm_penalty, 3),
            "tables_split_penalty": round(result.score.tables_split_penalty, 3),
            "move_penalty": round(result.score.move_penalty, 3),
        },
        "guests_moved_vs_previous": len(result.moves),
        "message": result.message,
    }


def run_benchmark():
    # Labelled sample data (synthetic). No real guest data.
    guests, tables = generate_sample_wedding(guest_count=400, seed=42)
    config = SolverConfig()  # default weights/annealing knobs
    seed = 42

    # Initial solve
    t0 = time.perf_counter()
    initial = solve_seating(guests, tables, config=config, seed=seed)
    t1 = time.perf_counter()
    initial_summary = summarize("initial_solve_400_sample_guests", initial, guests, tables, t1 - t0)

    # Late RSVPs (sample) -> re-solve (with move penalty) vs solve from scratch
    late = generate_late_rsvp(guests, seed=99, count=6)
    guests2 = guests + late

    t0 = time.perf_counter()
    resolved = solve_seating(guests2, tables, config=config, previous_assignment=initial.assignment, seed=seed)
    t1 = time.perf_counter()
    resolve_summary = summarize("re_solve_after_late_rsvps_with_move_penalty", resolved, guests2, tables, t1 - t0, prev_assignment=initial.assignment)

    t0 = time.perf_counter()
    scratch = solve_seating(guests2, tables, config=config, previous_assignment=None, seed=seed)
    t1 = time.perf_counter()
    scratch_summary = summarize("from_scratch_after_late_rsvps", scratch, guests2, tables, t1 - t0)

    # How many guests would move if we used the from-scratch plan instead (vs the original plan)
    # Compare scratch assignment to initial assignment for original guests.
    moved_if_scratch = 0
    for g in guests:
        old = initial.assignment.get(g.guest_id)
        new = scratch.assignment.get(g.guest_id)
        if old and new and old != new:
            moved_if_scratch += 1
    scratch_summary["guests_moved_vs_original_plan"] = moved_if_scratch
    resolve_summary["guests_moved_vs_original_plan"] = len(resolved.moves)

    # A few reproducibility timings
    times = []
    for s in [1, 2, 3]:
        t0 = time.perf_counter()
        solve_seating(guests, tables, config=config, seed=s)
        times.append(time.perf_counter() - t0)

    report = {
        "note": "SYNTHETIC SAMPLE DATA ONLY (400 guests). Not real guest data. Results are from this run; not a claim of optimality.",
        "config": asdict(config),
        "seed": seed,
        "initial": initial_summary,
        "re_solve_with_move_penalty": resolve_summary,
        "from_scratch_after_late_rsvps": scratch_summary,
        "comparison": {
            "late_rsvps_added": len(late),
            "moved_guests_re_solve": resolve_summary["guests_moved_vs_original_plan"],
            "moved_guests_from_scratch": scratch_summary["guests_moved_vs_original_plan"],
            "re_solve_moves_fewer_or_equal": resolve_summary["guests_moved_vs_original_plan"] <= scratch_summary["guests_moved_vs_original_plan"],
        },
        "timing_samples_seconds": [round(x, 4) for x in times],
        "timing_median_seconds": round(statistics.median(times), 4),
    }
    return report


if __name__ == "__main__":
    report = run_benchmark()
    print(json.dumps(report, indent=2))
