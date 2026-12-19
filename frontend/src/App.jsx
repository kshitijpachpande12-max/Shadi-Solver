import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'motion/react';
import { loadState, saveState, resetState, sampleState, demoEventState } from './lib/demoStore.js';
import { parseGuestCsv, parseTableCsv } from './lib/csv.js';
import { solveLocal } from './lib/solveLocal.js';
import { solveWithLocalLambda } from './lib/api.js';

const FAMILY_COLORS = [
  '#2B5B6C', // peacock teal
  '#8C3B32', // terracotta vermilion
  '#5F6E3E', // cardamom olive
  '#7A4F73', // jamun plum
  '#B06D22', // saffron ochre
  '#3D5278', // indigo slate
  '#6E5544', // sandalwood brown
  '#3A6B5C', // sage emerald
];

function familyColorIndex(groupId) {
  const s = String(groupId || '');
  const digits = s.match(/\d+/);
  if (digits) return (Number(digits[0]) - 1 + FAMILY_COLORS.length * 100) % FAMILY_COLORS.length;
  let hash = 0;
  for (let i = 0; i < s.length; i += 1) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  return hash % FAMILY_COLORS.length;
}

function familyColor(groupId) {
  return FAMILY_COLORS[familyColorIndex(groupId)];
}

function familyInitials(groupId) {
  const s = String(groupId || '').trim();
  const fam = s.match(/^fam(\d+)$/i);
  if (fam) return `F${fam[1]}`;
  const late = s.match(/^late(\d+)$/i);
  if (late) return `L${late[1]}`;
  const parts = s.replace(/[_-]+/g, ' ').split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return s.slice(0, 2).toUpperCase() || '?';
}

function formatSolveTime(milliseconds) {
  return `${(milliseconds / 1000).toFixed(2)} s`;
}

function countMovedFromScratch(guests, previousAssignment, scratchAssignment) {
  return guests.filter((guest) => (
    previousAssignment[guest.guest_id]
    && scratchAssignment[guest.guest_id]
    && previousAssignment[guest.guest_id] !== scratchAssignment[guest.guest_id]
  )).length;
}

function shortMoveLabel(m) {
  const first = String(m.guest_name || '').trim().split(/\s+/)[0] || m.guest_name;
  const fromNum = String(m.from_table || '').match(/\d+/)?.[0] || m.from_table;
  const toNum = String(m.to_table || '').match(/\d+/)?.[0] || m.to_table;
  return `${first} ${fromNum} to ${toNum}`;
}

function WheelchairIcon({ x, y }) {
  return (
    <g transform={`translate(${x}, ${y})`} className="table-icon" aria-hidden="true">
      <circle cx="0" cy="-6" r="1.8" />
      <path d="M -0.5 -3.5 L -0.5 2 L 4 2 L 6 6.2" fill="none" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M -1.5 -0.8 A 4.2 4.2 0 1 0 3.2 4.5" fill="none" strokeWidth="1.5" strokeLinecap="round" />
    </g>
  );
}

function ElderIcon({ x, y, warn }) {
  return (
    <g transform={`translate(${x}, ${y})`} className={`table-icon${warn ? ' warn' : ''}`} aria-hidden="true">
      <circle cx="0" cy="-6" r="1.8" />
      <path d="M 0 -3.5 L -1 1.5 L -3 6.2 M -1 1.5 L 1.6 6.2 M 0 -2 L 3.8 0.5 L 4.5 6.2" fill="none" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}

function MandapStage({ cx }) {
  const w = 396;
  const left = cx - w / 2;
  const right = cx + w / 2;
  const beads = [];
  const count = 17;
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    const bx = left + 26 + t * (w - 52);
    const sag = Math.sin(t * Math.PI * 3);
    const by = 84 + Math.abs(sag) * 7;
    const fill = i % 3 === 0 ? '#EDA100' : i % 3 === 1 ? '#E07A00' : '#C8321E';
    beads.push(<circle key={i} cx={bx.toFixed(1)} cy={by.toFixed(1)} r={i % 2 === 0 ? 4.4 : 3.6} fill={fill} stroke="#6E3B00" strokeWidth="0.6" />);
  }
  const leaves = [];
  for (let i = 0; i < 6; i += 1) {
    const lx = left + 52 + i * ((w - 104) / 5);
    leaves.push(<path key={i} d={`M ${lx - 4} 84 Q ${lx} 95 ${lx + 4} 84 Z`} fill="#4E6E47" opacity="0.72" />);
  }
  return (
    <g className="mandap-stage" aria-hidden="true">
      <rect className="stage-platform" x={left} y="24" width={w} height="74" rx="4" />
      <rect className="stage-inner" x={left + 12} y="32" width={w - 24} height="56" rx="2" />
      <path className="stage-arch" d={`M ${left + 20} 84 Q ${cx} 42 ${right - 20} 84`} />
      <line className="stage-rib" x1={left + 20} y1="32" x2={cx} y2="62" />
      <line className="stage-rib" x1={right - 20} y1="32" x2={cx} y2="62" />
      <rect className="stage-pillar" x={left + 14} y="26" width="12" height="68" rx="1.5" />
      <rect className="stage-pillar" x={right - 26} y="26" width="12" height="68" rx="1.5" />
      <rect className="stage-pillar" x={left + 74} y="26" width="8" height="58" rx="1" />
      <rect className="stage-pillar" x={right - 82} y="26" width="8" height="58" rx="1" />
      {leaves}
      {beads}
      <text className="stage-label" x={cx} y="66">Mandap Stage</text>
    </g>
  );
}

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

function tableLayout(tables) {
  const count = tables.length;
  if (!count) return { positions: new Map(), viewBox: '0 0 820 420', width: 820, height: 420, stageCx: 410 };
  const cols = count <= 16
    ? Math.max(1, Math.min(4, Math.ceil(Math.sqrt(count))))
    : Math.max(4, Math.min(7, Math.ceil(Math.sqrt(count * 1.35))));
  const rows = Math.max(1, Math.ceil(count / cols));
  const cellW = 192;
  const cellH = 204;
  const radius = 58;
  const padX = 112;
  const gridWidth = (cols - 1) * cellW;
  const width = Math.max(820, gridWidth + padX * 2);
  const startX = (width - gridWidth) / 2;
  const startY = 204;
  const positions = new Map();
  tables.forEach((t, i) => {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const inRow = Math.min(cols, count - row * cols);
    const rowStart = startX + ((cols - inRow) * cellW) / 2;
    const x = rowStart + col * cellW;
    const y = startY + row * cellH;
    positions.set(t.table_id, { x, y, r: radius, row, col, index: i + 1 });
  });
  const height = Math.max(420, startY + (rows - 1) * cellH + radius + 92);
  return { positions, viewBox: `0 0 ${width} ${height}`, width, height, stageCx: width / 2 };
}

function seatPoint(pos, index, capacity) {
  const total = Math.max(1, capacity);
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / total;
  const orbit = pos.r * 0.81;
  return { x: pos.x + Math.cos(angle) * orbit, y: pos.y + Math.sin(angle) * orbit };
}

function buildSeats(tables, guests, assignment, positions) {
  const byId = new Map(tables.map((t) => [t.table_id, t]));
  const seats = new Map(tables.map((t) => [t.table_id, []]));
  guests.forEach((g) => {
    const tid = assignment?.[g.guest_id];
    const table = byId.get(tid);
    const pos = positions.get(tid);
    if (!table || !pos) return;
    const list = seats.get(tid);
    const index = list.length;
    const point = seatPoint(pos, index, table.capacity);
    list.push({
      guest: g,
      index,
      x: point.x,
      y: point.y,
      broken: Boolean(g.is_elder && !table.is_warm),
    });
  });
  return seats;
}

function buildAnimation(type, moves, reduce, key) {
  if (reduce || type === 'none') return { type: 'none', moves: [], key };
  if (type === 'initial') return { type: 'initial', moves: [], key };
  if (!moves.length) return { type: 'none', moves: [], key };
  return { type: 'moves', moves, key };
}

function decorateMoves(moves, tables, guests, previousAssignment, nextAssignment, positions) {
  const byName = new Map(tables.map((t) => [t.name, t]));
  const guestById = new Map(guests.map((g) => [g.guest_id, g]));
  const prevByTable = new Map();
  const nextByTable = new Map();
  for (let i = 0; i < guests.length; i += 1) {
    const g = guests[i];
    const pTid = previousAssignment?.[g.guest_id];
    if (pTid) {
      if (!prevByTable.has(pTid)) prevByTable.set(pTid, []);
      prevByTable.get(pTid).push(g.guest_id);
    }
    const nTid = nextAssignment?.[g.guest_id];
    if (nTid) {
      if (!nextByTable.has(nTid)) nextByTable.set(nTid, []);
      nextByTable.get(nTid).push(g.guest_id);
    }
  }
  return (moves || []).map((m) => {
    const fromTable = byName.get(m.from_table);
    const toTable = byName.get(m.to_table);
    const fromPos = fromTable && positions.get(fromTable.table_id);
    const toPos = toTable && positions.get(toTable.table_id);
    if (!fromTable || !toTable || !fromPos || !toPos) return null;
    const oldOrder = prevByTable.get(fromTable.table_id) || [];
    const newOrder = nextByTable.get(toTable.table_id) || [];
    const fromIndex = Math.max(0, oldOrder.indexOf(m.guest_id));
    const toIndex = Math.max(0, newOrder.indexOf(m.guest_id));
    const from = seatPoint(fromPos, fromIndex, fromTable.capacity);
    const to = seatPoint(toPos, toIndex, toTable.capacity);
    const mid = {
      x: (from.x + to.x) / 2 + (to.y - from.y) * 0.18,
      y: (from.y + to.y) / 2 - (to.x - from.x) * 0.18,
    };
    const guest = guestById.get(m.guest_id);
    return { ...m, group_id: guest?.group_id || '', from, to, mid, fromId: fromTable.table_id, toId: toTable.table_id };
  }).filter(Boolean);
}

function FilePanel({ title, hint, value, onChange, onApply, errors, sample, sampleLabel }) {
  async function readFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    onChange(await file.text());
    e.target.value = '';
  }
  return (
    <details className="import-block">
      <summary>{title}</summary>
      <p className="muted">{hint}</p>
      <label className="field" htmlFor={`${title}-file`}>CSV file</label>
      <input className="file-input" id={`${title}-file`} type="file" accept=".csv,text/csv" onChange={readFile} />
      <label className="field" htmlFor={`${title}-textarea`}>CSV text</label>
      <textarea id={`${title}-textarea`} rows={6} value={value} onChange={(e) => onChange(e.target.value)} />
      <div className="actions">
        <button type="button" className="btn" onClick={onApply}>Use CSV</button>
        <button type="button" className="btn tertiary" onClick={() => onChange(sample)}>{sampleLabel}</button>
      </div>
      {errors.length > 0 && (
        <div className="error-box" role="alert">
          <p>Fix {errors.length} row {errors.length === 1 ? 'error' : 'errors'}</p>
          <ul>
            {errors.map((e, i) => <li key={i}>Row {e.row}: {e.message}</li>)}
          </ul>
        </div>
      )}
    </details>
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
      <button type="submit" className="btn">Add table</button>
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

const Hall = memo(function Hall({ state, layout, seats, assignment, animation, movedIds, trails, viewMode, selectedTableId, onSelectTable, reduce, zoom }) {
  const { positions, viewBox, width, height, stageCx } = layout;
  const tableIndex = useMemo(() => new Map(state.tables.map((t, i) => [t.table_id, i])), [state.tables]);
  const seatedCounts = useMemo(() => {
    const counts = new Map();
    Object.values(assignment).forEach((tid) => {
      counts.set(tid, (counts.get(tid) || 0) + 1);
    });
    return counts;
  }, [assignment]);

  return (
    <div className="hall-scroll">
      <svg
        className="hall-svg"
        viewBox={viewBox}
        preserveAspectRatio="xMidYMid meet"
        style={zoom === 1 ? { width: '100%', height: '100%' } : { width: `${Math.round(zoom * 100)}%`, height: `${Math.round(zoom * 100)}%` }}
        role="img"
        aria-label="Venue floor plan"
      >
        <defs>
          <pattern id="plan-grid-minor" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="rgba(22, 38, 31, 0.055)" strokeWidth="0.7" />
          </pattern>
          <pattern id="plan-grid" width="96" height="96" patternUnits="userSpaceOnUse">
            <rect width="96" height="96" fill="url(#plan-grid-minor)" />
            <path d="M 96 0 L 0 0 0 96" fill="none" stroke="rgba(22, 38, 31, 0.1)" strokeWidth="1" />
          </pattern>
          <radialGradient id="warm-wash" cx="50%" cy="45%" r="55%">
            <stop offset="0%" stopColor="#EDA100" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#EDA100" stopOpacity="0.06" />
          </radialGradient>
          <pattern id="draught-hatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(42)">
            <rect width="10" height="10" fill="#EDF3F5" />
            <line x1="0" y1="0" x2="0" y2="10" stroke="#5A8396" strokeWidth="1.4" strokeOpacity="0.34" />
          </pattern>
        </defs>

        <rect x="0" y="0" width={width} height={height} fill="#FBF7EC" />
        <rect x="0" y="0" width={width} height={height} fill="url(#plan-grid)" />
        <rect x="8" y="8" width={width - 16} height={height - 16} fill="none" stroke="rgba(22, 38, 31, 0.16)" strokeWidth="1.2" />

        <MandapStage cx={stageCx} />

        <line className="annotation-line" x1="48" y1={height - 30} x2="176" y2={height - 30} />
        <text className="annotation" x="48" y={height - 42}>Entrance</text>

        <path className="annotation-line draught-door" d={`M ${width - 156} ${height - 26} L ${width - 40} ${height - 26} L ${width - 40} ${height - 76}`} />
        <text className="annotation" x={width - 166} y={height - 34}>Draughty door</text>
        <g className="wind-lines" aria-hidden="true">
          <path d={`M ${width - 40} ${height - 68} Q ${width - 62} ${height - 72} ${width - 86} ${height - 86}`} />
          <path d={`M ${width - 40} ${height - 54} Q ${width - 68} ${height - 60} ${width - 96} ${height - 72}`} />
          <path d={`M ${width - 44} ${height - 40} Q ${width - 70} ${height - 46} ${width - 94} ${height - 56}`} />
        </g>

        {state.tables.map((t) => {
          const pos = positions.get(t.table_id);
          if (!pos) return null;
          const selected = selectedTableId === t.table_id;
          const seatR = selected ? 9.0 : 5.4;
          const list = seats.get(t.table_id) || [];
          const unmet = list.filter((s) => s.broken).length;
          const hasElder = list.some((s) => s.guest.is_elder);
          const hasWheelchair = list.some((s) => s.guest.needs_wheelchair);
          const filled = seatedCounts.get(t.table_id) || 0;
          const showWheelchair = t.is_accessible || hasWheelchair;
          return (
            <g
              key={t.table_id}
              className={`table-node${t.is_warm ? ' warm' : ' draughty'}${t.is_accessible ? ' accessible' : ''}${selected ? ' selected' : ''}`}
              role="button"
              tabIndex={0}
              aria-pressed={selected}
              aria-label={`${t.name}, ${filled} of ${t.capacity} seats filled, ${t.is_warm ? 'warm' : 'draughty'}, ${t.is_accessible ? 'accessible' : 'not accessible'}${unmet ? `, ${unmet} unmet wish` : ''}`}
              onClick={() => onSelectTable(t.table_id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectTable(t.table_id);
                }
              }}
            >
              {selected && <circle className="selection-ring" cx={pos.x} cy={pos.y} r={pos.r + 10} />}
              <circle
                className="table-outline"
                cx={pos.x}
                cy={pos.y}
                r={pos.r}
                fill={t.is_warm ? 'url(#warm-wash)' : 'url(#draught-hatch)'}
              />
              <text className="table-caption" x={pos.x} y={pos.y + 4}>{t.name}</text>
              <text className="table-count" x={pos.x} y={pos.y + 18}>{filled}/{t.capacity}</text>
              <text className="table-note" x={pos.x} y={pos.y + pos.r + 24}>
                {t.is_warm ? 'warm' : 'draughty'}
              </text>
              {showWheelchair && (
                <WheelchairIcon x={pos.x + (hasElder ? -12 : 0)} y={pos.y + pos.r + 38} />
              )}
              {hasElder && (
                <ElderIcon x={pos.x + (showWheelchair ? 12 : 0)} y={pos.y + pos.r + 38} warn={!t.is_warm} />
              )}
              {Array.from({ length: t.capacity }, (_, i) => {
                const info = list[i];
                if (info && viewMode === 'after' && animation.type === 'moves' && movedIds.has(info.guest.guest_id)) return null;
                const point = info ? { x: info.x, y: info.y } : seatPoint(pos, i, t.capacity);
                const cls = info ? (info.broken ? 'seat-dot broken' : 'seat-dot filled') : 'seat-dot empty';
                const fill = info ? (info.broken ? '#C8321E' : familyColor(info.guest.group_id)) : undefined;
                if (info && animation.type === 'initial' && !reduce) {
                  const delay = Math.min((tableIndex.get(t.table_id) || 0) * 0.04, 0.7) + Math.min(i * 0.005, 0.16);
                  return (
                    <g key={`${animation.key}-${t.table_id}-${i}`}>
                      <motion.circle
                        className={cls}
                        cx={point.x}
                        cy={point.y}
                        fill={fill}
                        initial={{ r: 0, opacity: 0 }}
                        animate={{ r: seatR, opacity: 1 }}
                        transition={{ duration: 0.22, delay, ease: 'easeOut' }}
                      />
                      {selected && (
                        <text className="seat-initial" x={point.x} y={point.y + 2.7}>
                          {familyInitials(info.guest.group_id)}
                        </text>
                      )}
                    </g>
                  );
                }
                return (
                  <g key={`${t.table_id}-${i}`}>
                    <circle
                      className={cls}
                      cx={point.x}
                      cy={point.y}
                      r={seatR}
                      fill={fill}
                    />
                    {info && selected && (
                      <text className="seat-initial" x={point.x} y={point.y + 2.7}>
                        {familyInitials(info.guest.group_id)}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}

        {trails.length > 0 && trails.map((m) => {
          const label = shortMoveLabel(m);
          const lx = (m.from.x + m.mid.x * 2 + m.to.x) / 4;
          const ly = (m.from.y + m.mid.y * 2 + m.to.y) / 4;
          const pillW = Math.max(66, label.length * 6.4 + 12);
          return (
            <g key={`trail-${m.guest_id}`} className="move-group" aria-hidden="true">
              <motion.path
                className={`move-path${viewMode === 'before' ? ' is-before' : ''}`}
                d={`M ${m.from.x} ${m.from.y} Q ${m.mid.x} ${m.mid.y} ${m.to.x} ${m.to.y}`}
                initial={reduce ? false : { pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: viewMode === 'before' ? 0.5 : 0.95 }}
                transition={{ duration: reduce ? 0 : 0.45, ease: 'easeOut' }}
              />
              <circle cx={m.from.x} cy={m.from.y} r="3.2" fill="#FBF7EC" stroke="#0F5E7A" strokeWidth="1.5" />
              <g className="move-label-pill" transform={`translate(${lx}, ${ly})`}>
                <rect x={-pillW / 2} y="-9" width={pillW} height="18" rx="9" />
                <text x="0" y="3.5">{label}</text>
              </g>
              {viewMode === 'after' && animation.type === 'moves' && !reduce && (
                <motion.circle
                  className="seat-dot moving"
                  r={5.5}
                  initial={{ cx: m.from.x, cy: m.from.y, fill: '#0F5E7A' }}
                  animate={{
                    cx: [m.from.x, m.mid.x, m.to.x],
                    cy: [m.from.y, m.mid.y, m.to.y],
                    fill: ['#0F5E7A', '#0F5E7A', familyColor(m.group_id)],
                  }}
                  transition={{ duration: 0.85, ease: 'easeInOut', times: [0, 0.5, 1] }}
                />
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
});

function TablePanel({ table, guests, moves, onClose, reduce }) {
  const seated = guests.filter((g) => g.is_elder && !table.is_warm).length;
  const here = moves.filter((m) => m.to_table === table.name);
  return (
    <motion.aside
      className="table-panel"
      aria-label={`${table.name} details`}
      initial={reduce ? { opacity: 0 } : { x: 24, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={reduce ? { opacity: 0 } : { x: 24, opacity: 0 }}
      transition={{ duration: reduce ? 0 : 0.18, ease: 'easeOut' }}
    >
      <div className="panel-head">
        <div>
          <h2>{table.name}</h2>
          <p className="panel-meta">
            {table.capacity} seats · {table.is_warm ? 'Warm' : 'Draughty'} · {table.is_accessible ? 'Accessible' : 'Standard'}
          </p>
        </div>
        <button type="button" className="btn btn-dark" onClick={onClose}>Close</button>
      </div>
      <h3>Seated ({guests.length})</h3>
      {guests.length === 0 ? <p className="empty">No one is seated here yet.</p> : (
        <ul className="guest-list">
          {guests.map((g) => (
            <li key={g.guest_id}>
              <span className="guest-row-name">
                <span className="swatch" style={{ background: familyColor(g.group_id) }} aria-hidden="true" />
                <span>{g.name}</span>
              </span>
              <span className="tags">
                {g.is_elder && <span>Elder</span>}
                {g.needs_wheelchair && <span>Wheelchair</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {seated > 0 && <p className="broken">{seated} unmet wish{seated === 1 ? '' : 'es'}: an elder is at a draughty table.</p>}
      <h3>Moved here</h3>
      {here.length === 0 ? <p className="empty">No one moved to this table.</p> : <MoveList moves={here} />}
    </motion.aside>
  );
}

export default function App() {
  const [state, setState] = useState(() => loadState());
  const [guestCsv, setGuestCsv] = useState(SAMPLE_GUEST_CSV);
  const [tableCsv, setTableCsv] = useState(SAMPLE_TABLE_CSV);
  const [guestErrors, setGuestErrors] = useState([]);
  const [tableErrors, setTableErrors] = useState([]);
  const [selectedTableId, setSelectedTableId] = useState(null);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [animation, setAnimation] = useState({ type: 'none', moves: [], key: 0 });
  const [lastReseat, setLastReseat] = useState(null);
  const [viewMode, setViewMode] = useState('after');
  const [zoom, setZoom] = useState(1);
  const [lateOpen, setLateOpen] = useState(false);
  const [lateSize, setLateSize] = useState(4);
  const [lateAccessible, setLateAccessible] = useState(false);
  const [scratchMoved, setScratchMoved] = useState(null);
  const [busy, setBusy] = useState(false);
  const [solverStatus, setSolverStatus] = useState(() => {
    const saved = loadState();
    return saved.plan?.solver === 'lambda'
      ? `Solved by Lambda (SAM local) · ${formatSolveTime(saved.plan.solve_time_ms || 0)}`
      : saved.plan ? 'offline fallback · saved plan' : 'Not solved · offline fallback available';
  });
  const busyRef = useRef(false);
  const guestCounter = useRef(state.guests.length);
  const setupRef = useRef(null);
  const reduce = useReducedMotion();

  useEffect(() => { saveState(state); }, [state]);

  const layout = useMemo(() => tableLayout(state.tables), [state.tables]);
  const positions = layout.positions;
  const currentAssignment = useMemo(() => (state.plan?.ok ? state.plan.assignment || {} : {}), [state.plan]);
  const assignment = (viewMode === 'before' && lastReseat?.previousAssignment) ? lastReseat.previousAssignment : currentAssignment;
  const seats = useMemo(() => buildSeats(state.tables, state.guests, assignment, positions), [state.tables, state.guests, assignment, positions]);
  const movedIds = useMemo(() => new Set(animation.type === 'moves' ? animation.moves.map((m) => m.guest_id) : []), [animation]);
  const trails = lastReseat?.moves || [];
  const seatedCount = Object.keys(assignment).length;
  const movedCount = state.plan?.moves?.length || 0;

  const unmet = useMemo(() => {
    if (!state.plan?.ok) return 0;
    const byId = new Map(state.tables.map((t) => [t.table_id, t]));
    return state.guests.filter((g) => g.is_elder && !byId.get(assignment[g.guest_id])?.is_warm).length;
  }, [state.guests, state.tables, state.plan, assignment]);

  const groupCards = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const tableById = new Map(state.tables.map((t) => [t.table_id, t]));
    const map = new Map();
    for (let i = 0; i < state.guests.length; i += 1) {
      const g = state.guests[i];
      let entry = map.get(g.group_id);
      if (!entry) {
        entry = { groupId: g.group_id, count: 0, matchedName: '', tableIds: new Set() };
        map.set(g.group_id, entry);
      }
      entry.count += 1;
      if (q && !entry.matchedName && g.name.toLowerCase().includes(q)) {
        entry.matchedName = g.name;
      }
      const tid = assignment[g.guest_id];
      if (tid) entry.tableIds.add(tid);
    }
    const rows = [];
    map.forEach((entry) => {
      const tableIds = [...entry.tableIds];
      const tableLabel = tableIds.length === 1 ? (tableById.get(tableIds[0])?.name || 'one table') : tableIds.length > 1 ? `${tableIds.length} tables` : 'not seated';
      const gid = String(entry.groupId);
      const label = gid.startsWith('late_')
        ? 'Late family'
        : /^\d+$/.test(gid.replace(/\D/g, ''))
          ? `Family ${gid.replace(/\D/g, '')}`
          : gid;
      const matches = !q || label.toLowerCase().includes(q) || Boolean(entry.matchedName);
      if (matches) rows.push({ ...entry, label, tableLabel, tableIds, matches });
    });
    rows.sort((a, b) => a.label.localeCompare(b.label));
    return rows;
  }, [state.guests, state.tables, assignment, deferredQuery]);

  const selected = state.tables.find((t) => t.table_id === selectedTableId) || null;
  const selectedGuests = selected ? (seats.get(selected.table_id) || []).map((s) => s.guest) : [];

  useEffect(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return;
    const matches = state.guests.filter((g) => g.name.toLowerCase().includes(q));
    if (matches.length === 1) {
      const tid = assignment[matches[0].guest_id];
      if (tid) setSelectedTableId(tid);
    }
  }, [query, state.guests, assignment]);

  function clearAnimation() {
    setAnimation({ type: 'none', moves: [], key: Date.now() });
  }

  function showResult(result, previousAssignment, guestList = state.guests) {
    const moves = previousAssignment ? decorateMoves(result.moves, state.tables, guestList, previousAssignment, result.assignment, positions) : [];
    setAnimation(buildAnimation(previousAssignment ? 'moves' : 'initial', moves, reduce, Date.now()));
    if (previousAssignment && result.ok && moves.length) {
      setLastReseat({ moves, previousAssignment, nextAssignment: result.assignment });
      setViewMode('after');
    } else if (!previousAssignment) {
      setLastReseat(null);
      setViewMode('after');
    }
    setNotice(result.message);
    return moves;
  }

  async function solveState(nextState, compareFromScratch = false) {
    try {
      const response = await solveWithLocalLambda(nextState, compareFromScratch);
      return {
        state: {
          ...nextState,
          event: { ...nextState.event, api_event_id: response.eventId },
        },
        result: {
          ...response.plan,
          solver: 'lambda',
          comparison: response.comparison,
        },
        source: 'lambda',
      };
    } catch (error) {
      const started = performance.now();
      const result = solveLocal(nextState, 42);
      result.solve_time_ms = performance.now() - started;
      result.solver = 'offline fallback';
      const previous = nextState.plan?.ok ? nextState.plan.assignment : null;
      if (compareFromScratch && result.ok && previous) {
        const scratch = solveLocal({ ...nextState, plan: null }, 42);
        if (scratch.ok) {
          result.comparison = {
            guests_moved_from_scratch: countMovedFromScratch(nextState.guests, previous, scratch.assignment),
          };
        }
      }
      return { state: nextState, result, source: 'offline', error };
    }
  }

  function openCsvUpload() {
    setSheetOpen(true);
    if (setupRef.current) {
      setupRef.current.open = true;
      setupRef.current.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'nearest' });
    }
  }

  function applyGuests() {
    const parsed = parseGuestCsv(guestCsv, state.guests);
    setGuestErrors(parsed.errors);
    if (parsed.errors.length) return;
    setState((s) => ({ ...s, guests: parsed.rows.map(({ line, ...g }) => g), plan: null }));
    clearAnimation();
    setLastReseat(null);
    setViewMode('after');
    setSelectedTableId(null);
    setSolverStatus('Not solved · offline fallback available');
    setNotice(`${parsed.rows.length} guests added. Seating plan cleared.`);
  }

  function applyTables() {
    const parsed = parseTableCsv(tableCsv);
    setTableErrors(parsed.errors);
    if (parsed.errors.length) return;
    setState((s) => ({ ...s, tables: parsed.rows.map(({ line, ...t }) => t), plan: null }));
    clearAnimation();
    setLastReseat(null);
    setViewMode('after');
    setSelectedTableId(null);
    setSolverStatus('Not solved · offline fallback available');
    setNotice(`${parsed.rows.length} tables added. Seating plan cleared.`);
  }

  function addTable(form) {
    const name = String(form.name).trim();
    const capacity = Number(form.capacity);
    if (!name || !Number.isInteger(capacity) || capacity < 1 || capacity > 50) return;
    const id = `t${Date.now()}`;
    setState((s) => ({ ...s, tables: [...s.tables, { table_id: id, name, capacity, is_accessible: form.accessible, is_warm: form.warm }], plan: null }));
    clearAnimation();
    setSolverStatus('Not solved · offline fallback available');
    setNotice(`${name} added.`);
  }

  async function seatEveryone() {
    if (busyRef.current || !canSeat) return;
    busyRef.current = true;
    setBusy(true);
    setNotice('Solving with Lambda (SAM local)…');
    setSolverStatus('Solving with Lambda (SAM local)…');
    const previous = state.plan?.ok ? state.plan.assignment : null;
    try {
      const solved = await solveState(state);
      setState({ ...solved.state, plan: solved.result });
      showResult(solved.result, previous, state.guests);
      if (solved.source === 'lambda') {
        setSolverStatus(`Solved by Lambda (SAM local) · ${formatSolveTime(solved.result.solve_time_ms)}`);
        setNotice(solved.result.message);
      } else {
        setSolverStatus(`offline fallback · ${formatSolveTime(solved.result.solve_time_ms)}`);
        setNotice(`Local Lambda unavailable: ${solved.error.message} Showing an offline fallback result. ${solved.result.message}`);
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function submitLateFamily(e) {
    e.preventDefault();
    if (busyRef.current) return;
    if (!state.tables.length) {
      setNotice('Add tables before adding a late family.');
      setLateOpen(false);
      return;
    }
    const size = Math.max(1, Math.min(12, Math.floor(Number(lateSize) || 1)));
    const stamp = Date.now();
    const famId = `late_${stamp}`;
    const familyLabel = `Late family ${guestCounter.current + 1}`;
    const newGuests = [];
    for (let i = 0; i < size; i += 1) {
      guestCounter.current += 1;
      newGuests.push({
        guest_id: `late_${stamp}_${i + 1}`,
        name: `${familyLabel} #${i + 1}`,
        group_id: famId,
        is_elder: i === 0 && size >= 2,
        needs_wheelchair: lateAccessible && i === 0,
        keep_apart_with: [],
      });
    }
    const next = { ...state, guests: [...state.guests, ...newGuests] };
    const previous = state.plan?.ok ? state.plan.assignment : null;
    busyRef.current = true;
    setBusy(true);
    setNotice('Saving late family and solving with Lambda (SAM local)…');
    setSolverStatus('Lambda re-seat in progress…');
    try {
      const solved = await solveState(next, true);
      setState({ ...solved.state, plan: solved.result });
      const movedFromScratch = solved.result.comparison?.guests_moved_from_scratch ?? null;
      setScratchMoved(movedFromScratch);
      const moves = showResult(solved.result, previous, next.guests);
      setLateOpen(false);
      if (solved.source === 'lambda') {
        setSolverStatus(`Solved by Lambda (SAM local) · ${formatSolveTime(solved.result.solve_time_ms)}`);
      } else {
        setSolverStatus(`offline fallback · ${formatSolveTime(solved.result.solve_time_ms)}`);
      }
      if (solved.result.ok && previous) {
        const vsText = movedFromScratch !== null ? ` (vs ${movedFromScratch} moved from scratch)` : '';
        const accText = lateAccessible ? ', accessible' : '';
        setNotice(solved.source === 'offline'
          ? `Local Lambda unavailable: ${solved.error.message} Showing an offline fallback result.`
          : moves.length === 0
            ? `Late family (${size}${accText}) seated. No one else moved${vsText}.`
            : `Late family (${size}${accText}) seated. ${moves.length} guest${moves.length === 1 ? '' : 's'} moved${vsText}.`);
      } else if (solved.result.ok) {
        setNotice(solved.source === 'offline'
          ? `Local Lambda unavailable: ${solved.error.message} Showing an offline fallback result.`
          : `Late family (${size}) seated.`);
      } else {
        setNotice(solved.source === 'offline'
          ? `Local Lambda unavailable: ${solved.error.message} Showing an offline fallback result. ${solved.result.message}`
          : solved.result.message);
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function loadSample() {
    const next = sampleState();
    guestCounter.current = next.guests.length;
    setState(next);
    clearAnimation();
    setLastReseat(null);
    setScratchMoved(null);
    setViewMode('after');
    setSelectedTableId(null);
    setSolverStatus('Not solved · offline fallback available');
    setNotice(`${next.guests.length} sample guests and ${next.tables.length} sample tables loaded.`);
  }

  function loadDemoEvent() {
    const next = demoEventState();
    guestCounter.current = next.guests.length;
    setState(next);
    clearAnimation();
    setLastReseat(null);
    setScratchMoved(null);
    setViewMode('after');
    setSelectedTableId(null);
    setSolverStatus('Not solved · offline fallback available');
    const totalSeats = next.tables.reduce((s, t) => s + t.capacity, 0);
    const pct = Math.round((next.guests.length / totalSeats) * 1000) / 10;
    setNotice(`Demo event loaded: ${next.guests.length} synthetic guests, ${next.tables.length} tables (${totalSeats} seats, ${pct}% full).`);
  }

  function resetAll() {
    if (!window.confirm('Clear all guests, tables and the seating plan?')) return;
    setState(resetState());
    guestCounter.current = 0;
    clearAnimation();
    setLastReseat(null);
    setScratchMoved(null);
    setViewMode('after');
    setSelectedTableId(null);
    setQuery('');
    setSolverStatus('Not solved · offline fallback available');
    setNotice('Local data cleared.');
  }

  function selectGroup(row) {
    if (!row.tableIds.length) return;
    const q = query.trim().toLowerCase();
    if (q) {
      const match = state.guests.find((g) => g.group_id === row.groupId && g.name.toLowerCase().includes(q));
      const tid = match ? assignment[match.guest_id] : row.tableIds[0];
      if (tid) setSelectedTableId(tid);
    } else {
      setSelectedTableId(row.tableIds[0]);
    }
    setSheetOpen(false);
  }

  const canSeat = state.guests.length > 0 && state.tables.length > 0;

  return (
    <MotionConfig reducedMotion="user">
    <main className="app" aria-busy={busy}>
      <a className="skip-link" href="#main-content">Skip to floor plan</a>
      <header className="topbar">
        <h1>Shaadi Seating Solver</h1>
        <div className="actions">
          <button type="button" className="btn primary" onClick={seatEveryone} disabled={!canSeat || busy}>
            {busy ? 'Solving…' : state.plan?.ok ? 'Re-seat everyone' : 'Seat everyone'}
          </button>
          <button type="button" className="btn" onClick={() => setLateOpen((v) => !v)} aria-expanded={lateOpen} aria-controls="late-rsvp-panel" disabled={busy}>Late RSVP</button>
          <button type="button" className="btn" onClick={loadDemoEvent} disabled={busy}>Load demo event</button>
          <button type="button" className="btn" onClick={loadSample} disabled={busy}>Load sample</button>
          <button type="button" className="btn tertiary" onClick={resetAll} disabled={busy}>Clear all</button>
        </div>
      </header>

      <div className="banners">
        {lateOpen && (
          <form id="late-rsvp-panel" className="late-panel" onSubmit={submitLateFamily}>
            <label htmlFor="late-size">Family size</label>
            <input id="late-size" type="number" min="1" max="12" value={lateSize} onChange={(e) => setLateSize(e.target.value)} required />
            <label className="late-check">
              <input type="checkbox" checked={lateAccessible} onChange={(e) => setLateAccessible(e.target.checked)} />
              Needs accessible seating
            </label>
            <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Solving…' : 'Seat late family'}</button>
            <button type="button" className="btn btn-ivory" onClick={() => setLateOpen(false)} disabled={busy}>Cancel</button>
          </form>
        )}

        {notice && <div className={state.plan && !state.plan.ok ? 'notice error' : 'notice'} role="status" aria-live="polite">{notice}</div>}
        {state.plan && !state.plan.ok && state.plan.blocking_rule && (
          <div className="error-box" role="alert"><p>{state.plan.message}</p></div>
        )}
      </div>

      <div className="workspace" inert={busy}>
        <aside className={`rail${sheetOpen ? ' open' : ''}`} aria-label="Guest list and import">
          <button
            type="button"
            className="sheet-handle"
            aria-expanded={sheetOpen}
            aria-controls="guest-sheet"
            onClick={() => setSheetOpen((v) => !v)}
          >
            <span>Guests</span>
            <span className="count" aria-label={`${state.guests.length} guests`}>{state.guests.length}</span>
          </button>
          <div id="guest-sheet" className="sheet-body">
            <label className="field" htmlFor="guest-search">Find a guest</label>
            <input id="guest-search" type="search" name="guest-search" placeholder="Name or family…" autoComplete="off" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)} />
            <div className="guest-groups">
              {groupCards.length === 0 && <p className="empty">{state.guests.length ? 'No families match that search.' : 'No guests yet.'}</p>}
              {groupCards.map((row) => (
                <button
                  key={row.groupId}
                  type="button"
                  className={`group-row${row.tableIds.includes(selectedTableId) ? ' active' : ''}`}
                  onClick={() => selectGroup(row)}
                  disabled={!row.tableIds.length}
                >
                  <span className="group-name">
                    <span className="swatch" style={{ background: familyColor(row.groupId) }} aria-hidden="true" />
                    <span>{row.label}</span>
                  </span>
                  <span className="group-meta">
                    <span>{row.count} guest{row.count === 1 ? '' : 's'}</span>
                    <span>{row.tableLabel}</span>
                  </span>
                  {row.matchedName && query.trim() ? <span className="group-match">Match found</span> : null}
                </button>
              ))}
            </div>
            <details ref={setupRef} className="import-block setup-drawer">
              <summary>Set up</summary>
              <div className="setup-body">
                <FilePanel title="Add guests" hint="Columns: name, group_id, is_elder, needs_wheelchair, keep_apart_with." value={guestCsv} onChange={setGuestCsv} onApply={applyGuests} errors={guestErrors} sample={SAMPLE_GUEST_CSV} sampleLabel="Use sample guests" />
                <FilePanel title="Set tables" hint="Columns: name, capacity, is_accessible, is_warm." value={tableCsv} onChange={setTableCsv} onApply={applyTables} errors={tableErrors} sample={SAMPLE_TABLE_CSV} sampleLabel="Use sample tables" />
                <div className="import-block inner-add">
                  <p className="field">Add a table</p>
                  <TableForm onAdd={addTable} />
                </div>
              </div>
            </details>
          </div>
        </aside>

        <section className="floor-area" aria-labelledby="floor-title" id="main-content" tabIndex={-1}>
          <div className="floor-heading">
            <h2 id="floor-title">Venue floor</h2>
            <div className="floor-controls">
              {trails.length > 0 && (
                <div className="view-toggle" role="group" aria-label="Compare seating before and after re-seat">
                  <button
                    type="button"
                    className={`toggle-btn${viewMode === 'before' ? ' active' : ''}`}
                    aria-pressed={viewMode === 'before'}
                    onClick={() => setViewMode('before')}
                  >
                    {viewMode === 'before' && <motion.span layoutId="toggle-pill" className="toggle-pill" transition={{ duration: reduce ? 0 : 0.18, ease: 'easeOut' }} />}
                    <span className="toggle-label">Before</span>
                  </button>
                  <button
                    type="button"
                    className={`toggle-btn${viewMode === 'after' ? ' active' : ''}`}
                    aria-pressed={viewMode === 'after'}
                    onClick={() => setViewMode('after')}
                  >
                    {viewMode === 'after' && <motion.span layoutId="toggle-pill" className="toggle-pill" transition={{ duration: reduce ? 0 : 0.18, ease: 'easeOut' }} />}
                    <span className="toggle-label">After</span>
                  </button>
                </div>
              )}
              <div className="zoom-controls" aria-label="Zoom hall">
                <button type="button" className="btn zoom-btn" onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.2).toFixed(2)))} aria-label="Zoom out">-</button>
                <button type="button" className="btn zoom-btn" onClick={() => setZoom(1)} aria-label="Reset zoom to 100 percent">{Math.round(zoom * 100)}%</button>
                <button type="button" className="btn zoom-btn" onClick={() => setZoom((z) => Math.min(2, +(z + 0.2).toFixed(2)))} aria-label="Zoom in">+</button>
              </div>
            </div>
          </div>
          <div className="status-bar" role="status" aria-label="Seating status">
            <span className="metric"><strong className="metric-num">{seatedCount}</strong><span className="metric-label">seated</span></span>
            <span className="metric"><strong className={`metric-num${unmet ? ' broken' : ''}`}>{unmet}</strong><span className="metric-label">unmet wishes</span></span>
            <span className="metric"><strong className="metric-num">{movedCount}</strong><span className="metric-label">moved</span></span>
            <span className="solver-status" aria-live="polite">{solverStatus}</span>
          </div>
          <div className={`hall-wrap${selected ? ' has-panel' : ''}`}>
            <Hall
              state={state}
              layout={layout}
              seats={seats}
              assignment={assignment}
              animation={animation}
              movedIds={movedIds}
              trails={trails}
              viewMode={viewMode}
              selectedTableId={selectedTableId}
              onSelectTable={setSelectedTableId}
              reduce={reduce}
              zoom={zoom}
            />
            {!state.tables.length && (
              <motion.div
                className="floor-empty-card"
                initial={reduce ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: reduce ? 0 : 0.25, ease: 'easeOut' }}
              >
                <h3>Start your floor plan</h3>
                <p>Load the 12-table wedding sample or upload guest and table CSV files.</p>
                <div className="actions">
                  <button type="button" className="btn primary" onClick={loadSample}>Load sample</button>
                  <button type="button" className="btn btn-ivory" onClick={openCsvUpload}>Upload CSV</button>
                </div>
              </motion.div>
            )}
            <AnimatePresence>
              {selected && (
                <TablePanel
                  key={selected.table_id}
                  table={selected}
                  guests={selectedGuests}
                  moves={state.plan?.moves || []}
                  onClose={() => setSelectedTableId(null)}
                  reduce={reduce}
                />
              )}
            </AnimatePresence>
          </div>
          {state.plan?.ok && (
            <details className="moves-log" open={movedCount > 0}>
              <summary>
                Moved guests ({movedCount}){scratchMoved !== null ? ` · vs ${scratchMoved} from scratch` : ''}
              </summary>
              <MoveList moves={state.plan.moves || []} />
            </details>
          )}
        </section>
      </div>
    </main>
    </MotionConfig>
  );
}
