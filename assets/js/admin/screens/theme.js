/* =============================================================================
   Colours: the website's five theme colours, with a live preview and
   readability (contrast) checks. Saved into the settings DRAFT like other
   settings, so nothing changes for visitors until someone presses Publish.
   Every other colour on the site is worked out from these five (tokens.css).
   ============================================================================= */
import { h, fill } from '../../lib/dom.js';
import { icon } from '../../lib/icons.js';
import { sb, q, rpc } from '../api.js';
import { pageHeader, button, toast, confirmDialog, loading, errorBox, debounce } from '../ui.js';
import { normaliseHex, checkTheme, CLUB_COLOURS } from '../../lib/contrast.js';
import { createPreview } from '../editor/preview.js';

const COLOURS = [
  { key: 'primary', label: 'Main colour', hint: 'Links, highlighted words and blue buttons.' },
  { key: 'dark', label: 'Dark colour', hint: 'The menu bar, banners, navy sections and the footer.' },
  { key: 'accent', label: 'Highlight colour', hint: 'Gold buttons, the call-to-action band and highlights on dark backgrounds.' },
  { key: 'background', label: 'Page background', hint: 'Usually white.' },
  { key: 'text', label: 'Text colour', hint: 'Paragraphs and headings on the page background.' },
];

export default {
  title: 'Colours',
  async render(main, ctx) {
    main.classList.add('is-wide');
    const body = h('div', {}, loading());
    main.append(pageHeader('Colours',
      'The club colours used across the website. Changes show in the preview straight away and go live when you press Publish.'), body);

    let bundle;
    try { bundle = await rpc('get_draft_page', { p_slug: 'home' }); } catch (e) {
      fill(body, errorBox(e.message, () => ctx.navigate('theme')));
      return { destroy: () => main.classList.remove('is-wide') };
    }
    let theme = { ...CLUB_COLOURS, ...cleanTheme(bundle.settings?.theme) };
    let pending = false;

    const status = h('p', { class: 'save-status', role: 'status', 'aria-live': 'polite' }, 'Changes save automatically as a draft.');
    const checks = h('ul', { class: 'contrast-list', role: 'list' });
    const warning = h('div', { class: 'notice is-warning', hidden: true });
    const rows = new Map();

    const fields = h('div', { class: 'colour-rows' }, COLOURS.map((c) => {
      const id = `colour-${c.key}`;
      const picker = h('input', { type: 'color', value: theme[c.key].toLowerCase(), 'aria-label': `${c.label}: colour picker`, class: 'colour-picker' });
      const hex = h('input', { id, type: 'text', value: theme[c.key], maxlength: 7, spellcheck: 'false', autocomplete: 'off',
        class: 'hex-input', 'aria-describedby': `${id}-hint ${id}-err`, inputmode: 'text' });
      const err = h('p', { class: 'field-error', id: `${id}-err`, hidden: true });
      const reset = button('Club colour', { kind: 'ghost', small: true, icon: 'undo', onClick: () => set(c.key, CLUB_COLOURS[c.key], true),
        'aria-label': `Reset ${c.label} to the club colour` });
      picker.addEventListener('input', () => set(c.key, picker.value));
      hex.addEventListener('input', () => {
        const v = normaliseHex(hex.value);
        err.hidden = !!v || hex.value.length < 4;
        err.textContent = 'Use a colour code like #1E4FD8.';
        hex.setAttribute('aria-invalid', String(!v && hex.value.length >= 4));
        if (v) set(c.key, v, false);
      });
      hex.addEventListener('blur', () => { hex.value = theme[c.key]; err.hidden = true; hex.setAttribute('aria-invalid', 'false'); });
      rows.set(c.key, { picker, hex, reset });
      return h('div', { class: 'colour-row' },
        h('span', { class: 'colour-chip', style: { '--chip': theme[c.key] }, 'aria-hidden': 'true' }),
        h('div', { class: 'field' },
          h('label', { for: id }, c.label),
          h('p', { class: 'hint', id: `${id}-hint` }, c.hint),
          h('div', { class: 'colour-inputs' }, picker, hex, reset), err));
    }));

    const preview = createPreview({ slug: 'home', title: 'Home', interactive: false });
    const redraw = debounce(() => preview.render({ ...bundle, settings: { ...bundle.settings, theme } }), 150);

    fill(body, h('div', { class: 'theme-layout' },
      h('div', { class: 'theme-controls' },
        h('section', { class: 'panel' }, h('h2', {}, 'Club colours'), fields,
          h('div', { class: 'settings-foot' }, status,
            button('Reset all to club colours', { kind: 'outline', small: true, icon: 'undo', onClick: resetAll }))),
        h('section', { class: 'panel' },
          h('h2', {}, 'Is everything easy to read?'),
          h('p', { class: 'small muted' }, 'Checks each colour pair the website uses against the accessibility standard (WCAG 2.2 AA), so people with low vision can read it.'),
          warning, checks)),
      h('section', { class: 'theme-preview', 'aria-label': 'Preview of the home page' }, preview.el)));
    if (!matchMedia('(min-width: 72rem)').matches) preview.setDevice('phone');
    redraw.flush();
    drawChecks();

    function set(key, value, syncText = true) {
      const v = normaliseHex(value);
      if (!v || v === theme[key]) return;
      theme = { ...theme, [key]: v };
      const r = rows.get(key);
      r.picker.value = v.toLowerCase();
      if (syncText) r.hex.value = v;
      r.picker.closest('.colour-row').querySelector('.colour-chip').style.setProperty('--chip', v);
      drawChecks();
      redraw();
      pending = true;
      status.className = 'save-status';
      status.textContent = 'Saving…';
      autosave();
    }

    function drawChecks() {
      const results = checkTheme(theme);
      fill(checks, results.map((r) => h('li', { class: ['contrast-row', r.ok ? 'is-ok' : 'is-bad'] },
        h('span', { class: 'contrast-sample', style: { '--fg': r.fg, '--bg': r.bg }, 'aria-hidden': 'true' }, 'Aa'),
        h('span', { class: 'contrast-text' }, h('strong', {}, r.label),
          h('span', { class: 'small muted' }, ` Contrast ${r.ratio.toFixed(1)} : 1 (needs ${r.min} : 1)`)),
        h('span', { class: ['chip', r.ok ? 'is-good' : 'is-bad'] }, icon(r.ok ? 'check' : 'alert'), r.ok ? 'Easy to read' : 'Hard to read'))));
      const bad = results.filter((r) => !r.ok);
      warning.hidden = !bad.length;
      fill(warning, icon('alert'), h('p', {}, bad.length === 1 ? '1 colour pair is ' : `${bad.length} colour pairs are `,
        'hard to read. You can still save, but please pick a darker or lighter colour so everyone can read the website.'));
    }

    async function resetAll() {
      if (!(await confirmDialog({ title: 'Reset all colours?', message: 'All five colours go back to the club\'s blue, navy, gold, white and dark text.', confirmLabel: 'Reset colours', danger: false }))) return;
      for (const k of Object.keys(CLUB_COLOURS)) set(k, CLUB_COLOURS[k]);
      toast('Colours reset to the club colours (as a draft).');
    }

    async function save() {
      try {
        const [draft] = await q(sb.from('drafts').select('data').eq('key', 'settings'));
        const latest = draft ? draft.data : (await q(sb.from('settings').select('data').eq('id', 1).single())).data;
        await q(sb.from('drafts').upsert({ key: 'settings', data: { ...latest, theme }, updated_by: ctx.user.email }));
        pending = false;
        status.className = 'save-status is-saved';
        fill(status, icon('check'), 'Saved as a draft. Press ', h('strong', {}, 'Publish'), ' at the top to put it on the website.');
        ctx.refreshSummary();
      } catch (e) {
        status.className = 'save-status is-error';
        status.textContent = `Not saved: ${e.message}`;
      }
    }
    const autosave = debounce(save, 700);

    return {
      isDirty: () => { if (pending) autosave.flush(); return false; },
      destroy() {
        if (pending) autosave.flush();
        redraw.cancel();
        preview.destroy();
        main.classList.remove('is-wide');
      },
    };
  },
};

function cleanTheme(t = {}) {
  const out = {};
  for (const k of Object.keys(CLUB_COLOURS)) { const v = normaliseHex(t?.[k]); if (v) out[k] = v; }
  return out;
}
