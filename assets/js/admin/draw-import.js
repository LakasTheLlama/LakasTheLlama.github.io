/* =============================================================================
   Draw import: turns a spreadsheet (CSV) into rounds of games.
   -----------------------------------------------------------------------------
   Two layouts are understood, matched by the headings in the first row:

   1. The club's existing Google Sheet ("grid"):
        Date    | Time    | Court 1 (near entrance)            | Court 2 | Court 3
        12/4/26 | 5:00 PM | Hugo's v Pookies duty Red Devils   | ...     | ...
                | 6:55 PM | ...
      The date only needs to be on the first row of each week.

   2. One game per row ("list"):
        Date | Time | Court | Team A (or Home) | Team B (or Away) | Duty | Score A | Score B

   Pure functions only (no browser APIs) so they can be unit-tested.
   ============================================================================= */
import { parseDateInput, parseTimeInput } from '../lib/dates.js';

/** "Hugo's v Pookies duty Red Devils" -> { team_a, team_b, duty_team } or null. */
export function parseMatchText(text) {
  const t = String(text || '').trim().replace(/\s+/g, ' ');
  const m = /^(.+?)\s+(?:v|vs|versus)\.?\s+(.+?)(?:(?:\s+|\s*[([,;-]\s*)duty\b\s*:?\s*(.+?)\s*[)\]]?)?$/i.exec(t);
  if (!m) return null;
  return { team_a: m[1].trim(), team_b: m[2].trim(), duty_team: (m[3] || '').trim() };
}

const score = (v) => (/^\s*\d{1,3}\s*$/.test(v ?? '') ? parseInt(v, 10) : null);

function classify(heading) {
  const h = heading.trim().toLowerCase();
  if (/score|points|pts|sets/.test(h)) return /(\bb\b|2|away|visitor|opp)/.test(h) ? 'score_b' : 'score_a';
  if (/^court\s*(\d+|[a-z])\b/.test(h)) return 'grid_court';
  if (/duty|referee|\bref\b/.test(h)) return 'duty';
  if (/away|visitor|opponent|team\s*b\b|team\s*2/.test(h)) return 'team_b';
  if (/home|team\s*a\b|team\s*1|^team$/.test(h)) return 'team_a';
  if (/match|game|fixture/.test(h)) return 'match';
  if (/date|day/.test(h)) return 'date';
  if (/time|start/.test(h)) return 'time';
  if (/court|venue|location/.test(h)) return 'court';
  if (/result|note/.test(h)) return 'result_note';
  if (/round|week/.test(h)) return 'round_name';
  return null;
}

const blankFixture = () => ({
  start_time: null, court: '', team_a: '', team_b: '', duty_team: '',
  score_a: null, score_b: null, result_note: '',
});

/**
 * rows (from parseCSV) -> { rounds: [{ play_date|null, name, fixtures }], warnings: [] }.
 * Throws a plain-English Error when the layout isn't recognised.
 */
export function sheetToRounds(rows) {
  if (!rows?.length) throw new Error('The sheet is empty.');
  const head = rows[0].map((c) => c.trim());
  const col = {};
  const courts = [];
  head.forEach((hd, i) => {
    const kind = classify(hd);
    if (kind === 'grid_court') courts.push({ i, name: hd.replace(/\s*\(.*\)\s*$/, '').trim() });
    else if (kind && !(kind in col)) col[kind] = i;
  });

  const grid = courts.length > 0 && 'time' in col;
  const list = ('team_a' in col && 'team_b' in col) || 'match' in col;
  if (!grid && !list) {
    throw new Error('We couldn\'t find the columns we need. The first row should have headings like '
      + '"Date, Time, Court 1, Court 2" or "Date, Time, Court, Team A, Team B".');
  }

  const warnings = [];
  const groups = new Map();      // date|'' -> round
  let current = null;
  const roundFor = (date, name) => {
    const key = date || '';
    if (!groups.has(key)) groups.set(key, { play_date: date, name: name || '', fixtures: [] });
    const r = groups.get(key);
    if (!r.name && name) r.name = name;
    return r;
  };
  const cell = (row, kind) => (kind in col ? (row[col[kind]] ?? '').trim() : '');

  rows.slice(1).forEach((row, idx) => {
    const line = idx + 2;   // spreadsheet row number
    const rawDate = cell(row, 'date');
    if (rawDate) {
      const d = parseDateInput(rawDate);
      if (d) current = d;
      else warnings.push(`Row ${line}: "${rawDate}" isn't a date we understand (use day/month/year), so the row was skipped.`);
      if (!d) return;
    }
    const round = roundFor(current, cell(row, 'round_name'));
    const rawTime = cell(row, 'time');
    const time = parseTimeInput(rawTime);
    if (rawTime && !time) warnings.push(`Row ${line}: couldn't read the time "${rawTime}".`);

    if (grid) {
      for (const c of courts) {
        const text = (row[c.i] ?? '').trim();
        if (!text) continue;
        const match = parseMatchText(text);
        if (!match) {
          warnings.push(`Row ${line}, ${c.name}: "${text}" isn't in the "Team v Team duty Team" form, so it was skipped.`);
          continue;
        }
        round.fixtures.push({ ...blankFixture(), start_time: time, court: c.name, ...match });
      }
      return;
    }

    let teams = { team_a: cell(row, 'team_a'), team_b: cell(row, 'team_b'), duty_team: cell(row, 'duty') };
    if (!teams.team_a && !teams.team_b && cell(row, 'match')) {
      const match = parseMatchText(cell(row, 'match'));
      if (!match) { warnings.push(`Row ${line}: couldn't read "${cell(row, 'match')}".`); return; }
      teams = { ...match, duty_team: teams.duty_team || match.duty_team };
    }
    if (!teams.team_a && !teams.team_b) return;
    round.fixtures.push({
      ...blankFixture(), ...teams, start_time: time, court: cell(row, 'court'),
      score_a: score(cell(row, 'score_a')), score_b: score(cell(row, 'score_b')),
      result_note: cell(row, 'result_note'),
    });
  });

  const rounds = [...groups.values()].filter((r) => r.fixtures.length);
  if (!rounds.length) throw new Error('No games were found in the sheet.');
  rounds.sort((a, b) => String(a.play_date).localeCompare(String(b.play_date)));
  return { rounds, warnings };
}

/** Name for a new round that continues the numbering: 'Week 6' -> 'Week 7'. */
export function nextRoundName(rounds = []) {
  let best = null;
  for (const r of rounds) {
    const m = /^(.*?)(\d+)\s*$/.exec(r.name || '');
    if (m && (!best || +m[2] > best.n)) best = { prefix: m[1], n: +m[2] };
  }
  return best ? `${best.prefix}${best.n + 1}` : `Round ${rounds.length + 1}`;
}
