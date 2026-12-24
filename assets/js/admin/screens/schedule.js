/* =============================================================================
   Schedule planner.
   -----------------------------------------------------------------------------
   Desktop: a week grid. Drag on an empty spot to add a session, drag a session
   to move it, drag its bottom edge to change the finish time. Phones: a list of
   days. Everything can also be done with the keyboard: every session is a
   button that opens the same set of actions, and "Add session" opens a form.

   Weekly sessions repeat. Changing one week only (cancel, different time or
   venue) adds an "exception" for that date and leaves the series alone.
   ============================================================================= */
import { h, fill } from '../../lib/dom.js';
import { icon } from '../../lib/icons.js';
import {
  todayISO, startOfWeek, addDays, weekDates, weekday, formatDate, formatWeekRange, formatTimeRange,
  minutesOf, addMinutes, formatTime,
} from '../../lib/dates.js';
import { sb, q } from '../api.js';
import { loadOccurrences, normSession } from '../schedule-data.js';
import {
  pageHeader, button, toast, confirmDialog, formDialog, openDialog, loading, errorBox,
} from '../ui.js';

const HOUR_PX = 52;
const SNAP = 15;                       // minutes
const PX_PER_MIN = HOUR_PX / 60;
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const hhmm = (mins) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

/** Lay out overlapping sessions side by side: returns Map(occ -> {col, cols}). */
function lanes(list) {
  const out = new Map();
  const sorted = [...list].sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end));
  let cluster = [];
  let clusterEnd = '';
  const flush = () => {
    const cols = [];
    for (const o of cluster) {
      let c = cols.findIndex((end) => end <= o.start);
      if (c === -1) { c = cols.length; cols.push(''); }
      cols[c] = o.end;
      out.set(o, { col: c });
    }
    for (const o of cluster) out.get(o).cols = cols.length;
    cluster = [];
  };
  for (const o of sorted) {
    if (cluster.length && o.start >= clusterEnd) flush();
    if (!cluster.length) clusterEnd = o.end;
    cluster.push(o);
    if (o.end > clusterEnd) clusterEnd = o.end;
  }
  if (cluster.length) flush();
  return out;
}

export function sessionFields() {
  return [
    { name: 'title', label: 'Name', required: true, maxlength: 80, placeholder: 'e.g. Beginners Training' },
    { name: 'division', label: 'Group', maxlength: 60, half: true, placeholder: 'e.g. Juniors, Social, Reps' },
    { name: 'venue', label: 'Venue', maxlength: 120, half: true, placeholder: 'e.g. Niagara Park Stadium' },
    { name: 'kind', label: 'How often?', type: 'radio', required: true,
      options: [{ value: 'weekly', label: 'Every week' }, { value: 'once', label: 'One-off event' }] },
    { name: 'weekday', label: 'Day', type: 'select', half: true, number: true, showIf: (v) => v.kind === 'weekly',
      options: DAYS.map((d, i) => ({ value: i + 1, label: d })) },
    { name: 'start_date', label: 'First week', type: 'date', half: true, showIf: (v) => v.kind === 'weekly',
      hint: 'It won\'t show before this date.' },
    { name: 'once_date', label: 'Date', type: 'date', required: true, showIf: (v) => v.kind === 'once' },
    { name: 'start_time', label: 'Starts', type: 'time', required: true, half: true },
    { name: 'end_time', label: 'Finishes', type: 'time', required: true, half: true,
      validate: (v, all) => (v && all.start_time && v <= all.start_time ? 'The finish time must be after the start time.' : '') },
    { name: 'end_date', label: 'Last week', type: 'date', showIf: (v) => v.kind === 'weekly',
      hint: 'Leave blank if it carries on. Set it to end a season without deleting the session.',
      validate: (v, all) => (v && all.start_date && v < all.start_date ? 'The last week can\'t be before the first week.' : '') },
    { name: 'colour', label: 'Colour on the timetable', type: 'colour' },
    { name: 'description', label: 'Description', type: 'textarea', rows: 3, maxlength: 600,
      hint: 'Who it\'s for and anything to bring, e.g. "Ages 12-17. Bring water and runners."' },
    { name: 'link_url', label: 'More info link', type: 'url', hint: 'e.g. the registration page for this session.' },
    { name: 'is_visible', label: 'Show on the website', type: 'switch' },
  ];
}

export function sessionToRow(v) {
  return {
    title: v.title, division: v.division, venue: v.venue, kind: v.kind, colour: v.colour,
    weekday: v.kind === 'weekly' ? v.weekday : null,
    start_date: v.kind === 'once' ? v.once_date : (v.start_date || todayISO()),
    end_date: v.kind === 'weekly' ? v.end_date : null,
    start_time: v.start_time, end_time: v.end_time,
    description: v.description, link_url: v.link_url, is_visible: v.is_visible,
  };
}

export default {
  title: 'Schedule',
  async render(main) {
    let weekStart = startOfWeek(todayISO());
    let sessions = [];
    let occurrences = [];
    let suppressClick = false;

    const label = h('h2', { class: 'week-label', 'aria-live': 'polite' });
    const prev = button('Previous week', { kind: 'outline', small: true, icon: 'chevron-left', onClick: () => go(-7) });
    const next = button('Next week', { kind: 'outline', small: true, icon: 'chevron-right', onClick: () => go(7) });
    const thisWeek = button('This week', { kind: 'ghost', small: true, onClick: () => go(0) });
    next.append(next.querySelector('svg'));   // arrow after the words
    const planner = h('div', { class: 'planner-wrap' }, loading());
    const seriesBox = h('section', { class: 'panel series', 'aria-labelledby': 'series-h' });

    main.append(
      pageHeader('Schedule', 'Training, competitions and events shown on the Play page. Changes go live as soon as you save.',
        button('Add session', { icon: 'plus', onClick: () => editSession(null, {}) })),
      h('div', { class: 'toolbar week-bar' }, prev, label, thisWeek, next),
      h('p', { class: 'small muted planner-tip' }, icon('info'),
        'Tip: drag on an empty spot to add a session, drag a session to move it, or drag its bottom edge to change the finish time. Click a session to cancel or change just one week.'),
      planner, seriesBox);

    function go(days) { weekStart = days ? addDays(weekStart, days) : startOfWeek(todayISO()); load(); }

    async function load() {
      label.textContent = formatWeekRange(weekStart);
      thisWeek.hidden = weekStart === startOfWeek(todayISO());
      // Remember which session had focus so it can be focused again after redrawing.
      const a = document.activeElement;
      const focusKey = a?.dataset?.id && a.dataset.date ? `[data-id="${a.dataset.id}"][data-date="${a.dataset.date}"]` : null;
      try {
        ({ sessions, occurrences } = await loadOccurrences(weekStart, addDays(weekStart, 6)));
        draw();
        drawSeries();
        if (focusKey) [...planner.querySelectorAll(focusKey)].find((el) => el.offsetParent)?.focus();
      } catch (e) { fill(planner, errorBox(e.message, load)); }
    }

    // ---- Week grid + day list -------------------------------------------------------
    function draw() {
      const dates = weekDates(weekStart);
      const today = todayISO();
      const startHour = Math.min(7, ...occurrences.map((o) => Math.floor(minutesOf(o.start) / 60)));
      const endHour = Math.min(24, Math.max(22, ...occurrences.map((o) => Math.ceil(minutesOf(o.end) / 60) + 1)));
      const height = (endHour - startHour) * HOUR_PX;
      const minTop = startHour * 60;

      const cols = dates.map((date, i) => {
        const list = occurrences.filter((o) => o.date === date);
        const lay = lanes(list);
        const col = h('div', { class: ['planner-day', date === today && 'is-today'], style: { height: `${height}px` }, dataset: { date } },
          list.map((o) => {
            const { col: c, cols: n } = lay.get(o);
            const ev = eventButton(o, 'planner-event');
            ev.style.top = `${(minutesOf(o.start) - minTop) * PX_PER_MIN}px`;
            ev.style.height = `${Math.max(22, (minutesOf(o.end) - minutesOf(o.start)) * PX_PER_MIN - 2)}px`;
            ev.style.left = `calc(${(c / n) * 100}% + 2px)`;
            ev.style.width = `calc(${100 / n}% - 4px)`;
            if (!o.cancelled) ev.append(h('span', { class: 'resize-handle', 'aria-hidden': 'true' }));
            return ev;
          }));
        col.addEventListener('pointerdown', (e) => pointerDown(e, col, i, minTop, startHour, endHour));
        return col;
      });

      const grid = h('div', { class: 'planner', style: { '--hour': `${HOUR_PX}px` } },
        h('div', { class: 'planner-corner' }),
        dates.map((d) => h('div', { class: ['planner-head', d === today && 'is-today'] },
          h('span', {}, formatDate(d, 'dayShort')), h('strong', {}, formatDate(d, 'dm')))),
        h('div', { class: 'planner-hours', style: { height: `${height}px` } },
          Array.from({ length: endHour - startHour }, (_, k) => h('span', { style: { top: `${k * HOUR_PX}px` } },
            formatTime(hhmm((startHour + k) * 60), { short: true })))),
        cols);

      const dayList = h('div', { class: 'day-list' }, dates.map((date) => {
        const list = occurrences.filter((o) => o.date === date);
        return h('section', { class: ['day-card', date === today && 'is-today'], 'aria-label': formatDate(date, 'long') },
          h('h3', {}, formatDate(date, 'day'), ' ', h('span', { class: 'muted' }, formatDate(date, 'dm')), date === today ? h('span', { class: 'chip is-info' }, 'Today') : null),
          list.length ? h('ul', { role: 'list' }, list.map((o) => h('li', {}, eventButton(o, 'day-event')))) : h('p', { class: 'muted small' }, 'Nothing on.'),
          button('Add on this day', { kind: 'ghost', small: true, icon: 'plus',
            onClick: () => editSession(null, { kind: 'once', once_date: date, weekday: weekday(date), start_date: date }) }));
      }));

      fill(planner, grid, dayList);
    }

    function eventButton(o, cls) {
      const s = o.session;
      return h('button', {
        type: 'button', class: [cls, o.cancelled && 'is-cancelled', o.changed && 'is-changed', !s.is_visible && 'is-hidden-session'],
        style: { '--ev': s.colour }, dataset: { id: s.id, date: o.date },
        onclick: () => { if (suppressClick) { suppressClick = false; return; } occurrenceDialog(o); },
      },
      h('span', { class: 'ev-title' }, s.title),
      h('span', { class: 'ev-time' }, formatTimeRange(o.start, o.end)),
      o.venue ? h('span', { class: 'ev-venue' }, o.venue) : null,
      h('span', { class: 'sr-only' }, `, ${formatDate(o.date, 'long')}`),
      o.cancelled ? h('span', { class: 'ev-flag' }, 'Cancelled') : o.changed ? h('span', { class: 'ev-flag' }, 'Changed this week') : null,
      !s.is_visible ? h('span', { class: 'ev-flag' }, 'Hidden') : null);
    }

    // ---- Dragging -----------------------------------------------------------------------
    function pointerDown(e, col, dayIndex, minTop, startHour, endHour) {
      if (e.button !== 0 || e.pointerType === 'touch') return;   // touch: use the buttons/forms
      const evEl = e.target.closest('.planner-event');
      const resizing = Boolean(e.target.closest('.resize-handle'));
      const grid = col.parentElement;
      const dayCols = [...grid.querySelectorAll('.planner-day')];
      const colRect = col.getBoundingClientRect();
      const toMin = (y, rect) => Math.round(((y - rect.top) / PX_PER_MIN + minTop) / SNAP) * SNAP;
      const clampMin = (m) => Math.max(startHour * 60, Math.min(endHour * 60, m));
      const startY = e.clientY;
      const startX = e.clientX;
      let moved = false;
      let ghost = null;
      let result = null;

      const occ = evEl ? occurrences.find((o) => o.session.id === evEl.dataset.id && o.date === evEl.dataset.date) : null;
      if (occ?.cancelled) return;
      const duration = occ ? minutesOf(occ.end) - minutesOf(occ.start) : 60;
      const grabOffset = occ ? toMin(startY, colRect) - minutesOf(occ.start) : 0;
      const anchor = clampMin(toMin(startY, colRect));

      const place = (targetCol, s, en) => {
        if (!ghost) {
          ghost = h('div', { class: 'planner-ghost', style: { '--ev': occ?.session.colour || 'var(--c-primary)' } });
        }
        if (ghost.parentElement !== targetCol) targetCol.append(ghost);
        ghost.style.top = `${(s - minTop) * PX_PER_MIN}px`;
        ghost.style.height = `${(en - s) * PX_PER_MIN}px`;
        ghost.textContent = formatTimeRange(hhmm(s), hhmm(en));
      };

      const onMove = (ev) => {
        if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return;
        moved = true;
        if (!occ) {                                   // drawing a new session
          const m = clampMin(toMin(ev.clientY, colRect));
          const s = Math.min(anchor, m);
          const en = Math.max(anchor + SNAP, m);
          place(col, s, en);
          result = { date: col.dataset.date, start: hhmm(s), end: hhmm(en) };
        } else if (resizing) {
          const s = minutesOf(occ.start);
          const en = Math.max(s + SNAP, clampMin(toMin(ev.clientY, colRect)));
          place(col, s, en);
          result = { date: occ.date, start: occ.start, end: hhmm(en) };
        } else {                                      // moving
          const target = dayCols.find((c) => { const r = c.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX < r.right; }) || col;
          const s = clampMin(toMin(ev.clientY, target.getBoundingClientRect()) - grabOffset);
          const en = Math.min(endHour * 60, s + duration);
          place(target, en - duration, en);
          result = { date: target.dataset.date, start: hhmm(en - duration), end: hhmm(en) };
          evEl.classList.add('is-dragging');
        }
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        ghost?.remove();
        evEl?.classList.remove('is-dragging');
        if (!occ && !moved) {                         // a click on an empty spot: one hour from there
          result = { date: col.dataset.date, start: hhmm(anchor), end: addMinutes(hhmm(anchor), 60) };
        }
        if (!result) return;
        if (occ) {
          suppressClick = true;
          setTimeout(() => { suppressClick = false; }, 0);
          if (result.date === occ.date && result.start === occ.start && result.end === occ.end) return;
          applyChange(occ, result);
        } else {
          editSession(null, { kind: 'weekly', weekday: dayIndex + 1, start_date: result.date, once_date: result.date,
            start_time: result.start, end_time: result.end });
        }
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      e.preventDefault();                         // no text selection while dragging...
      evEl?.focus({ preventScroll: true });       // ...but still focus the session, as a click would
    }

    /** Ask "every week or just this week?" for a weekly session. */
    function chooseScope(o, what) {
      return new Promise((resolve) => {
        let choice = null;
        const pick = (c) => () => { choice = c; d.close(c); };
        const d = openDialog({
          title: `${what} ${o.session.title}`, size: 'sm',
          body: h('div', { class: 'modal-body' }, h('p', {}, `This session repeats every ${DAYS[o.session.weekday - 1]}. What would you like to change?`)),
          footer: [
            button('Cancel', { kind: 'outline', onClick: pick(null) }),
            button(`Only ${formatDate(o.date, 'short')}`, { kind: 'outline', onClick: pick('one') }),
            button('Every week', { onClick: pick('all') }),
          ],
          onClose: () => resolve(choice),
        });
      });
    }

    async function applyChange(o, r) {
      const s = o.session;
      try {
        if (s.kind === 'once') {
          await q(sb.from('schedule_sessions').update({ start_date: r.date, start_time: r.start, end_time: r.end }).eq('id', s.id));
          toast(`${s.title} moved to ${formatDate(r.date, 'short')}, ${formatTimeRange(r.start, r.end)}.`);
        } else {
          const scope = await chooseScope(o, r.date === o.date && r.start === o.start ? 'Change the finish time of' : 'Move');
          if (!scope) { draw(); return; }
          if (scope === 'all') {
            await q(sb.from('schedule_sessions').update({ weekday: weekday(r.date), start_time: r.start, end_time: r.end }).eq('id', s.id));
            toast(`${s.title} now runs every ${DAYS[weekday(r.date) - 1]}, ${formatTimeRange(r.start, r.end)}.`);
          } else if (r.date === o.date) {
            await upsertException(o, { cancelled: false, start_time: r.start, end_time: r.end, venue: o.exception?.venue ?? null, note: o.exception?.note || '' });
            toast(`${s.title} on ${formatDate(o.date, 'short')} changed to ${formatTimeRange(r.start, r.end)}. Other weeks are unchanged.`);
          } else {
            await moveOneWeek(o, r);
          }
        }
      } catch (e) { toast(e.message, 'error'); }
      load();
    }

    /** One week of a weekly session moves to another day: cancel that week + add a one-off. */
    async function moveOneWeek(o, r) {
      const s = o.session;
      await upsertException(o, { cancelled: true, start_time: null, end_time: null, venue: null, note: `Moved to ${formatDate(r.date, 'short')}` });
      await q(sb.from('schedule_sessions').insert({
        title: s.title, division: s.division, venue: o.venue, description: s.description, colour: s.colour, link_url: s.link_url,
        kind: 'once', weekday: null, start_date: r.date, start_time: r.start, end_time: r.end, is_visible: s.is_visible,
      }));
      toast(`${s.title} moved to ${formatDate(r.date, 'short')} for that week only.`);
    }

    const upsertException = (o, values) => q(sb.from('schedule_exceptions')
      .upsert({ session_id: o.session.id, on_date: o.date, ...values }, { onConflict: 'session_id,on_date' }));

    // ---- Occurrence actions ----------------------------------------------------------------
    function occurrenceDialog(o) {
      const s = o.session;
      const weekly = s.kind === 'weekly';
      const act = (fn) => async () => { await d.close(null); fn(); };
      const actions = h('div', { class: 'action-list' },
        weekly && !o.cancelled ? actionButton('ban', 'Cancel this week only', `Shows as cancelled on ${formatDate(o.date, 'short')}. Other weeks stay the same.`, act(() => cancelOne(o))) : null,
        weekly && o.cancelled ? actionButton('undo', 'Run as normal this week', 'Removes the cancellation.', act(() => restoreOne(o, 'cancellation'))) : null,
        weekly && !o.cancelled ? actionButton('clock', 'Change this week only', 'A different time, venue or message for just this date.', act(() => changeOne(o))) : null,
        weekly && o.changed ? actionButton('undo', 'Undo this week\'s change', 'Back to the normal time and venue.', act(() => restoreOne(o, 'change'))) : null,
        actionButton('pencil', weekly ? 'Edit every week' : 'Edit this event', weekly ? 'Name, day, times, venue, colour, start and end dates.' : 'Name, date, times, venue and colour.',
          act(() => editSession(s))),
        actionButton('trash', weekly ? 'Delete this session' : 'Delete this event', weekly ? 'Removes every week. To finish a season, edit it and set a last week instead.' : 'Removes it from the timetable.',
          act(() => deleteSession(s)), 'danger'));
      const d = openDialog({
        title: s.title,
        subtitle: `${formatDate(o.date, 'long')} · ${formatTimeRange(o.start, o.end)}${o.venue ? ` · ${o.venue}` : ''}`,
        body: h('div', { class: 'modal-body' },
          o.cancelled ? h('p', { class: 'notice is-warning' }, icon('ban'), h('span', {}, 'Cancelled this week', o.note ? `: ${o.note}` : '.')) : null,
          o.changed ? h('p', { class: 'notice' }, icon('info'), h('span', {}, 'Changed this week', o.note ? `: ${o.note}` : '.')) : null,
          !s.is_visible ? h('p', { class: 'notice is-warning' }, icon('eye-off'), h('span', {}, 'Hidden from the website.')) : null,
          actions),
      });
      actions.querySelector('button')?.focus();
    }

    function actionButton(ic, title, text, onClick, kind) {
      return h('button', { type: 'button', class: ['action', kind && `is-${kind}`], onclick: onClick },
        icon(ic), h('span', {}, h('strong', {}, title), h('small', {}, text)));
    }

    async function cancelOne(o) {
      const done = await formDialog({
        title: `Cancel ${o.session.title}?`, subtitle: `${formatDate(o.date, 'long')} only. Other weeks stay the same.`,
        fields: [{ name: 'note', label: 'Reason (shown on the website)', maxlength: 200, placeholder: 'e.g. Public holiday - see you next week!' }],
        values: { note: '' }, saveLabel: 'Cancel this week',
        onSave: (v) => upsertException(o, { cancelled: true, start_time: null, end_time: null, venue: null, note: v.note }),
      });
      if (done !== null) { toast(`${o.session.title} cancelled on ${formatDate(o.date, 'short')}.`); load(); }
    }

    async function changeOne(o) {
      const done = await formDialog({
        title: `Change ${o.session.title} this week`, subtitle: `${formatDate(o.date, 'long')} only. Other weeks stay the same.`,
        fields: [
          { name: 'start_time', label: 'Starts', type: 'time', required: true, half: true },
          { name: 'end_time', label: 'Finishes', type: 'time', required: true, half: true,
            validate: (v, all) => (v && all.start_time && v <= all.start_time ? 'The finish time must be after the start time.' : '') },
          { name: 'venue', label: 'Venue this week', maxlength: 120, placeholder: o.session.venue },
          { name: 'note', label: 'Message for this week (shown on the website)', maxlength: 200, placeholder: 'e.g. Court 3 this week' },
        ],
        values: { start_time: o.start, end_time: o.end, venue: o.exception?.venue || '', note: o.note },
        saveLabel: 'Save this week',
        onSave: (v) => upsertException(o, { cancelled: false, start_time: v.start_time, end_time: v.end_time, venue: v.venue || null, note: v.note }),
      });
      if (done !== null) { toast(`${o.session.title} on ${formatDate(o.date, 'short')} updated.`); load(); }
    }

    async function restoreOne(o, what) {
      try {
        await q(sb.from('schedule_exceptions').delete().eq('session_id', o.session.id).eq('on_date', o.date));
        toast(what === 'cancellation' ? `${o.session.title} is back on for ${formatDate(o.date, 'short')}.` : `${o.session.title} on ${formatDate(o.date, 'short')} is back to normal.`);
        load();
      } catch (e) { toast(e.message, 'error'); }
    }

    async function editSession(s, preset = {}) {
      const isNew = !s;
      const values = isNew
        ? { kind: 'weekly', colour: '#1E4FD8', is_visible: true, weekday: 1, start_date: weekStart, once_date: weekStart, ...preset }
        : { ...s, once_date: s.start_date };
      const saved = await formDialog({
        title: isNew ? 'Add session' : `Edit ${s.title}`,
        subtitle: isNew ? null : (s.kind === 'weekly' ? 'Changes apply to every week.' : null),
        fields: sessionFields(), values, size: 'lg',
        saveLabel: isNew ? 'Add session' : 'Save changes',
        onSave: async (v) => {
          const row = sessionToRow(v);
          return normSession(isNew
            ? await q(sb.from('schedule_sessions').insert(row).select().single())
            : await q(sb.from('schedule_sessions').update(row).eq('id', s.id).select().single()));
        },
      });
      if (!saved) return;
      toast(isNew ? `${saved.title} added.` : `${saved.title} saved.`);
      if (saved.kind === 'once' && (saved.start_date < weekStart || saved.start_date > addDays(weekStart, 6))) {
        weekStart = startOfWeek(saved.start_date);   // jump to the week it's in
      }
      load();
    }

    async function deleteSession(s) {
      const yes = await confirmDialog({
        title: `Delete ${s.title}?`,
        message: s.kind === 'weekly'
          ? 'Every week of this session will disappear from the website. To finish a season instead, edit it and set a "Last week".'
          : 'This event will disappear from the website.',
        confirmLabel: s.kind === 'weekly' ? 'Delete every week' : 'Delete event',
      });
      if (!yes) return;
      try {
        await q(sb.from('schedule_sessions').delete().eq('id', s.id));
        toast(`${s.title} deleted.`);
        load();
      } catch (e) { toast(e.message, 'error'); }
    }

    // ---- All sessions (including hidden, finished and future ones) ------------------------------
    function drawSeries() {
      const today = todayISO();
      const weekly = sessions.filter((s) => s.kind === 'weekly').sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));
      const once = sessions.filter((s) => s.kind === 'once' && s.start_date >= today).sort((a, b) => a.start_date.localeCompare(b.start_date));
      const item = (s, when) => h('li', {},
        h('span', { class: 'swatch-dot', style: { '--ev': s.colour }, 'aria-hidden': 'true' }),
        h('div', {}, h('strong', {}, s.title), h('div', { class: 'small muted' }, when)),
        h('div', { class: 'chips' },
          !s.is_visible ? h('span', { class: 'chip' }, 'Hidden') : null,
          s.end_date && s.end_date < today ? h('span', { class: 'chip' }, 'Finished') : null,
          s.start_date > today && s.kind === 'weekly' ? h('span', { class: 'chip is-info' }, `Starts ${formatDate(s.start_date, 'dm')}`) : null),
        button('Edit', { kind: 'outline', small: true, icon: 'pencil', onClick: () => editSession(s), 'aria-label': `Edit ${s.title}` }));
      fill(seriesBox,
        h('h2', { id: 'series-h' }, 'All sessions'),
        h('p', { class: 'muted small' }, 'Every regular session and upcoming one-off event, including hidden ones.'),
        h('h3', {}, 'Every week'),
        weekly.length ? h('ul', { class: 'series-list', role: 'list' }, weekly.map((s) => item(s,
          `${DAYS[s.weekday - 1]}s, ${formatTimeRange(s.start_time, s.end_time)}${s.venue ? ` · ${s.venue}` : ''}${s.end_date ? ` · until ${formatDate(s.end_date, 'dm')}` : ''}`)))
          : h('p', { class: 'muted' }, 'No regular sessions yet.'),
        h('h3', {}, 'Coming up (one-off)'),
        once.length ? h('ul', { class: 'series-list', role: 'list' }, once.map((s) => item(s,
          `${formatDate(s.start_date, 'long')}, ${formatTimeRange(s.start_time, s.end_time)}${s.venue ? ` · ${s.venue}` : ''}`)))
          : h('p', { class: 'muted' }, 'No one-off events coming up.'));
    }

    fill(planner, loading());
    await load();
  },
};
