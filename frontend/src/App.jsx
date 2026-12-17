import { useEffect, useState } from 'react';
import { loadState, saveState, resetState, sampleState } from './lib/demoStore.js';
import { parseGuestCsv, parseTableCsv } from './lib/csv.js';
import { solveLocal } from './lib/solveLocal.js';

const SAMPLE_GUEST_CSV = `name,group_id,is_elder,needs_wheelchair,keep_apart_with
Aarav Sharma,fam1,true,false,
Diya Sharma,fam1,false,false,
Rohan Verma,fam2,false,false,
Meera Verma,fam2,true,false,
Kabir Patel,fam3,false,true,
Anaya Patel,fam3,false,false,`;

const SAMPLE_TABLE_CSV = `name,capacity,is_accessible,is_warm
Table 1,10,true,true
Table 2,10,false,false
Table 3,10,false,true
Table 4,10,true,true`;

function FilePanel({ title, hint, value, onChange, onApply, errors, sample, sampleLabel }) {
  async function readFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    onChange(await file.text());
    e.target.value = '';
  }
  return (
    <section className="panel" aria-labelledby={`${title}-title`}>
      <h2 id={`${title}-title`}>{title}</h2>
      <p className="muted">{hint}</p>
      <label className="field" htmlFor={`${title}-file`}>CSV file</label>
      <input className="file-input" id={`${title}-file`} type="file" accept=".csv,text/csv" onChange={readFile} />
      <label className="field" htmlFor={`${title}-textarea`}>CSV text</label>
      <textarea id={`${title}-textarea`} rows={6} value={value} onChange={(e) => onChange(e.target.value)} />
      <div className="actions">
        <button type="button" className="btn primary" onClick={onApply}>Use CSV</button>
        <button type="button" className="btn" onClick={() => onChange(sample)}>{sampleLabel}</button>
      </div>
      {errors.length > 0 && (
        <div className="error-box" role="alert">
          <h3>Fix {errors.length} row {errors.length === 1 ? 'error' : 'errors'}</h3>
          <ul>
            {errors.map((e, i) => <li key={i}>Row {e.row}: {e.message}</li>)}
          </ul>
        </div>
      )}
    </section>
  );
}

function TableForm({ onAdd }) {
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState(10);
  const [accessible, setAccessible] = useState(false);
  const [warm, setWarm] = useState(true);
  return (
    <form className="table-form" onSubmit={(e) => { e.preventDefault(); onAdd({ name, capacity, accessible, warm }); setName(''); }}>
      <label htmlFor="t-name">Name</label>
      <input id="t-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Table 13" required />
      <label htmlFor="t-cap">Seats</label>
      <input id="t-cap" type="number" min="1" max="50" value={capacity} onChange={(e) => setCapacity(e.target.value)} required />
      <label className="check"><input type="checkbox" checked={accessible} onChange={(e) => setAccessible(e.target.checked)} /> Accessible</label>
      <label className="check"><input type="checkbox" checked={warm} onChange={(e) => setWarm(e.target.checked)} /> Warm</label>
      <button type="submit" className="btn primary">Add table</button>
    </form>
  );
}

function MoveList({ moves }) {
  if (!moves.length) return <p className="empty">No one moved in this seating change.</p>;
  return (
    <ul className="moves">
      {moves.map((m) => (
        <li key={m.guest_id}>
          <strong>{m.guest_name}</strong>: {m.from_table} to {m.to_table}
          <span className="reason">{m.reason}</span>
        </li>
      ))}
    </ul>
  );
}

function TableCard({ table, seatedNames, unmetWishes, selected, onSelect }) {
  const filled = Math.min(seatedNames.length, table.capacity);
  return (
    <button
      type="button"
      className={`table-card${selected ? ' selected' : ''}${table.is_accessible ? ' accessible' : ''}${table.is_warm ? ' warm' : ' draughty'}`}
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={`${table.name}, ${filled} of ${table.capacity} seats filled, ${table.is_warm ? 'warm' : 'draughty'}, ${table.is_accessible ? 'accessible' : 'not accessible'}`}
    >
      <span className="table-name">{table.name}</span>
      <span className="seats">{filled} / {table.capacity} seats</span>
      <span className="table-meta">
        <span>{table.is_warm ? 'Warm' : 'Draughty'}</span>
        {table.is_accessible && <span>Accessible</span>}
      </span>
      {unmetWishes > 0 && <span className="wish-count">{unmetWishes} unmet wish{unmetWishes === 1 ? '' : 'es'}</span>}
    </button>
  );
}

function FloorMap({ state, selectedTableId, onSelectTable }) {
  if (!state.tables.length) return <div className="empty-state"><h2>No tables yet</h2><p>Add tables or use the sample table list.</p></div>;
  const assigned = state.plan?.ok ? state.plan.assignment || {} : {};
  const guestsById = new Map(state.guests.map((g) => [g.guest_id, g]));
  const selected = state.tables.find((t) => t.table_id === selectedTableId) || null;
  const selectedGuests = selected ? state.guests.filter((g) => assigned[g.guest_id] === selected.table_id) : [];
  const unmetFor = (table) => Object.entries(assigned).filter(([gid, tid]) => tid === table.table_id && guestsById.get(gid)?.is_elder && !table.is_warm).length;

  return (
    <div className="floor-layout">
      <div className="floor-map" aria-label="Floor map">
        {state.tables.map((t) => <TableCard key={t.table_id} table={t} seatedNames={Object.entries(assigned).filter(([, tid]) => tid === t.table_id).map(([gid]) => guestsById.get(gid)?.name || gid)} unmetWishes={unmetFor(t)} selected={selectedTableId === t.table_id} onSelect={() => onSelectTable(t.table_id)} />)}
      </div>
      <aside className="table-detail" aria-live="polite">
        {!selected ? <p className="empty">Select a table to see its guests.</p> : (
          <>
            <h2>{selected.name}</h2>
            <p className="muted">{selected.capacity} seats. {selected.is_warm ? 'Warm.' : 'Draughty.'} {selected.is_accessible ? 'Accessible.' : 'Not accessible.'}</p>
            {selectedGuests.length === 0 ? <p className="empty">No one is seated here yet.</p> : (
              <ul className="guest-list">
                {selectedGuests.map((g) => (
                  <li key={g.guest_id}>
                    <span>{g.name}</span>
                    <span className="tags">
                      {g.is_elder && <span>Elder</span>}
                      {g.needs_wheelchair && <span>Wheelchair</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {selectedGuests.some((g) => g.is_elder && !selected.is_warm) && <p className="warning">Unmet wish: an elder is seated at a draughty table.</p>}
          </>
        )}
      </aside>
    </div>
  );
}

export default function App() {
  const [state, setState] = useState(() => loadState());
  const [guestCsv, setGuestCsv] = useState(SAMPLE_GUEST_CSV);
  const [tableCsv, setTableCsv] = useState(SAMPLE_TABLE_CSV);
  const [guestErrors, setGuestErrors] = useState([]);
  const [tableErrors, setTableErrors] = useState([]);
  const [selectedTableId, setSelectedTableId] = useState(null);
  const [solving, setSolving] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => { saveState(state); }, [state]);

  const seatedCount = state.plan?.ok ? Object.keys(state.plan.assignment || {}).length : 0;

  function applyGuests() {
    const parsed = parseGuestCsv(guestCsv, state.guests);
    setGuestErrors(parsed.errors);
    if (parsed.errors.length) return;
    setState((s) => ({ ...s, guests: parsed.rows.map(({ line, ...g }) => g), plan: null }));
    setNotice(`${parsed.rows.length} guests added. Seating plan cleared.`);
  }

  function applyTables() {
    const parsed = parseTableCsv(tableCsv);
    setTableErrors(parsed.errors);
    if (parsed.errors.length) return;
    setState((s) => ({ ...s, tables: parsed.rows.map(({ line, ...t }) => t), plan: null }));
    setNotice(`${parsed.rows.length} tables added. Seating plan cleared.`);
  }

  function addTable(form) {
    const name = String(form.name).trim();
    const capacity = Number(form.capacity);
    if (!name || !Number.isInteger(capacity) || capacity < 1 || capacity > 50) return;
    const id = `t${Date.now()}`;
    setState((s) => ({ ...s, tables: [...s.tables, { table_id: id, name, capacity, is_accessible: form.accessible, is_warm: form.warm }], plan: null }));
    setNotice(`${name} added.`);
  }

  function seatEveryone() {
    setSolving(true);
    setNotice('');
    setTimeout(() => {
      const result = solveLocal(state, 42);
      setState((s) => ({ ...s, plan: result }));
      setSolving(false);
      setNotice(result.message);
    }, 400);
  }

  function loadSample() {
    const next = sampleState();
    setState(next);
    setNotice(`${next.guests.length} sample guests and ${next.tables.length} sample tables loaded.`);
  }

  const plan = state.plan;
  const moveCount = plan?.moves?.length || 0;

  return (
    <main className="app">
      <header className="topbar">
        <div>
          <h1>Shaadi Seating Solver</h1>
          <p>Seat everyone, then handle late changes with as few moves as possible.</p>
        </div>
        <div className="top-actions">
          <button type="button" className="btn" onClick={loadSample}>Load sample</button>
          <button type="button" className="btn" onClick={() => { setState(resetState()); setNotice('Local data cleared.'); }}>Clear all</button>
        </div>
      </header>

      <section className="status-row" aria-label="Current status">
        <span>{state.guests.length} guests</span>
        <span>{state.tables.length} tables</span>
        <span>{seatedCount} seated</span>
        <button type="button" className="btn primary seat-button" onClick={seatEveryone} disabled={solving || !state.guests.length || !state.tables.length}>
          {solving ? 'Seating…' : plan?.ok ? 'Re-seat everyone' : 'Seat everyone'}
        </button>
      </section>

      {notice && <div className={plan && !plan.ok ? 'notice error' : 'notice'} role="status">{notice}</div>}

      <div className="workspace">
        <div className="left-column">
          <FilePanel title="Add guests" hint="Columns: name, group_id, is_elder, needs_wheelchair, keep_apart_with." value={guestCsv} onChange={setGuestCsv} onApply={applyGuests} errors={guestErrors} sample={SAMPLE_GUEST_CSV} sampleLabel="Use sample guests" />
          <FilePanel title="Set tables" hint="Columns: name, capacity, is_accessible, is_warm." value={tableCsv} onChange={setTableCsv} onApply={applyTables} errors={tableErrors} sample={SAMPLE_TABLE_CSV} sampleLabel="Use sample tables" />
          <section className="panel">
            <h2>Add one table</h2>
            <TableForm onAdd={addTable} />
          </section>
        </div>

        <section className="floor-panel" aria-labelledby="floor-title">
          <div className="floor-heading">
            <h2 id="floor-title">Floor map</h2>
          </div>
          <FloorMap state={state} selectedTableId={selectedTableId} onSelectTable={setSelectedTableId} />
          {plan && !plan.ok && plan.blocking_rule && (
            <div className="error-box" role="alert">
              <h3>No seating plan</h3>
              <p>{plan.message}</p>
            </div>
          )}
          {plan?.ok && (
            <section className="panel moves-panel" aria-labelledby="moves-title">
              <h2 id="moves-title">Moved guests ({moveCount})</h2>
              <MoveList moves={plan.moves || []} />
            </section>
          )}
        </section>
      </div>
    </main>
  );
}
