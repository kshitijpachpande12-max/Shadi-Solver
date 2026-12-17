// Frontend-only demo solver. Uses the same rule shape as the backend/Lambda solver.
// This is a local demo until the API is deployed.

function groupTables(assignment, guests) {
  const out = new Map();
  guests.forEach((g) => {
    const tid = assignment[g.guest_id];
    if (!tid) return;
    if (!out.has(g.group_id)) out.set(g.group_id, new Set());
    out.get(g.group_id).add(tid);
  });
  return out;
}

export function solveLocal(state, seed = 42) {
  const { guests, tables, plan: previous } = state;
  if (!tables.length) return { ok: false, message: 'Add tables before seating guests.', violations: [], moves: [], assignment: {} };
  if (!guests.length) return { ok: false, message: 'Add guests before seating guests.', violations: [], moves: [], assignment: {} };

  const totalCapacity = tables.reduce((s, t) => s + t.capacity, 0);
  if (guests.length > totalCapacity) {
    return { ok: false, blocking_rule: 'capacity', message: `No seating plan found. ${guests.length} guests need ${guests.length} seats, but tables have ${totalCapacity}.`, violations: [{ rule: 'capacity', message: 'Not enough seats.' }], moves: [], assignment: {} };
  }
  const wheelchair = guests.filter((g) => g.needs_wheelchair);
  const accessibleCapacity = tables.filter((t) => t.is_accessible).reduce((s, t) => s + t.capacity, 0);
  if (wheelchair.length > accessibleCapacity) {
    return { ok: false, blocking_rule: 'accessibility', message: 'No seating plan found. Not enough accessible seats for guests who need wheelchair access.', violations: [{ rule: 'accessibility', message: 'Not enough accessible seats.' }], moves: [], assignment: {} };
  }

  // Deterministic placement: wheelchair first, elders next, keep families/group members near each other.
  const byId = new Map(tables.map((t) => [t.table_id, t]));
  const counts = new Map(tables.map((t) => [t.table_id, 0]));
  const assignment = {};
  const prevAssignment = previous && previous.ok ? previous.assignment || {} : {};
  const guestOrder = [...guests].sort((a, b) => {
    const rank = (g) => (g.needs_wheelchair ? 0 : g.is_elder ? 1 : 2);
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    return String(a.guest_id).localeCompare(String(b.guest_id));
  });

  for (const g of guestOrder) {
    const choices = tables.filter((t) => {
      if (counts.get(t.table_id) >= t.capacity) return false;
      if (g.needs_wheelchair && !t.is_accessible) return false;
      const members = Object.entries(assignment).filter(([, tid]) => tid === t.table_id).map(([gid]) => guests.find((x) => x.guest_id === gid));
      if (members.some((m) => m && (g.keep_apart_with || []).includes(m.guest_id))) return false;
      if (members.some((m) => m && (m.keep_apart_with || []).includes(g.guest_id))) return false;
      return true;
    });
    if (!choices.length) {
      return { ok: false, blocking_rule: 'keep_apart', message: 'No seating plan found. The keep-apart rules and table capacity cannot be satisfied with this table setup.', violations: [{ rule: 'keep_apart', message: 'No table available for this guest.' }], moves: [], assignment: {} };
    }
    const score = (t) => {
      const members = Object.entries(assignment).filter(([, tid]) => tid === t.table_id).map(([gid]) => guests.find((x) => x.guest_id === gid));
      const sameFamily = members.filter((m) => m && m.group_id === g.group_id).length;
      const elderWarm = g.is_elder && t.is_warm ? 1 : 0;
      const keepPrev = prevAssignment[g.guest_id] === t.table_id ? 1 : 0;
      const fill = counts.get(t.table_id);
      return (-sameFamily * 100) + (-elderWarm * 20) + (-keepPrev * 80) + fill;
    };
    choices.sort((a, b) => score(a) - score(b));
    const chosen = choices[0];
    assignment[g.guest_id] = chosen.table_id;
    counts.set(chosen.table_id, counts.get(chosen.table_id) + 1);
  }

  // Independent hard-rule check (same rules as backend).
  const violations = [];
  tables.forEach((t) => {
    const seated = Object.values(assignment).filter((tid) => tid === t.table_id).length;
    if (seated > t.capacity) violations.push({ rule: 'capacity', message: `${t.name} is over capacity.` });
  });
  guests.forEach((g) => {
    const tid = assignment[g.guest_id];
    const t = byId.get(tid);
    if (g.needs_wheelchair && (!t || !t.is_accessible)) violations.push({ rule: 'accessibility', message: 'A guest who needs wheelchair access is not at an accessible table.' });
  });
  Object.entries(assignment).forEach(([gid, tid]) => {
    const g = guests.find((x) => x.guest_id === gid);
    (g?.keep_apart_with || []).forEach((other) => {
      const a = String(gid); const b = String(other);
      if (a < b && assignment[other] === tid) violations.push({ rule: 'keep_apart', message: 'Guests who must be kept apart share a table.' });
    });
  });
  if (violations.length) return { ok: false, violations, assignment, moves: [], message: `No seating plan found that satisfies all hard rules. Likely blocking rule: ${violations[0].rule}.`, blocking_rule: violations[0].rule };

  const moves = [];
  if (previous && previous.ok) {
    guests.forEach((g) => {
      const fromId = previous.assignment?.[g.guest_id];
      const toId = assignment[g.guest_id];
      if (fromId && toId && fromId !== toId) {
        const from = byId.get(fromId); const to = byId.get(toId);
        const reasons = [];
        if (g.needs_wheelchair && to?.is_accessible && !from?.is_accessible) reasons.push('needs an accessible table');
        if (g.is_elder && to?.is_warm && !from?.is_warm) reasons.push('seated at a warmer table');
        if (!reasons.length) reasons.push('to make room for seating changes');
        moves.push({ guest_id: g.guest_id, guest_name: g.name, from_table: from?.name || fromId, to_table: to?.name || toId, reason: reasons.join('; ') });
      }
    });
    moves.sort((a, b) => a.from_table.localeCompare(b.from_table) || a.to_table.localeCompare(b.to_table) || a.guest_name.localeCompare(b.guest_name));
  }

  const splitGroups = [...groupTables(assignment, guests).values()].filter((s) => s.size > 1).length;
  const eldersNotWarm = guests.filter((g) => g.is_elder && !byId.get(assignment[g.guest_id])?.is_warm).length;
  return {
    ok: true,
    assignment,
    moves,
    violations: [],
    blocking_rule: null,
    message: 'Seating plan ready. Hard rules were checked and passed.',
    seed,
    summary: {
      guest_count: guests.length,
      table_count: tables.length,
      seated_count: Object.keys(assignment).length,
      family_groups_split: splitGroups,
      elders_not_at_warm_table: eldersNotWarm,
      tables: tables.map((t) => ({
        table_id: t.table_id,
        name: t.name,
        capacity: t.capacity,
        seated: Object.values(assignment).filter((tid) => tid === t.table_id).length,
        is_accessible: t.is_accessible,
        is_warm: t.is_warm,
      })),
    },
  };
}
