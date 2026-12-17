// Local demo store for Step 4 UI verification. No real guest data.
// When AWS deploy is approved, replace these functions with API calls.

const KEY = 'shaadi-seating-demo-v1';

function emptyState() {
  return {
    event: { event_id: 'demo', name: 'Winter wedding', created_at: null },
    guests: [],
    tables: [],
    plan: null,
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw);
    return { ...emptyState(), ...parsed };
  } catch {
    return emptyState();
  }
}

export function saveState(state) {
  localStorage.setItem(KEY, JSON.stringify(state));
  return state;
}

export function resetState() {
  localStorage.removeItem(KEY);
  return emptyState();
}

export function sampleState() {
  const tables = [];
  for (let i = 1; i <= 12; i += 1) {
    tables.push({
      table_id: `t${i}`,
      name: `Table ${i}`,
      capacity: 10,
      is_accessible: i % 5 === 0,
      is_warm: i % 3 !== 0,
    });
  }
  const first = ['Aarav', 'Diya', 'Rohan', 'Meera', 'Kabir', 'Anaya', 'Vivaan', 'Riya'];
  const last = ['Sharma', 'Verma', 'Patel', 'Iyer'];
  const guests = [];
  let n = 1;
  for (let family = 1; family <= 14; family += 1) {
    const size = 2 + (family % 4);
    const surname = last[family % last.length];
    for (let j = 0; j < size; j += 1) {
      guests.push({
        guest_id: `g${n}`,
        name: `${first[(n - 1) % first.length]} ${surname}`,
        group_id: `fam${family}`,
        is_elder: n % 13 === 0,
        needs_wheelchair: n % 37 === 0,
        keep_apart_with: [],
      });
      n += 1;
    }
  }
  return saveState({
    event: { event_id: 'demo', name: 'Winter wedding sample', created_at: new Date().toISOString() },
    guests,
    tables,
    plan: null,
  });
}
