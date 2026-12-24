/* =============================================================================
   Weekly schedule.
   Desktop: a 7-day week grid. Phones: a day-by-day list (days with nothing on
   are hidden, except today). Recurring sessions, one-off events and
   "cancelled this week" / "changed this week" are all handled by
   expandSessions() in lib/dates.js.
   ============================================================================= */
import { h, link, fill } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { weekDates, addDays, startOfWeek, expandSessions, formatDate, formatTimeRange, formatWeekRange } from '../lib/dates.js';
import { sectionHead, section, emptyState } from './_shared.js';

const MAX_WEEKS_AHEAD = 26;

function sessionItem(o) {
  const s = o.session;
  const status = o.cancelled ? `Cancelled${o.note ? ` – ${o.note}` : ''}`
    : o.changed ? `Changed this week${o.note ? ` – ${o.note}` : ''}`
    : o.note;
  const title = s.link_url ? link(s.link_url, {}, s.title) : s.title;
  return h('li', {
    class: ['session', o.cancelled && 'is-cancelled', o.changed && 'is-changed'],
    style: { '--tag': s.colour },
  },
    h('span', { class: 'session-time' }, formatTimeRange(o.start, o.end)),
    h('span', { class: 'session-title' }, title),
    s.division ? h('span', { class: 'session-meta' }, s.division) : null,
    o.venue ? h('span', { class: 'session-meta' }, icon('map-pin'), o.venue) : null,
    status ? h('span', { class: 'status' }, status) : null);
}

export function render(data, ctx) {
  const sched = ctx.data.schedule || { sessions: [], exceptions: [] };
  const today = sched.today || ctx.today;
  const thisMonday = startOfWeek(today);
  let monday = thisMonday;

  const label = h('h3', { class: 'week-label', 'aria-live': 'polite' });
  const prev = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Previous week' }, icon('chevron-left'));
  const next = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Next week' }, icon('chevron-right'));
  const todayBtn = h('button', { class: 'btn btn-outline btn-small', type: 'button' }, 'This week');
  const week = h('div', { class: 'week' });
  const emptyNote = h('div', { class: 'schedule-empty-week' });

  const draw = () => {
    const days = weekDates(monday);
    const occ = expandSessions(sched.sessions, sched.exceptions, days[0], days[6]);
    label.textContent = monday === thisMonday ? `This week · ${formatWeekRange(monday)}` : formatWeekRange(monday);
    prev.disabled = monday <= thisMonday;   // the past isn't loaded
    next.disabled = monday >= addDays(thisMonday, MAX_WEEKS_AHEAD * 7);
    todayBtn.hidden = monday === thisMonday;

    fill(week, days.map((d) => {
      const items = occ.filter((o) => o.date === d);
      const isToday = d === today;
      return h('section', { class: ['day', isToday && 'is-today', !items.length && 'is-empty'], 'aria-label': formatDate(d, 'long') },
        h('h4', { class: 'day-head' },
          h('span', {}, formatDate(d, 'day')),
          h('span', { class: 'date' }, formatDate(d, 'dm')),
          isToday ? h('span', { class: 'today-pill' }, 'Today') : null),
        items.length ? h('ul', { class: 'day-list', role: 'list' }, items.map(sessionItem))
          : h('p', { class: 'day-empty' }, 'Nothing on'));
    }));
    fill(emptyNote, occ.length ? null : emptyState('No sessions scheduled this week.', 'calendar'));
  };

  prev.addEventListener('click', () => { monday = addDays(monday, -7); draw(); });
  next.addEventListener('click', () => { monday = addDays(monday, 7); draw(); });
  todayBtn.addEventListener('click', () => { monday = thisMonday; draw(); });
  draw();

  return section('light', 'schedule',
    sectionHead(data),
    h('div', { class: 'toolbar' }, prev, label, next, h('span', { class: 'spacer' }), todayBtn),
    week,
    emptyNote,
    h('p', { class: 'hint', style: { marginTop: '1rem', fontSize: 'var(--fs-sm)', color: 'var(--c-muted)' } },
      'All times are Central Coast time (AEST/AEDT).'));
}
