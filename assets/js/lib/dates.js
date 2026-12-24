/* =============================================================================
   Dates and times - always Central Coast local time (Australia/Sydney).
   -----------------------------------------------------------------------------
   The database stores plain local dates ('2026-12-25') and times ('17:30').
   We never convert them through the visitor's own time zone: dates are handled
   as 'YYYY-MM-DD' strings, and the only time-zone-aware step is working out
   what "today" is in Sydney. This keeps AEST/AEDT changes painless and means a
   visitor in Perth still sees Sydney times.
   ============================================================================= */

const TZ = 'Australia/Sydney';
const LOCALE = 'en-AU';
const DAY_MS = 86_400_000;

/** Today's date in Sydney as 'YYYY-MM-DD'. `now` is injectable for tests. */
export function todayISO(now = new Date()) {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(now);
}

/** Current Sydney time as 'HH:MM' (24h). */
export function nowTime(now = new Date()) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(now);
}

// 'YYYY-MM-DD' <-> UTC midnight timestamp (UTC so no DST surprises).
const toMs = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const fromMs = (ms) => new Date(ms).toISOString().slice(0, 10);

export function isISODate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && fromMs(toMs(s)) === s;
}

export function addDays(iso, n) { return fromMs(toMs(iso) + n * DAY_MS); }

export function daysBetween(a, b) { return Math.round((toMs(b) - toMs(a)) / DAY_MS); }

/**
 * A date typed by a person -> 'YYYY-MM-DD' or null.
 * Accepts Australian day/month order ('12/4/26', '12/04/2026') and ISO.
 */
export function parseDateInput(text) {
  const t = String(text || '').trim();
  if (isISODate(t)) return t;
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(t);
  if (!m) return null;
  const year = m[3].length === 2 ? 2000 + +m[3] : +m[3];
  const iso = `${year}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return isISODate(iso) ? iso : null;
}

/**
 * A time typed by a person -> 'HH:MM' (24h) or null.
 * '5pm', '5:30 pm', '6.55pm', '17:30', '0900', '7' (= 7 am) all work.
 */
export function parseTimeInput(text) {
  const t = String(text || '').trim().toLowerCase().replace(/\s+/g, '');
  const m = /^(\d{1,2})(?:[:.]?(\d{2}))?(am|pm|a|p)?$/.exec(t);
  if (!m) return null;
  let hh = +m[1];
  const mm = m[2] ? +m[2] : 0;
  const ampm = m[3]?.[0];
  if (mm > 59) return null;
  if (ampm) {
    if (hh < 1 || hh > 12) return null;
    hh = (hh % 12) + (ampm === 'p' ? 12 : 0);
  } else if (hh > 23) return null;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/** '18:55' -> 1135 (minutes after midnight). */
export const minutesOf = (hhmm) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);

/** Add minutes to 'HH:MM', staying within the same day (00:00-23:59). */
export function addMinutes(hhmm, mins) {
  const total = Math.min(23 * 60 + 59, Math.max(0, minutesOf(hhmm) + mins));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** ISO weekday: 1 = Monday ... 7 = Sunday. */
export function weekday(iso) { return ((new Date(toMs(iso)).getUTCDay() + 6) % 7) + 1; }

/** Monday of the week containing `iso`. */
export function startOfWeek(iso) { return addDays(iso, 1 - weekday(iso)); }

/** The 7 dates Mon..Sun of the week containing `iso`. */
export function weekDates(iso) {
  const mon = startOfWeek(iso);
  return Array.from({ length: 7 }, (_, i) => addDays(mon, i));
}

// ---- Formatting ------------------------------------------------------------

/** '17:30' -> '5:30 pm', '09:00' -> '9 am' (short) or '9:00 am'. */
export function formatTime(hhmm, { short = false } = {}) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'pm' : 'am';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  if (short && m === 0) return `${h12} ${suffix}`;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function formatTimeRange(start, end) {
  return end ? `${formatTime(start)} – ${formatTime(end)}` : formatTime(start);
}

/**
 * Format a 'YYYY-MM-DD' date. Styles:
 *   'short'   Sun 12 Apr
 *   'long'    Sunday 12 April 2026
 *   'day'     Sunday
 *   'dayShort' Sun
 *   'dm'      12 Apr
 */
export function formatDate(iso, style = 'short') {
  if (!isISODate(iso)) return '';
  const opts = {
    short:    { weekday: 'short', day: 'numeric', month: 'short' },
    long:     { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
    day:      { weekday: 'long' },
    dayShort: { weekday: 'short' },
    dm:       { day: 'numeric', month: 'short' },
  }[style] || {};
  // Format in UTC because toMs() gives UTC midnight for that calendar date.
  return new Intl.DateTimeFormat(LOCALE, { ...opts, timeZone: 'UTC' }).format(new Date(toMs(iso))).replace(',', '');
}

/** 'Mon 21 – Sun 27 Dec 2026' style label for a week. */
export function formatWeekRange(iso) {
  const [mon, , , , , , sun] = weekDates(iso);
  const sameMonth = mon.slice(5, 7) === sun.slice(5, 7);
  const left = sameMonth ? formatDate(mon, 'short').replace(/ \w+$/, '') : formatDate(mon, 'short');
  return `${left} – ${formatDate(sun, 'short')} ${sun.slice(0, 4)}`;
}

// ---- Schedule --------------------------------------------------------------

/**
 * Turn sessions (weekly or one-off) plus exceptions into the actual list of
 * occurrences between two dates (inclusive).
 *
 * session:   { id, title, kind: 'weekly'|'once', weekday 1-7, start_date, end_date,
 *              start_time 'HH:MM', end_time, venue, ... }
 * exception: { session_id, date, cancelled, start_time?, end_time?, venue?, note }
 *
 * Returns [{ session, date, start, end, venue, cancelled, changed, note, exception }]
 * sorted by date then start time. Cancelled occurrences are kept (so the page
 * can show "Cancelled this week") - filter them out if you don't want them.
 */
export function expandSessions(sessions = [], exceptions = [], from, to) {
  const exByKey = new Map(exceptions.map((e) => [`${e.session_id}|${e.date}`, e]));
  const out = [];

  for (const s of sessions) {
    const dates = [];
    if (s.kind === 'once') {
      if (s.start_date >= from && s.start_date <= to) dates.push(s.start_date);
    } else {
      // First matching weekday on/after max(from, start_date).
      let d = s.start_date > from ? s.start_date : from;
      d = addDays(d, (s.weekday - weekday(d) + 7) % 7);
      const last = s.end_date && s.end_date < to ? s.end_date : to;
      for (; d <= last; d = addDays(d, 7)) dates.push(d);
    }

    for (const date of dates) {
      const ex = exByKey.get(`${s.id}|${date}`);
      const start = ex?.start_time || s.start_time;
      const end = ex?.end_time || s.end_time;
      const venue = ex?.venue || s.venue;
      out.push({
        session: s,
        date,
        start,
        end,
        venue,
        cancelled: Boolean(ex?.cancelled),
        changed: Boolean(ex && !ex.cancelled && (start !== s.start_time || end !== s.end_time || venue !== s.venue)),
        note: ex?.note || '',
        exception: ex || null,
      });
    }
  }

  return out.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

// ---- Draws -----------------------------------------------------------------

/**
 * Pick the round to show first:
 *   1. a round played in the current week (Mon-Sun, Sydney time), else
 *   2. the next upcoming round, else
 *   3. the most recent past round.
 * `rounds` must have `play_date`. Returns the index, or -1 if there are none.
 */
export function defaultRoundIndex(rounds = [], today = todayISO()) {
  if (!rounds.length) return -1;
  const sorted = rounds.map((r, i) => ({ d: r.play_date, i })).sort((a, b) => a.d.localeCompare(b.d));
  const [mon, sun] = [startOfWeek(today), addDays(startOfWeek(today), 6)];
  const thisWeek = sorted.find((r) => r.d >= mon && r.d <= sun);
  if (thisWeek) return thisWeek.i;
  const upcoming = sorted.find((r) => r.d > today);
  if (upcoming) return upcoming.i;
  return sorted[sorted.length - 1].i;
}
