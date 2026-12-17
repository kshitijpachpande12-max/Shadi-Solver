from __future__ import annotations

import random
from typing import List, Tuple

from shaadi_solver.models import Guest, Table


FIRST_NAMES = [
    "Aarav", "Vivaan", "Aditya", "Vihaan", "Arjun", "Sai", "Reyansh", "Muhammad", "Krishna", "Ishaan",
    "Aanya", "Diya", "Myra", "Anaya", "Sara", "Ira", "Aadhya", "Kiara", "Meera", "Riya",
    "Kabir", "Rohan", "Neha", "Pooja", "Amit", "Sunita", "Vikram", "Nisha", "Rahul", "Priya",
    "Sanjay", "Kavita", "Manish", "Anita", "Deepak", "Seema", "Raj", "Lakshmi", "Harish", "Geeta",
]
LAST_NAMES = [
    "Sharma", "Verma", "Gupta", "Singh", "Patel", "Kumar", "Reddy", "Iyer", "Nair", "Das",
    "Mehta", "Joshi", "Kapoor", "Malhotra", "Bose", "Chopra", "Jain", "Agarwal", "Bhat", "Rao",
]


def generate_sample_wedding(guest_count: int = 400, seed: int = 42) -> Tuple[List[Guest], List[Table]]:
    """
    Generate a labelled sample wedding dataset.
    This is synthetic sample data for demo/testing only, not real guest data.
    """
    rng = random.Random(seed)

    # Tables: mix of sizes; some warm, some accessible. Total capacity covers guests.
    tables: List[Table] = []
    # 40 tables of 10, 2 head tables of 10 (total 420). Mark a subset accessible/warm.
    table_specs = []
    for i in range(1, 43):
        table_specs.append({"name": f"Table {i}", "capacity": 10})
    # A few smaller tables
    table_specs[10]["capacity"] = 8
    table_specs[11]["capacity"] = 8
    table_specs[20]["capacity"] = 12
    table_specs[21]["capacity"] = 12

    for i, spec in enumerate(table_specs, start=1):
        tables.append(Table(
            table_id=f"t{i}",
            name=spec["name"],
            capacity=spec["capacity"],
            is_accessible=(i % 7 == 0),  # every 7th table accessible
            is_warm=(i % 3 != 0),        # most tables warm, some draughty
        ))

    # Guests in family groups of 2-8
    guests: List[Guest] = []
    remaining = guest_count
    group_index = 1
    while remaining > 0:
        size = min(remaining, rng.randint(2, 8))
        group_id = f"g{group_index}"
        family_name = rng.choice(LAST_NAMES)
        for j in range(size):
            idx = len(guests) + 1
            first = rng.choice(FIRST_NAMES)
            is_elder = rng.random() < 0.18
            needs_wheelchair = rng.random() < 0.03
            guests.append(Guest(
                guest_id=f"guest_{idx}",
                name=f"{first} {family_name}",  # sample name
                group_id=group_id,
                is_elder=is_elder,
                needs_wheelchair=needs_wheelchair,
                keep_apart_with=(),
            ))
        remaining -= size
        group_index += 1

    # Add a few keep-apart pairs (realistic family friction), ensuring not same group
    # Pick pairs from different groups.
    attempts = 0
    pairs_added = 0
    while pairs_added < 8 and attempts < 200:
        attempts += 1
        a, b = rng.sample(guests, 2)
        if a.group_id == b.group_id:
            continue
        if b.guest_id in a.keep_apart_with or a.guest_id in b.keep_apart_with:
            continue
        # replace with updated tuples
        guests = [
            (Guest(**{**g.__dict__, "keep_apart_with": g.keep_apart_with + (b.guest_id,)}) if g.guest_id == a.guest_id else
             Guest(**{**g.__dict__, "keep_apart_with": g.keep_apart_with + (a.guest_id,)}) if g.guest_id == b.guest_id else g)
            for g in guests
        ]
        # refresh local refs
        guests_by_id = {g.guest_id: g for g in guests}
        a = guests_by_id[a.guest_id]
        b = guests_by_id[b.guest_id]
        pairs_added += 1

    # Ensure we have at least some wheelchair users and elders in sample
    # (probabilistic above should already create them; this is just defensive)
    guests_by_id = {g.guest_id: g for g in guests}
    if not any(g.needs_wheelchair for g in guests):
        g = guests[0]
        guests[0] = Guest(**{**g.__dict__, "needs_wheelchair": True})
    if sum(1 for g in guests if g.is_elder) < 10:
        for i in range(min(10, len(guests))):
            g = guests[i]
            if not g.is_elder:
                guests[i] = Guest(**{**g.__dict__, "is_elder": True})

    # Rebuild keep-apart references are already baked in; return
    return guests, tables


def generate_late_rsvp(guests: List[Guest], seed: int = 99, count: int = 6) -> List[Guest]:
    """Generate a few late RSVP guests (sample data) to append."""
    rng = random.Random(seed)
    existing_ids = {g.guest_id for g in guests}
    max_n = max(int(g.guest_id.split("_")[1]) for g in guests if g.guest_id.startswith("guest_"))
    # put them into a new family group and also into an existing group
    new_guests: List[Guest] = []
    existing_groups = sorted({g.group_id for g in guests})
    for i in range(count):
        n = max_n + i + 1
        family_name = rng.choice(LAST_NAMES)
        first = rng.choice(FIRST_NAMES)
        # first half join existing groups, rest form a late family
        group_id = rng.choice(existing_groups) if i < count // 2 else f"g_late_{seed}"
        new_guests.append(Guest(
            guest_id=f"guest_{n}",
            name=f"{first} {family_name}",
            group_id=group_id,
            is_elder=(i == 0),
            needs_wheelchair=(i == 1),
            keep_apart_with=(),
        ))
    return new_guests
