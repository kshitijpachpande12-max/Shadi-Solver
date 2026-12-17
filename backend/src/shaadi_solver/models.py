from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, List, Optional, Set, Tuple


@dataclass(frozen=True)
class Guest:
    guest_id: str
    name: str  # display only; do not log
    group_id: str  # family/group
    is_elder: bool = False
    needs_wheelchair: bool = False
    keep_apart_with: Tuple[str, ...] = ()  # guest_ids


@dataclass(frozen=True)
class Table:
    table_id: str
    name: str
    capacity: int
    is_accessible: bool = False
    is_warm: bool = False  # warm/near heat; not draughty


@dataclass
class SolverConfig:
    """Weights for soft constraints and annealing knobs. Keep in one place."""
    # Soft constraint weights (higher = more important)
    weight_family_together: float = 10.0
    weight_elders_warm: float = 8.0
    weight_fewest_tables_split: float = 6.0
    # Re-seating penalty per guest moved (applied on top of soft score)
    weight_move_penalty: float = 12.0

    # Simulated annealing
    initial_temperature: float = 50.0
    cooling_rate: float = 0.995
    iterations: int = 20000
    # When to stop early if no improvement
    stall_iterations: int = 4000


@dataclass
class HardConstraintViolation:
    rule: str
    message: str
    details: Dict[str, str] = field(default_factory=dict)


@dataclass
class ScoreBreakdown:
    family_together_penalty: float = 0.0
    elders_warm_penalty: float = 0.0
    tables_split_penalty: float = 0.0
    move_penalty: float = 0.0
    total: float = 0.0


@dataclass
class Move:
    guest_id: str
    guest_name: str
    from_table: str
    to_table: str
    reason: str


@dataclass
class SolveResult:
    ok: bool
    assignment: Dict[str, str]  # guest_id -> table_id
    score: ScoreBreakdown
    violations: List[HardConstraintViolation]
    moves: List[Move]
    blocking_rule: Optional[str] = None
    message: str = ""
    seed: Optional[int] = None
    iterations_run: int = 0
