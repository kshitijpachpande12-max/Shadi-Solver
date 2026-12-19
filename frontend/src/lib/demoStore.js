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

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function demoEventState(guestCount = 400, seed = 42) {
  const rng = mulberry32(seed);
  const tables = [];
  for (let i = 1; i <= 42; i += 1) {
    let capacity = 10;
    if (i === 11 || i === 12) capacity = 8;
    if (i === 21 || i === 22) capacity = 12;
    tables.push({
      table_id: `t${i}`,
      name: `Table ${i}`,
      capacity,
      is_accessible: i % 7 === 0,
      is_warm: i % 3 !== 0,
    });
  }

  const first = [
    'Aarav', 'Vivaan', 'Aditya', 'Vihaan', 'Arjun', 'Sai', 'Reyansh', 'Muhammad', 'Krishna', 'Ishaan',
    'Aanya', 'Diya', 'Myra', 'Anaya', 'Sara', 'Ira', 'Aadhya', 'Kiara', 'Meera', 'Riya',
    'Kabir', 'Rohan', 'Neha', 'Pooja', 'Amit', 'Sunita', 'Vikram', 'Nisha', 'Rahul', 'Priya',
    'Sanjay', 'Kavita', 'Manish', 'Anita', 'Deepak', 'Seema', 'Raj', 'Lakshmi', 'Harish', 'Geeta',
  ];
  const last = [
    'Sharma', 'Verma', 'Gupta', 'Singh', 'Patel', 'Kumar', 'Reddy', 'Iyer', 'Nair', 'Das',
    'Mehta', 'Joshi', 'Kapoor', 'Malhotra', 'Bose', 'Chopra', 'Jain', 'Agarwal', 'Bhat', 'Rao',
  ];

  const guests = [];
  let remaining = guestCount;
  let family = 1;
  while (remaining > 0) {
    const size = Math.min(remaining, 2 + Math.floor(rng() * 7));
    const surname = last[Math.floor(rng() * last.length)];
    for (let j = 0; j < size; j += 1) {
      const idx = guests.length + 1;
      guests.push({
        guest_id: `g${idx}`,
        name: `${first[Math.floor(rng() * first.length)]} ${surname}`,
        group_id: `fam${family}`,
        is_elder: rng() < 0.18,
        needs_wheelchair: rng() < 0.03,
        keep_apart_with: [],
      });
    }
    remaining -= size;
    family += 1;
  }

  // Add 8 keep-apart pairs across different families.
  let pairs = 0;
  let attempts = 0;
  while (pairs < 8 && attempts < 300) {
    attempts += 1;
    const a = guests[Math.floor(rng() * guests.length)];
    const b = guests[Math.floor(rng() * guests.length)];
    if (!a || !b || a.group_id === b.group_id) continue;
    if (a.keep_apart_with.includes(b.guest_id)) continue;
    a.keep_apart_with.push(b.guest_id);
    b.keep_apart_with.push(a.guest_id);
    pairs += 1;
  }

  return saveState({
    event: { event_id: 'demo-400', name: 'Demo event (400 synthetic guests, 42 tables)', created_at: new Date().toISOString() },
    guests,
    tables,
    plan: null,
  });
}
