// Small CSV parser + row validation for guest and table uploads.

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const src = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i += 1; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c === '\r') { /* ignore */ }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((cell) => String(cell).trim() !== ''));
}

function headerMap(headers) {
  return headers.map((h) => String(h).trim().toLowerCase().replace(/[\s_-]+/g, ''));
}

function getCell(row, map, name) {
  const idx = map.indexOf(name);
  return idx === -1 ? '' : String(row[idx] || '').trim();
}

function bool(value) {
  const v = String(value).trim().toLowerCase();
  return ['1', 'true', 'yes', 'y'].includes(v);
}

export function parseGuestCsv(text, existingGuests = []) {
  const rows = parseCsv(text);
  if (rows.length < 2) return { rows: [], errors: [{ row: 0, field: 'file', message: 'Add a header row and at least one guest row.' }] };
  const map = headerMap(rows[0]);
  const required = ['name', 'groupid'];
  const missing = required.filter((r) => !map.includes(r));
  if (missing.length) {
    return { rows: [], errors: missing.map((f) => ({ row: 1, field: f, message: `Missing column: ${f}` })) };
  }
  const errors = [];
  const rowsOut = [];
  const seen = new Set(existingGuests.map((g) => String(g.guest_id).trim()));
  rows.slice(1).forEach((row, i) => {
    const line = i + 2;
    const name = getCell(row, map, 'name');
    const groupId = getCell(row, map, 'groupid') || getCell(row, map, 'family');
    const guestId = getCell(row, map, 'guestid') || `g${Date.now()}_${line}`;
    if (!name) errors.push({ row: line, field: 'name', message: 'Name is required.' });
    if (!groupId) errors.push({ row: line, field: 'group_id', message: 'Family or group is required.' });
    if (seen.has(guestId)) errors.push({ row: line, field: 'guest_id', message: 'Guest ID is already used.' });
    seen.add(guestId);
    const keepApart = getCell(row, map, 'keepapartwith') || getCell(row, map, 'keepapart');
    rowsOut.push({
      line,
      guest_id: guestId,
      name,
      group_id: groupId,
      is_elder: bool(getCell(row, map, 'iselder') || getCell(row, map, 'elder')),
      needs_wheelchair: bool(getCell(row, map, 'needswheelchair') || getCell(row, map, 'wheelchair')),
      keep_apart_with: keepApart ? [keepApart] : [],
    });
  });
  return { rows: rowsOut, errors };
}

export function parseTableCsv(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) return { rows: [], errors: [{ row: 0, field: 'file', message: 'Add a header row and at least one table row.' }] };
  const map = headerMap(rows[0]);
  const required = ['name', 'capacity'];
  const missing = required.filter((r) => !map.includes(r));
  if (missing.length) return { rows: [], errors: missing.map((f) => ({ row: 1, field: f, message: `Missing column: ${f}` })) };
  const errors = [];
  const rowsOut = [];
  const seen = new Set();
  rows.slice(1).forEach((row, i) => {
    const line = i + 2;
    const name = getCell(row, map, 'name');
    const capacityRaw = getCell(row, map, 'capacity');
    const capacity = Number(capacityRaw);
    const tableId = getCell(row, map, 'tableid') || `t${line - 1}`;
    if (!name) errors.push({ row: line, field: 'name', message: 'Table name is required.' });
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 50) errors.push({ row: line, field: 'capacity', message: 'Capacity must be a whole number from 1 to 50.' });
    if (seen.has(tableId)) errors.push({ row: line, field: 'table_id', message: 'Table ID is already used.' });
    seen.add(tableId);
    rowsOut.push({
      line,
      table_id: tableId,
      name,
      capacity: Number.isInteger(capacity) ? capacity : 0,
      is_accessible: bool(getCell(row, map, 'isaccessible') || getCell(row, map, 'accessible')),
      is_warm: bool(getCell(row, map, 'iswarm') || getCell(row, map, 'warm')),
    });
  });
  return { rows: rowsOut, errors };
}
