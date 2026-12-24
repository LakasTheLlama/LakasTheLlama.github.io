/* =============================================================================
   CSV reading and writing (RFC 4180: quotes, commas and line breaks in cells).
   Used for "Import from Google Sheet" and the "Export CSV" buttons.
   ============================================================================= */

/** Text -> array of rows (arrays of strings). Blank lines are skipped. */
export function parseCSV(text) {
  const s = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

/**
 * Objects -> CSV text with a header row. columns: [{ key, label, get? }].
 * Cells starting with = + - @ are prefixed with ' so spreadsheet apps don't
 * run them as formulas (data typed into public forms ends up in this file).
 */
export function toCSV(items, columns) {
  const esc = (v) => {
    let t = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
    return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const lines = [columns.map((c) => esc(c.label)).join(',')];
  for (const item of items) lines.push(columns.map((c) => esc(c.get ? c.get(item) : item[c.key])).join(','));
  return `${lines.join('\r\n')}\r\n`;
}
