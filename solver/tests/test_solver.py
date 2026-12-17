from __future__ import annotations

from shaadi_solver.models import Guest, Table, SolverConfig
from shaadi_solver.solver import solve_seating
from shaadi_solver.sample_data import generate_sample_wedding, generate_late_rsvp


def test_reproducible_with_same_seed():
    guests, tables = generate_sample_wedding(guest_count=80, seed=42)
    config = SolverConfig(iterations=2000, stall_iterations=500)
    r1 = solve_seating(guests, tables, config=config, seed=123)
    r2 = solve_seating(guests, tables, config=config, seed=123)
    assert r1.ok and r2.ok
    assert r1.assignment == r2.assignment
    assert r1.score.total == r2.score.total


def test_different_seed_can_differ_but_still_valid():
    guests, tables = generate_sample_wedding(guest_count=80, seed=42)
    config = SolverConfig(iterations=1500, stall_iterations=400)
    r1 = solve_seating(guests, tables, config=config, seed=1)
    r2 = solve_seating(guests, tables, config=config, seed=2)
    assert r1.ok and r2.ok
    # both valid; assignments may or may not differ, but both must have no violations
    assert r1.violations == []
    assert r2.violations == []


def test_resolve_reports_moves_and_penalizes_moves():
    guests, tables = generate_sample_wedding(guest_count=60, seed=10)
    config = SolverConfig(iterations=3000, stall_iterations=800, weight_move_penalty=20.0)
    initial = solve_seating(guests, tables, config=config, seed=7)
    assert initial.ok

    # Add late RSVPs
    late = generate_late_rsvp(guests, seed=99, count=4)
    guests2 = guests + late
    resolved = solve_seating(guests2, tables, config=config, previous_assignment=initial.assignment, seed=7)
    assert resolved.ok
    # moves are reported (may be zero in rare case, but structure should exist)
    assert isinstance(resolved.moves, list)
    # every move must reference a known guest
    guest_ids = {g.guest_id for g in guests2}
    for m in resolved.moves:
        assert m.guest_id in guest_ids
        assert m.from_table != m.to_table
        assert m.reason

    # Compare to solving from scratch: re-solve should not move more than scratch diff in most cases.
    # We assert the mechanism works by checking move_penalty is applied when there are moves.
    if resolved.moves:
        assert resolved.score.move_penalty > 0


def test_soft_constraints_improve_over_bad_plan():
    # Craft a case where grouping is clearly possible
    tables = [
        Table(table_id="t1", name="Table 1", capacity=4, is_accessible=True, is_warm=True),
        Table(table_id="t2", name="Table 2", capacity=4, is_accessible=True, is_warm=False),
    ]
    guests = [
        Guest(guest_id="g1", name="A1", group_id="famA", is_elder=True),
        Guest(guest_id="g2", name="A2", group_id="famA"),
        Guest(guest_id="g3", name="A3", group_id="famA"),
        Guest(guest_id="g4", name="B1", group_id="famB"),
        Guest(guest_id="g5", name="B2", group_id="famB"),
        Guest(guest_id="g6", name="B3", group_id="famB"),
    ]
    config = SolverConfig(iterations=4000, stall_iterations=1000)
    result = solve_seating(guests, tables, config=config, seed=42)
    assert result.ok
    # family A should be mostly together and elder should be on warm table (t1)
    fam_a_tables = {result.assignment[g.guest_id] for g in guests if g.group_id == "famA"}
    assert len(fam_a_tables) == 1
    assert result.assignment["g1"] == "t1"  # elder on warm table
