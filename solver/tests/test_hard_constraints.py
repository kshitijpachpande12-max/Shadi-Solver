from __future__ import annotations

from shaadi_solver.models import Guest, Table, SolverConfig
from shaadi_solver.solver import solve_seating
from shaadi_solver.constraints import check_hard_constraints


def make_tables():
    return [
        Table(table_id="t1", name="Table 1", capacity=2, is_accessible=True, is_warm=True),
        Table(table_id="t2", name="Table 2", capacity=2, is_accessible=False, is_warm=False),
    ]


def test_capacity_hard_constraint_blocks_overfill():
    tables = [Table(table_id="t1", name="Table 1", capacity=1, is_accessible=True, is_warm=True)]
    guests = [
        Guest(guest_id="g1", name="A A", group_id="fam1"),
        Guest(guest_id="g2", name="B B", group_id="fam1"),
    ]
    result = solve_seating(guests, tables, seed=1)
    assert result.ok is False
    assert result.blocking_rule == "capacity"
    assert any(v.rule == "capacity" for v in result.violations)


def test_wheelchair_guest_must_be_at_accessible_table():
    tables = make_tables()
    guests = [
        Guest(guest_id="g1", name="A A", group_id="fam1", needs_wheelchair=True),
        Guest(guest_id="g2", name="B B", group_id="fam1"),
        Guest(guest_id="g3", name="C C", group_id="fam2"),
    ]
    result = solve_seating(guests, tables, seed=2)
    assert result.ok is True
    # independent check
    violations = check_hard_constraints(result.assignment, guests, tables)
    assert violations == []
    # wheelchair guest placed at t1 (only accessible)
    assert result.assignment["g1"] == "t1"


def test_keep_apart_pair_not_same_table():
    tables = make_tables()
    guests = [
        Guest(guest_id="g1", name="A A", group_id="fam1", keep_apart_with=("g2",)),
        Guest(guest_id="g2", name="B B", group_id="fam2", keep_apart_with=("g1",)),
        Guest(guest_id="g3", name="C C", group_id="fam1"),
        Guest(guest_id="g4", name="D D", group_id="fam2"),
    ]
    result = solve_seating(guests, tables, seed=3)
    assert result.ok is True
    assert result.assignment["g1"] != result.assignment["g2"]
    assert check_hard_constraints(result.assignment, guests, tables) == []


def test_no_plan_when_keep_apart_impossible():
    # two guests must be apart but only one table exists
    tables = [Table(table_id="t1", name="Table 1", capacity=2, is_accessible=True, is_warm=True)]
    guests = [
        Guest(guest_id="g1", name="A A", group_id="fam1", keep_apart_with=("g2",)),
        Guest(guest_id="g2", name="B B", group_id="fam2", keep_apart_with=("g1",)),
    ]
    result = solve_seating(guests, tables, seed=4)
    assert result.ok is False
    assert result.blocking_rule == "keep_apart"
    assert "keep apart" in result.message.lower() or "hard rules" in result.message.lower()


def test_not_enough_accessible_seats_blocks():
    tables = [Table(table_id="t1", name="Table 1", capacity=4, is_accessible=False, is_warm=True)]
    guests = [
        Guest(guest_id="g1", name="A A", group_id="fam1", needs_wheelchair=True),
        Guest(guest_id="g2", name="B B", group_id="fam1"),
    ]
    result = solve_seating(guests, tables, seed=5)
    assert result.ok is False
    assert result.blocking_rule == "accessibility"
