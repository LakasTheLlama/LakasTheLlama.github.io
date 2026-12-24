/* =============================================================================
   Draws & scores.
   -----------------------------------------------------------------------------
   Pick a competition and a round, then edit its games in a spreadsheet-style
   grid: type times like "5pm", Enter moves down a row, Ctrl+S saves. Saving
   replaces the round's games in one go (all-or-nothing), so the public draw
   never shows half a round.
   Also: new round, "Copy to next week", import from a Google Sheet / CSV,
   and competition settings.
   ============================================================================= */
import { h, fill, nextId } from '../../lib/dom.js';
import { icon } from '../../lib/icons.js';
import { todayISO, addDays, formatDate, formatTime, parseTimeInput, defaultRoundIndex } from '../../lib/dates.js';
import { parseCSV } from '../../lib/csv.js';
import { slugify } from '../../lib/format.js';
import { sb, q, rpc } from '../api.js';
import { sheetToRounds, nextRoundName } from '../draw-import.js';
import {
  pageHeader, button, iconButton, toast, confirmDialog, formDialog, openDialog, emptyState, loading, errorBox, showStatus, busy,
} from '../ui.js';

const COLS = [
  { key: 'start_time', label: 'Time', width: '6rem', placeholder: '5pm' },
  { key: 'court', label: 'Court', width: '7rem', placeholder: 'Court 1' },
  { key: 'team_a', label: 'Team A', team: true },
  { key: 'score_a', label: 'Score A', short: 'A', width: '3.75rem', score: true },
  { key: 'score_b', label: 'Score B', short: 'B', width: '3.75rem', score: true },
  { key: 'team_b', label: 'Team B', team: true },
  { key: 'duty_team', label: 'Duty', team: true, duty: true },
  { key: 'result_note', label: 'Note', width: '8rem', placeholder: 'e.g. Forfeit' },
];
const blankRow = () => ({ start_time: '', court: '', team_a: '', team_b: '', duty_team: '', score_a: '', score_b: '', result_note: '' });
const toCell = (f) => ({
  ...blankRow(), ...f,
  start_time: f.start_time ? formatTime(String(f.start_time).slice(0, 5)) : '',
  score_a: f.score_a ?? '', score_b: f.score_b ?? '',
});
const roundLabel = (r) => `${r.name} - ${formatDate(r.play_date, 'short')}`;

export default {
  title: 'Draws & scores',
  async render(main, ctx) {
    let comps = [];
    let comp = null;
    let rounds = [];
    let round = null;
    let rows = [];
    let savedSnapshot = '[]';
    const teamListId = nextId('teams');

    const tabs = h('div', { class: 'comp-tabs', role: 'group', 'aria-label': 'Competition' });
    const roundSel = h('select', { id: 'round-select', onchange: () => switchRound(rounds.find((r) => r.id === roundSel.value)) });
    const prevBtn = iconButton('chevron-left', 'Previous round', () => step(-1));
    const nextBtn = iconButton('chevron-right', 'Next round', () => step(1));
    const roundBar = h('div', { class: 'toolbar round-bar' },
      h('div', { class: 'field round-pick' }, h('label', { for: 'round-select' }, 'Round'), h('div', { class: 'round-pick-row' }, prevBtn, roundSel, nextBtn)),
      h('div', { class: 'btn-row tight' },
        button('New round', { kind: 'outline', small: true, icon: 'plus', onClick: () => newRound() }),
        button('Copy to next week', { kind: 'outline', small: true, icon: 'copy', onClick: () => copyNext() }),
        button('Import from spreadsheet', { kind: 'outline', small: true, icon: 'upload', onClick: () => importSheet() }),
        button('Round details', { kind: 'ghost', small: true, icon: 'pencil', onClick: () => editRound() })));
    const gridBox = h('div', { class: 'draw-grid-box' });
    const saveStatus = h('p', { class: 'save-status', role: 'status', 'aria-live': 'polite' });
    const saveBtn = button('Save round', { icon: 'check', onClick: () => save() });
    const footer = h('div', { class: 'draw-foot' },
      button('Add game', { kind: 'outline', icon: 'plus', onClick: () => addRow(true) }),
      h('span', { class: 'spacer' }), saveStatus, saveBtn);
    const teams = h('datalist', { id: teamListId });
    const body = h('div', {}, loading());

    main.append(
      pageHeader('Draws & scores', 'Games and results shown on the Draws page. Edit the games below, then press Save round.'),
      body, teams);

    const isDirty = () => round && JSON.stringify(readRows(false)) !== savedSnapshot;

    // ---- Loading ----------------------------------------------------------------------
    async function loadComps(selectId) {
      fill(body, loading());
      try {
        comps = await q(sb.from('competitions').select('*').order('sort').order('name'));
        if (!comps.length) {
          fill(body, emptyState('trophy', 'No competitions yet', 'Add one for your own social comp or for a league the club plays in.',
            button('Add competition', { icon: 'plus', onClick: () => editComp(null) })));
          return;
        }
        drawTabs();
        await switchComp(comps.find((c) => c.id === selectId) || comps[0], true);
      } catch (e) { fill(body, errorBox(e.message, () => loadComps())); }
    }

    function drawTabs() {
      fill(tabs,
        comps.map((c) => h('button', { type: 'button', 'aria-pressed': String(c.id === comp?.id), onclick: () => switchComp(c) },
          c.name, !c.is_active ? h('span', { class: 'chip' }, 'Hidden') : null)),
        button('Competition settings', { kind: 'ghost', small: true, icon: 'sliders', onClick: () => editComp(comp) }),
        button('Add competition', { kind: 'ghost', small: true, icon: 'plus', onClick: () => editComp(null) }));
    }

    async function confirmLeaveRound() {
      if (!isDirty()) return true;
      return confirmDialog({ title: 'Leave without saving?', message: 'This round has changes that haven\'t been saved yet.',
        confirmLabel: 'Leave without saving', cancelLabel: 'Stay here' });
    }

    async function switchComp(c, skipCheck = false, roundId = null) {
      if (!skipCheck && !(await confirmLeaveRound())) return;
      comp = c;
      drawTabs();
      rounds = await q(sb.from('draw_rounds').select('*').eq('competition_id', c.id).order('play_date'));
      // Team names from recent rounds, offered as suggestions while typing.
      const recent = rounds.slice(-12).map((r) => r.id);
      const used = recent.length ? await q(sb.from('draw_fixtures').select('team_a, team_b, duty_team').in('round_id', recent)) : [];
      const names = [...new Set(used.flatMap((f) => [f.team_a, f.team_b, f.duty_team]).filter(Boolean))].sort();
      fill(teams, names.map((t) => h('option', { value: t })));
      const pick = rounds.find((r) => r.id === roundId) || rounds[defaultRoundIndex(rounds, todayISO())] || null;
      fill(body, tabs, rounds.length ? [roundBar, gridBox, footer]
        : emptyState('calendar', `No rounds for ${c.name} yet`, 'Add the first round (a week of games), or import a whole season from a spreadsheet.',
          h('div', { class: 'btn-row', style: { justifyContent: 'center' } },
            button('New round', { icon: 'plus', onClick: () => newRound() }),
            button('Import from spreadsheet', { kind: 'outline', icon: 'upload', onClick: () => importSheet() }))));
      if (pick) await switchRound(pick, true);
    }

    async function switchRound(r, skipCheck = false) {
      if (!skipCheck && !(await confirmLeaveRound())) { roundSel.value = round.id; return; }
      round = r;
      fill(roundSel, rounds.map((x) => h('option', { value: x.id, selected: x.id === r.id || null }, roundLabel(x))));
      const i = rounds.indexOf(r);
      prevBtn.disabled = i <= 0;
      nextBtn.disabled = i >= rounds.length - 1;
      fill(gridBox, loading());
      try {
        const fixtures = await q(sb.from('draw_fixtures').select('*').eq('round_id', r.id).order('sort').order('start_time'));
        rows = fixtures.map(toCell);
        if (!rows.length) rows = [blankRow(), blankRow(), blankRow()];
        drawGrid();
        savedSnapshot = JSON.stringify(readRows(false));
        setStatus();
      } catch (e) { fill(gridBox, errorBox(e.message, () => switchRound(r, true))); }
    }

    const step = (d) => switchRound(rounds[rounds.indexOf(round) + d]);

    // ---- The grid -----------------------------------------------------------------------------
    function visibleCols() { return COLS.filter((c) => !c.duty || comp.has_duty); }

    function drawGrid(focus) {
      const cols = visibleCols();
      const table = h('table', { class: 'draw-grid' },
        h('caption', { class: 'sr-only' }, `Games for ${roundLabel(round)}`),
        h('colgroup', {}, h('col', { style: { width: '2.5rem' } }), cols.map((c) => h('col', { style: c.width ? { width: c.width } : null })), h('col', { style: { width: '7.5rem' } })),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, 'Game')), cols.map((c) => h('th', { scope: 'col', class: c.score ? 'score' : null }, c.short ? [h('span', { 'aria-hidden': 'true' }, c.short), h('span', { class: 'sr-only' }, c.label)] : c.label)),
          h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, 'Actions')))),
        h('tbody', {}, rows.map((r, i) => h('tr', { dataset: { row: i } },
          h('th', { scope: 'row', class: 'row-num' }, i + 1),
          cols.map((c) => h('td', {}, h('input', {
            type: 'text', value: r[c.key] ?? '', 'aria-label': `Game ${i + 1} ${c.label}`, dataset: { row: i, col: c.key },
            inputmode: c.score ? 'numeric' : null, list: c.team ? teamListId : null, placeholder: c.placeholder || null,
            maxlength: c.score ? 3 : 60, autocomplete: 'off', class: c.score ? 'score' : null,
            oninput: (e) => { rows[i][c.key] = e.target.value; e.target.removeAttribute('aria-invalid'); setStatus(); },
            onblur: c.key === 'start_time' ? (e) => { const t = parseTimeInput(e.target.value); if (t) { e.target.value = formatTime(t); rows[i].start_time = e.target.value; } } : null,
            onkeydown: (e) => keys(e, i, c.key),
          }))),
          h('td', { class: 'row-tools' },
            iconButton('arrow-up', `Move game ${i + 1} up`, () => moveRow(i, -1), { disabled: i === 0 || null }),
            iconButton('arrow-down', `Move game ${i + 1} down`, () => moveRow(i, 1), { disabled: i === rows.length - 1 || null }),
            iconButton('trash', `Remove game ${i + 1}`, () => removeRow(i), { class: 'danger' }))))));
      fill(gridBox,
        round.notes ? h('p', { class: 'notice' }, icon('info'), h('span', {}, round.notes)) : null,
        h('div', { class: 'draw-grid-scroll' }, table),
        h('p', { class: 'small muted' }, 'Tip: type times like "5pm" or "6:55pm". Press Enter to go down a row, Ctrl+S (⌘S on a Mac) to save. Leave scores blank until the game is played.'));
      if (focus) gridBox.querySelector(`input[data-row="${focus.row}"][data-col="${focus.col}"]`)?.focus();
    }

    function keys(e, i, col) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
      let target = null;
      if (e.key === 'Enter' || (e.key === 'ArrowDown' && !e.altKey)) target = i + 1;
      if (e.key === 'ArrowUp' && !e.altKey) target = i - 1;
      if (target === null) return;
      e.preventDefault();
      if (target < 0) return;
      if (target >= rows.length) { if (e.key === 'Enter') addRow(false, col); return; }
      gridBox.querySelector(`input[data-row="${target}"][data-col="${col}"]`)?.focus();
    }

    function addRow(focusFirst, col = 'start_time') {
      const last = rows.at(-1) || {};
      const m = /^(.*?)(\d+)$/.exec(last.court || '');
      rows.push({ ...blankRow(), start_time: last.start_time || '', court: m ? `${m[1]}${+m[2] + 1}` : '' });
      drawGrid({ row: rows.length - 1, col: focusFirst ? 'team_a' : col });
      setStatus();
    }
    function moveRow(i, d) {
      [rows[i], rows[i + d]] = [rows[i + d], rows[i]];
      drawGrid();
      const btn = gridBox.querySelector(`tr[data-row="${i + d}"] [aria-label^="Move game"][aria-label$="${d < 0 ? 'up' : 'down'}"]`);
      (btn && !btn.disabled ? btn : gridBox.querySelector(`tr[data-row="${i + d}"] input`))?.focus();
      setStatus();
    }
    function removeRow(i) {
      rows.splice(i, 1);
      if (!rows.length) rows.push(blankRow());
      drawGrid({ row: Math.min(i, rows.length - 1), col: 'team_a' });
      setStatus();
    }

    /** Rows -> fixtures for saving. With validate=true, marks bad cells and returns null on errors. */
    function readRows(validate = true) {
      const out = [];
      let bad = null;
      rows.forEach((r, i) => {
        const empty = !r.team_a.trim() && !r.team_b.trim();
        if (empty) return;
        const f = { ...r };
        const t = r.start_time.trim();
        f.start_time = t ? parseTimeInput(t) : '';
        if (t && !f.start_time && validate) bad ||= mark(i, 'start_time', `Game ${i + 1}: couldn't read the time "${t}". Try "5pm" or "17:00".`);
        for (const k of ['score_a', 'score_b']) {
          const s = String(r[k]).trim();
          if (s && !/^\d{1,3}$/.test(s) && validate) bad ||= mark(i, k, `Game ${i + 1}: scores must be whole numbers (or blank).`);
          f[k] = s;
        }
        out.push(f);
      });
      return validate && bad ? null : out;
    }
    function mark(i, col, message) {
      const input = gridBox.querySelector(`input[data-row="${i}"][data-col="${col}"]`);
      input?.setAttribute('aria-invalid', 'true');
      input?.focus();
      return message;
    }

    function setStatus(text) {
      if (text) { fill(saveStatus, icon('check'), text); saveStatus.className = 'save-status is-saved'; return; }
      const dirty = isDirty();
      saveStatus.className = `save-status${dirty ? ' is-pending' : ''}`;
      saveStatus.textContent = dirty ? 'Unsaved changes' : 'All changes saved';
    }

    async function save() {
      if (!round) return;
      const fixtures = readRows(true);
      if (!fixtures) {
        const msg = gridBox.querySelector('[aria-invalid="true"]') ? 'Please fix the highlighted box, then save again.' : '';
        saveStatus.className = 'save-status is-error';
        saveStatus.textContent = msg;
        return;
      }
      try {
        const n = await busy(saveBtn, () => rpc('save_round_fixtures', { p_round_id: round.id, p_fixtures: fixtures }));
        savedSnapshot = JSON.stringify(readRows(false));
        setStatus(`Saved ${n} ${n === 1 ? 'game' : 'games'} - live on the website now.`);
        toast(`${round.name} saved.`);
      } catch (e) {
        saveStatus.className = 'save-status is-error';
        saveStatus.textContent = e.message;
      }
    }

    // ---- Rounds --------------------------------------------------------------------------
    const nextDate = () => (rounds.length ? addDays(rounds.at(-1).play_date, 7) : todayISO());
    const roundFields = [
      { name: 'name', label: 'Round name', required: true, maxlength: 60, half: true, placeholder: 'e.g. Week 7' },
      { name: 'play_date', label: 'Date played', type: 'date', required: true, half: true },
      { name: 'notes', label: 'Note for this round (shown on the website)', maxlength: 300, placeholder: 'e.g. Finals week - all games on Court 1' },
    ];

    async function newRound() {
      if (!(await confirmLeaveRound())) return;
      const created = await formDialog({
        title: `New round - ${comp.name}`,
        fields: [...roundFields,
          { name: 'copy_from', label: 'Start with the games from', type: 'select',
            options: [{ value: '', label: 'Nothing - an empty round' }, ...[...rounds].reverse().map((r) => ({ value: r.id, label: roundLabel(r) }))],
            hint: 'Copies the times, courts, teams and duty, without scores.' }],
        values: { name: nextRoundName(rounds), play_date: nextDate(), copy_from: round?.id || '' },
        saveLabel: 'Create round',
        onSave: async (v) => {
          if (v.copy_from) {
            const id = await rpc('copy_round', { p_from: v.copy_from, p_name: v.name, p_play_date: v.play_date });
            if (v.notes) await q(sb.from('draw_rounds').update({ notes: v.notes }).eq('id', id));
            return id;
          }
          return (await q(sb.from('draw_rounds').insert({ competition_id: comp.id, name: v.name, play_date: v.play_date, notes: v.notes }).select('id').single())).id;
        },
      });
      if (created) { toast('Round created.'); await switchComp(comp, true, created); }
    }

    async function copyNext() {
      if (!round || !(await confirmLeaveRound())) return;
      const date = addDays(round.play_date, 7);
      const clash = rounds.find((r) => r.play_date === date);
      const created = await formDialog({
        title: 'Copy to next week',
        subtitle: `Makes a new round with the same games as ${round.name}, without scores.`,
        fields: [...roundFields.slice(0, 2),
          clash ? { type: 'heading', label: 'Heads up', hint: `There's already a round on ${formatDate(date, 'short')} (${clash.name}). This adds another one.` } : null,
        ].filter(Boolean),
        values: { name: nextRoundName(rounds), play_date: date },
        saveLabel: 'Create copy',
        onSave: (v) => rpc('copy_round', { p_from: round.id, p_name: v.name, p_play_date: v.play_date }),
      });
      if (created) { toast('Copied. Change any teams that are different this week, then save.'); await switchComp(comp, true, created); }
    }

    async function editRound() {
      if (!round) return;
      const saved = await formDialog({
        title: `Edit ${round.name}`, fields: roundFields, values: round, saveLabel: 'Save',
        extraActions: [{ label: 'Delete round', icon: 'trash', onClick: async (d) => {
          if (!(await confirmDialog({ title: `Delete ${round.name}?`, message: 'All of its games and scores will be removed from the website.', confirmLabel: 'Delete round' }))) return;
          try {
            await q(sb.from('draw_rounds').delete().eq('id', round.id));
            savedSnapshot = JSON.stringify(readRows(false));   // nothing left to lose
            await d.close(null);
            toast(`${round.name} deleted.`);
            round = null;
            switchComp(comp, true);
          } catch (e) { toast(e.message, 'error'); }
        } }],
        onSave: (v) => q(sb.from('draw_rounds').update(v).eq('id', round.id).select().single()),
      });
      if (saved) {
        Object.assign(round, saved);
        rounds.sort((a, b) => a.play_date.localeCompare(b.play_date));
        fill(roundSel, rounds.map((x) => h('option', { value: x.id, selected: x.id === round.id || null }, roundLabel(x))));
        drawGrid();
        toast('Round details saved.');
      }
    }

    // ---- Competitions ------------------------------------------------------------------------
    async function editComp(c) {
      if (!(await confirmLeaveRound())) return;
      const isNew = !c;
      const saved = await formDialog({
        title: isNew ? 'Add competition' : `${c.name} settings`,
        fields: [
          { name: 'name', label: 'Name', required: true, maxlength: 80, placeholder: 'e.g. Social Comp or SVL Women\'s Div 1' },
          { name: 'layout', label: 'How to show the games', type: 'radio', required: true, options: [
            { value: 'courts', label: 'By court (our own comp)' }, { value: 'list', label: 'As a list (a league we play in)' }] },
          { name: 'venue', label: 'Usual venue', maxlength: 120 },
          { name: 'external_url', label: 'Link to the full draw and ladder', type: 'url', hint: 'e.g. the team\'s page on the Volleyball NSW website.' },
          { name: 'has_duty', label: 'Teams do duty (scoring/refereeing)', type: 'switch' },
          { name: 'is_active', label: 'Show on the website', type: 'switch' },
        ],
        values: isNew ? { layout: 'courts', has_duty: true, is_active: true } : c,
        saveLabel: isNew ? 'Add competition' : 'Save',
        extraActions: isNew ? [] : [{ label: 'Delete competition', icon: 'trash', onClick: async (d) => {
          if (!(await confirmDialog({ title: `Delete ${c.name}?`, message: 'Every round, game and score in this competition will be deleted. To just hide it, turn off "Show on the website" instead.', confirmLabel: 'Delete everything' }))) return;
          try {
            await q(sb.from('competitions').delete().eq('id', c.id));
            savedSnapshot = JSON.stringify(readRows(false));
            await d.close(null);
            toast(`${c.name} deleted.`);
            comp = null; round = null;
            loadComps();
          } catch (e) { toast(e.message, 'error'); }
        } }],
        onSave: async (v) => {
          if (isNew) {
            let slug = slugify(v.name) || 'competition';
            if (comps.some((x) => x.slug === slug)) slug = `${slug}-${comps.length + 1}`;
            const sort = comps.length ? Math.max(...comps.map((x) => x.sort)) + 10 : 10;
            return q(sb.from('competitions').insert({ ...v, slug, sort }).select().single());
          }
          return q(sb.from('competitions').update(v).eq('id', c.id).select().single());
        },
      });
      if (!saved) return;
      toast(isNew ? `${saved.name} added.` : `${saved.name} saved.`);
      await loadComps(saved.id);
    }

    // ---- Import ----------------------------------------------------------------------------------
    async function importSheet() {
      if (!(await confirmLeaveRound())) return;
      const linkKey = `ccvc:admin:sheet:${comp.id}`;
      const status = h('div', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
      const urlIn = h('input', { id: 'imp-url', type: 'url', value: localStorage.getItem(linkKey) || null, placeholder: 'https://docs.google.com/spreadsheets/d/e/…/pub?output=csv', spellcheck: 'false' });
      const fileIn = h('input', { id: 'imp-file', type: 'file', accept: '.csv,text/csv' });
      const textIn = h('textarea', { id: 'imp-text', rows: 4, placeholder: 'Date,Time,Court 1,Court 2\n12/4/26,5:00 PM,Aces v Blockers duty Diggers,…' });
      const futureOnly = h('input', { id: 'imp-future', type: 'checkbox', checked: true });
      const preview = h('div', { class: 'import-preview' });
      let parsed = null;

      const readBtn = button('Read the sheet', { icon: 'search', onClick: read });
      const goBtn = button('Import', { icon: 'check', disabled: true, onClick: run });
      const d = openDialog({
        title: `Import into ${comp.name}`, size: 'lg',
        subtitle: 'Bring in a whole season at once from Google Sheets or Excel.',
        body: h('div', { class: 'modal-body' }, status,
          h('details', { class: 'howto' }, h('summary', {}, 'How do I get a link from Google Sheets?'),
            h('ol', {},
              h('li', {}, 'Open the sheet, then choose File → Share → Publish to web.'),
              h('li', {}, 'Pick the tab with the draw, and choose "Comma-separated values (.csv)".'),
              h('li', {}, 'Press Publish, copy the link and paste it below. We\'ll remember it for next time.'))),
          h('p', { class: 'small muted' }, 'The first row needs headings: either Date, Time, Court 1, Court 2… (with "Team v Team duty Team" in each court), or Date, Time, Court, Team A, Team B, Duty, Score A, Score B.'),
          h('div', { class: 'field' }, h('label', { for: 'imp-url' }, 'Published sheet link (CSV)'), urlIn),
          h('div', { class: 'field-row' },
            h('div', { class: 'field' }, h('label', { for: 'imp-file' }, 'Or choose a CSV file'), fileIn),
            h('div', { class: 'field' }, h('label', { for: 'imp-text' }, 'Or paste the rows'), textIn)),
          h('label', { class: 'check', for: 'imp-future' }, futureOnly, ' Only import weeks from today onwards (protects past scores)'),
          h('div', { class: 'btn-row' }, readBtn),
          preview),
        footer: [button('Cancel', { kind: 'outline', onClick: () => d.close(null) }), goBtn],
      });

      async function read() {
        showStatus(status, 'info', 'Reading…');
        fill(preview);
        goBtn.disabled = true;
        try {
          let text = textIn.value.trim();
          if (!text && fileIn.files[0]) text = await fileIn.files[0].text();
          if (!text && urlIn.value.trim()) {
            const url = urlIn.value.trim();
            if (/docs\.google\.com\/spreadsheets\/d\/(?!e\/)/.test(url) && !/output=csv|format=csv/.test(url)) {
              throw new Error('That looks like the normal sheet address. Use File → Share → Publish to web → CSV and paste that link instead.');
            }
            let res;
            try { res = await fetch(url); } catch { throw new Error('Couldn\'t download the sheet. Check the link and that the sheet is published to the web.'); }
            if (!res.ok) throw new Error(`Couldn't download the sheet (error ${res.status}). Is it published to the web?`);
            text = await res.text();
            if (/^\s*</.test(text)) throw new Error('That link gave a web page, not a CSV. In "Publish to web", choose "Comma-separated values (.csv)".');
            localStorage.setItem(linkKey, url);
          }
          if (!text) throw new Error('Paste a link, choose a file or paste some rows first.');
          parsed = sheetToRounds(parseCSV(text));
          drawPreview();
        } catch (e) { parsed = null; showStatus(status, 'error', e.message); }
      }

      function plan() {
        const today = todayISO();
        return parsed.rounds
          .filter((r) => !futureOnly.checked || !r.play_date || r.play_date >= today)
          .map((r) => ({ ...r, existing: r.play_date ? rounds.find((x) => x.play_date === r.play_date) : round }));
      }

      function drawPreview() {
        const p = plan();
        showStatus(status, p.length ? 'success' : 'error', p.length
          ? `Found ${p.length} ${p.length === 1 ? 'round' : 'rounds'} to import. Check the list, then press Import.`
          : 'No rounds to import (all the dates are in the past - untick "Only import weeks from today onwards" to include them).');
        fill(preview,
          p.length ? h('table', { class: 'data-table compact' },
            h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Date'), h('th', { scope: 'col' }, 'Games'), h('th', { scope: 'col' }, 'What happens'))),
            h('tbody', {}, p.map((r) => h('tr', {},
              h('td', { 'data-label': 'Date' }, r.play_date ? formatDate(r.play_date, 'short') : `No date (goes into ${round?.name || 'a new round'})`),
              h('td', { 'data-label': 'Games' }, String(r.fixtures.length)),
              h('td', { 'data-label': 'What happens' }, r.existing ? `Replaces the games in ${r.existing.name} (scores already entered for the same teams are kept)` : 'New round'))))) : null,
          parsed.warnings.length ? h('div', { class: 'notice is-warning' }, icon('alert'), h('div', {},
            h('p', {}, h('strong', {}, 'Some cells were skipped:')),
            h('ul', {}, parsed.warnings.slice(0, 8).map((w) => h('li', {}, w))),
            parsed.warnings.length > 8 ? h('p', {}, `…and ${parsed.warnings.length - 8} more.`) : null)) : null);
        goBtn.disabled = !p.length;
      }
      futureOnly.addEventListener('change', () => parsed && drawPreview());

      async function run() {
        const p = plan();
        let lastId = null;
        try {
          await busy(goBtn, async () => {
            let names = [...rounds];
            for (const r of p) {
              let id = r.existing?.id;
              let keep = [];
              if (id) keep = await q(sb.from('draw_fixtures').select('team_a, team_b, score_a, score_b, result_note').eq('round_id', id));
              else {
                const name = r.name || nextRoundName(names);
                const row = await q(sb.from('draw_rounds').insert({ competition_id: comp.id, name, play_date: r.play_date || todayISO() }).select().single());
                names = [...names, row];
                id = row.id;
              }
              const key = (f) => `${f.team_a}|${f.team_b}`.toLowerCase();
              const scores = new Map(keep.filter((f) => f.score_a !== null || f.score_b !== null || f.result_note).map((f) => [key(f), f]));
              const fixtures = r.fixtures.map((f) => {
                const old = scores.get(key(f));
                return old && f.score_a === null && f.score_b === null
                  ? { ...f, score_a: old.score_a, score_b: old.score_b, result_note: f.result_note || old.result_note } : f;
              });
              await rpc('save_round_fixtures', { p_round_id: id, p_fixtures: fixtures });
              lastId = id;
            }
          }, 'Importing…');
          savedSnapshot = JSON.stringify(readRows(false));
          await d.close(true);
          toast(`Imported ${p.length} ${p.length === 1 ? 'round' : 'rounds'}.`);
          await switchComp(comp, true, p.length === 1 ? lastId : null);
        } catch (e) { showStatus(status, 'error', e.message); }
      }
    }

    await loadComps();
    return { isDirty };
  },
};
