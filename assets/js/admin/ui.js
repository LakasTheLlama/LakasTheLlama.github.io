/* =============================================================================
   Admin UI kit: buttons, toasts, dialogs, switches and a small form builder.
   -----------------------------------------------------------------------------
   Every screen in /admin is built from these pieces so they all look and behave
   the same: labelled fields, plain-English errors next to the field, focus
   moved to the first problem, "Discard changes?" before closing unsaved work,
   and confirmation before anything is deleted.
   ============================================================================= */
import { h, fill, nextId, safeUrl } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { parseMoney, centsToInput } from '../lib/format.js';
import { EMAIL_RE } from '../lib/forms.js';
import { uploadImage, uploadPdf } from './image.js';

// ---- Buttons -----------------------------------------------------------------------

const KIND = { primary: '', accent: 'btn-accent', dark: 'btn-dark', outline: 'btn-outline', danger: 'btn-danger', ghost: 'btn-ghost' };

/** button('Save', { kind: 'primary'|'accent'|'outline'|'danger'|'ghost', icon, small, onClick, ...attrs }) */
export function button(label, { kind = 'primary', icon: ic, small = false, onClick, type = 'button', class: cls, ...attrs } = {}) {
  return h('button', { type, class: ['btn', KIND[kind], small && 'btn-small', cls], onclick: onClick, ...attrs },
    ic ? icon(ic) : null, h('span', { class: 'btn-label' }, label));
}

/** Small round icon-only button with an accessible name (and a tooltip). */
export function iconButton(name, label, onClick, { class: cls, ...attrs } = {}) {
  return h('button', { type: 'button', class: ['icon-btn', cls], 'aria-label': label, title: label, onclick: onClick, ...attrs }, icon(name));
}

/** Run an async action with the button showing "Saving..." and disabled. */
export async function busy(btn, fn, busyLabel = 'Saving…') {
  const labelEl = btn.querySelector('.btn-label');
  const before = labelEl?.textContent;
  btn.setAttribute('aria-disabled', 'true');
  btn.disabled = true;
  if (labelEl) labelEl.textContent = busyLabel;
  try { return await fn(); } finally {
    btn.disabled = false;
    btn.removeAttribute('aria-disabled');
    if (labelEl) labelEl.textContent = before;
  }
}

// ---- Toasts ------------------------------------------------------------------------

let toastBox;
/** Brief message in the corner. Errors stay until closed and are announced immediately. */
export function toast(message, kind = 'success') {
  if (!toastBox) {
    toastBox = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(toastBox);
  }
  const close = iconButton('x', 'Dismiss', () => el.remove(), { class: 'toast-close' });
  const el = h('div', { class: ['toast', `is-${kind}`], role: kind === 'error' ? 'alert' : null },
    icon(kind === 'error' ? 'alert' : kind === 'info' ? 'info' : 'check'), h('p', {}, message), close);
  toastBox.append(el);
  // Keep the corner tidy: only the most recent few (1 on phones); errors stay until closed.
  const done = [...toastBox.children].filter((t) => !t.classList.contains('is-error'));
  done.slice(0, Math.max(0, done.length - (innerWidth < 640 ? 1 : 3))).forEach((t) => t.remove());
  if (kind !== 'error') setTimeout(() => el.remove(), 5000);
  return el;
}

// ---- Dialogs -----------------------------------------------------------------------

/**
 * Open a modal dialog. body/footer are nodes. beforeClose(result) may return
 * false (or a Promise of false) to keep it open. Focus returns to the opener.
 */
export function openDialog({ title, subtitle, body, footer, size = 'md', onClose, beforeClose }) {
  const titleId = nextId('dlg');
  const closeBtn = iconButton('x', 'Close', () => close(null), { class: 'modal-close' });
  const dlg = h('dialog', { class: ['modal', 'admin-modal', `is-${size}`], 'aria-labelledby': titleId },
    h('div', { class: 'modal-head' },
      h('div', {}, h('h2', { id: titleId }, title), subtitle ? h('p', {}, subtitle) : null),
      closeBtn),
    body,
    footer ? h('div', { class: 'modal-foot' }, footer) : null);
  document.body.append(dlg);
  const opener = document.activeElement;
  let closed = false;
  async function close(result) {
    if (closed) return;
    if (beforeClose && (await beforeClose(result)) === false) return;
    closed = true;
    dlg.close();
    dlg.remove();
    if (opener?.isConnected) opener.focus();
    onClose?.(result);
  }
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(null); });
  dlg.showModal();
  const first = dlg.querySelector('.modal-body [data-autofocus], .modal-body :is(input:not([type=hidden]):not([type=file]), select, textarea)');
  (first || closeBtn).focus();
  return { dlg, close };
}

/** "Are you sure?" Resolves true only if the person confirms. Cancel has focus. */
export function confirmDialog({ title, message, confirmLabel = 'Delete', cancelLabel = 'Cancel', danger = true }) {
  return new Promise((resolve) => {
    const cancel = button(cancelLabel, { kind: 'outline', onClick: () => d.close(false) });
    const ok = button(confirmLabel, { kind: danger ? 'danger' : 'primary', onClick: () => d.close(true) });
    const d = openDialog({
      title, size: 'sm',
      body: h('div', { class: 'modal-body' }, typeof message === 'string' ? h('p', {}, message) : message),
      footer: [cancel, ok],
      onClose: (r) => resolve(r === true),
    });
    cancel.focus();
  });
}

/**
 * A dialog with a form. onSave(values) may throw an Error whose message is shown
 * in the dialog. Resolves with onSave's result, or null if closed without saving.
 */
export function formDialog({ title, subtitle, fields, values = {}, saveLabel = 'Save', onSave, size = 'md', extraActions = [] }) {
  return new Promise((resolve) => {
    const form = buildForm(fields, values);
    const status = h('div', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
    const save = button(saveLabel, { type: 'submit', icon: 'check' });
    let saved = false;
    let result = null;
    const formEl = h('form', { class: 'modal-form', novalidate: true },
      h('div', { class: 'modal-body' }, status, form.el),
      h('div', { class: 'modal-foot' },
        extraActions.map((a) => button(a.label, { kind: a.kind || 'ghost', icon: a.icon, onClick: () => a.onClick(d) })),
        h('span', { class: 'spacer' }),
        button('Cancel', { kind: 'outline', onClick: () => d.close(null) }),
        save));
    formEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = form.read();
      if (!v) { showStatus(status, 'error', 'Please fix the highlighted boxes.'); return; }
      showStatus(status, '');
      try {
        result = await busy(save, () => onSave(v));
        saved = true;
        d.close(result ?? true);
      } catch (err) {
        showStatus(status, 'error', err.message);
        status.scrollIntoView({ block: 'nearest' });
      }
    });
    const d = openDialog({
      title, subtitle, size, body: formEl,
      beforeClose: async () => saved || !form.isDirty() || confirmDialog({
        title: 'Discard changes?', message: 'You have changes that haven\'t been saved.',
        confirmLabel: 'Discard changes', cancelLabel: 'Keep editing',
      }),
      onClose: (r) => resolve(saved ? r : null),
    });
  });
}

export function showStatus(area, kind, message = '') {
  area.className = `form-status${kind ? ` is-${kind}` : ''}`;
  fill(area, kind ? [icon(kind === 'success' ? 'check' : kind === 'error' ? 'alert' : 'info'), h('span', {}, message)] : []);
}

// ---- Layout pieces -------------------------------------------------------------------

export function pageHeader(title, intro, ...actions) {
  return h('header', { class: 'screen-head' },
    h('div', {}, h('h1', { tabindex: '-1' }, title), intro ? h('p', { class: 'screen-intro' }, intro) : null),
    actions.length ? h('div', { class: 'screen-actions' }, actions) : null);
}

export function emptyState(iconName, title, text, action = null) {
  return h('div', { class: 'empty-state admin-empty' }, icon(iconName), h('h2', {}, title), h('p', {}, text), action);
}

export function loading(text = 'Loading…') {
  return h('div', { class: 'admin-loading', role: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), text);
}

export function errorBox(message, retry) {
  return h('div', { class: 'admin-error', role: 'alert' }, icon('alert'), h('p', {}, message),
    retry ? button('Try again', { kind: 'outline', small: true, icon: 'undo', onClick: retry }) : null);
}

/** On/off switch (a checkbox announced as a switch). onChange(checked) may be async; reverts on error. */
export function switchToggle(label, checked, onChange, { hideLabel = false } = {}) {
  const input = h('input', { type: 'checkbox', role: 'switch', checked: checked || null });
  input.addEventListener('change', async () => {
    if (!onChange) return;
    input.disabled = true;
    try { await onChange(input.checked); } catch (e) {
      input.checked = !input.checked;
      toast(e.message, 'error');
    } finally { input.disabled = false; }
  });
  return h('label', { class: 'switch' }, input, h('span', { class: 'switch-ui', 'aria-hidden': 'true' }),
    h('span', { class: hideLabel ? 'sr-only' : 'switch-label' }, label));
}

export function downloadText(filename, text, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function debounce(fn, ms) {
  let t;
  const wrapped = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  wrapped.flush = (...args) => { clearTimeout(t); return fn(...args); };
  wrapped.cancel = () => clearTimeout(t);
  return wrapped;
}

const dtf = new Intl.DateTimeFormat('en-AU', {
  timeZone: 'Australia/Sydney', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
});
/** Timestamp -> "Mon, 21 Dec 2026, 3:05 pm" in Sydney time. */
export const formatStamp = (ts) => (ts ? dtf.format(new Date(ts)) : '');

// ---- Form builder ----------------------------------------------------------------------
//
// Field spec: { name, label, type, required, hint, placeholder, half, options,
//   min, max, maxlength, rows, folder, showIf(values), validate(value, values),
//   fields (repeater), addLabel, presets }
// Types: text email url tel textarea number money date time select radio switch
//        colour image pdf tags list repeater heading

/** Images saved as site-relative paths ('assets/img/logo.png') need '../' when shown inside /admin. */
export function previewUrl(url) {
  const u = safeUrl(url);
  return u && !/^([a-z]+:|\/)/i.test(u) ? `../${u}` : u;
}

const isBlank = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

/** Add https:// to "instagram.com/club" style addresses; check the rest. */
export function normaliseUrl(v, { allowRelative = false } = {}) {
  const t = String(v || '').trim();
  if (!t) return { value: '' };
  if (/^(https?:|mailto:|tel:)/i.test(t)) return { value: t };
  // A page on this website ("contact.html", "play.html#sessions", "#form", "assets/docs/x.pdf"), not a domain.
  const isSitePath = /^(#|\.{0,2}\/)|^[\w-]+\.html?([?#].*)?$|^assets\//i.test(t);
  if (isSitePath) return allowRelative && !/\s/.test(t) ? { value: t }
    : { value: t, error: 'Please enter a full web address, e.g. https://www.example.com' };
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#].*)?$/i.test(t) && !/\s/.test(t)) return { value: `https://${t}` };
  if (allowRelative && safeUrl(t) !== '#' && !/\s/.test(t)) return { value: t };
  return { value: t, error: 'Please enter a full web address, e.g. https://www.example.com' };
}

export function buildForm(fields, initial = {}, { onChange } = {}) {
  const controls = new Map();
  const el = h('div', { class: 'form-grid' });
  const notify = () => { applyShowIf(); onChange?.(); };
  for (const spec of fields) {
    if (spec.type === 'heading') {
      el.append(h('div', { class: 'form-heading' }, h('h3', {}, spec.label), spec.hint ? h('p', {}, spec.hint) : null));
      continue;
    }
    const c = makeControl(spec, initial[spec.name], notify);
    controls.set(spec.name, c);
    el.append(c.el);
  }
  const raw = () => Object.fromEntries([...controls].map(([k, c]) => [k, c.raw()]));
  function applyShowIf() {
    const v = raw();
    for (const c of controls.values()) if (c.spec.showIf) c.el.hidden = !c.spec.showIf(v);
  }
  applyShowIf();
  let start = JSON.stringify(raw());

  return {
    el,
    /** Validate and return parsed values, or null (errors shown; first bad field focused unless focus: false). */
    read({ focus = true } = {}) {
      const rawValues = raw();
      const out = {};
      let first = null;
      for (const [name, c] of controls) {
        if (c.el.hidden) { out[name] = null; c.setError(''); continue; }
        const { value, error } = c.parse();
        const msg = error || (c.spec.validate ? c.spec.validate(value, rawValues) : '') || '';
        c.setError(msg);
        if (msg && !first) first = c;
        out[name] = value;
      }
      if (first) { if (focus) first.focus(); return null; }
      return out;
    },
    isDirty: () => JSON.stringify(raw()) !== start,
    markClean() { start = JSON.stringify(raw()); },
    control: (name) => controls.get(name),
    raw,
  };
}

function fieldShell(spec, id, control, { legend = false } = {}) {
  const hintId = spec.hint ? `${id}-hint` : null;
  const errId = `${id}-err`;
  const label = h(legend ? 'legend' : 'label', legend ? {} : { for: id }, spec.label,
    !spec.required && !['switch', 'repeater', 'list'].includes(spec.type) ? h('span', { class: 'optional' }, ' (optional)') : null);
  const err = h('p', { class: 'field-error', id: errId, hidden: true });
  const el = h(legend ? 'fieldset' : 'div', { class: ['field', spec.half && 'half', `type-${spec.type || 'text'}`] },
    spec.type === 'switch' ? null : label,
    spec.hint ? h('p', { class: 'hint', id: hintId }, spec.hint) : null,
    control, err);
  const setError = (msg, target) => {
    err.textContent = msg || '';
    err.hidden = !msg;
    (target || el.querySelector('input, select, textarea'))?.setAttribute('aria-invalid', msg ? 'true' : 'false');
  };
  return { el, setError, describedBy: [hintId, errId].filter(Boolean).join(' ') };
}

function makeControl(spec, value, notify) {
  const id = nextId(spec.name || 'f');
  const type = spec.type || 'text';
  const req = (v) => (spec.required && isBlank(v) ? `Please fill in "${spec.label}".` : '');
  const common = (extra = {}) => ({ id, name: spec.name, placeholder: spec.placeholder || null, maxlength: spec.maxlength || null,
    oninput: notify, onchange: notify, ...extra });

  // --- simple inputs ---
  if (['text', 'email', 'url', 'tel', 'textarea', 'number', 'money', 'date', 'time', 'select'].includes(type)) {
    let input;
    if (type === 'textarea') input = h('textarea', common({ rows: spec.rows || 4 }), value ?? '');
    else if (type === 'select') {
      input = h('select', common(), (spec.options || []).map((o) =>
        h('option', { value: o.value, selected: String(o.value) === String(value ?? '') || null }, o.label)));
    } else {
      const htmlType = { money: 'text', number: 'number', email: 'email', url: 'text', tel: 'tel', date: 'date', time: 'time' }[type] || 'text';
      const shown = type === 'money' ? centsToInput(value) : value ?? '';
      input = h('input', common({
        type: htmlType, value: shown, min: spec.min ?? null, max: spec.max ?? null, step: type === 'time' ? 300 : null,
        inputmode: type === 'money' ? 'decimal' : type === 'url' ? 'url' : null,
        autocomplete: spec.autocomplete || (type === 'email' ? 'email' : 'off'),
        spellcheck: ['url', 'email'].includes(type) ? 'false' : null,
      }));
    }
    const control = type === 'money' ? h('div', { class: 'input-prefix' }, h('span', { 'aria-hidden': 'true' }, '$'), input) : input;
    const shell = fieldShell(spec, id, control);
    input.setAttribute('aria-describedby', shell.describedBy);
    if (spec.required) input.setAttribute('aria-required', 'true');
    return {
      spec, el: shell.el, setError: (m) => shell.setError(m, input), focus: () => input.focus(),
      raw: () => input.value,
      parse() {
        const v = type === 'select' || type === 'date' || type === 'time' ? input.value : input.value.trim();
        const missing = req(v);
        if (missing) return { value: null, error: missing };
        if (isBlank(v)) return { value: type === 'money' || type === 'number' || type === 'date' || type === 'time' ? null : '' };
        if (type === 'email' && !EMAIL_RE.test(v)) return { value: v, error: 'That email address doesn\'t look right.' };
        if (type === 'url') {
          const r = normaliseUrl(v, spec);
          if (!r.error && r.value !== v) input.value = r.value;
          return r;
        }
        if (type === 'money') {
          const cents = parseMoney(v);
          return cents === null ? { value: null, error: 'Please enter a price in dollars, e.g. 70 or 70.50.' } : { value: cents };
        }
        if (type === 'number') {
          const n = Number(v);
          if (!Number.isInteger(n) || (spec.min !== undefined && n < spec.min) || (spec.max !== undefined && n > spec.max)) {
            return { value: null, error: `Please enter a whole number${spec.min !== undefined ? ` from ${spec.min}` : ''}${spec.max !== undefined ? ` to ${spec.max}` : ''}.` };
          }
          return { value: n };
        }
        if (spec.number) return { value: Number(v) };
        return { value: v };
      },
    };
  }

  if (type === 'radio') {
    const name = nextId(spec.name);
    const group = h('div', { class: 'choice-group' }, (spec.options || []).map((o) =>
      h('label', { class: 'choice' },
        h('input', { type: 'radio', name, value: o.value, checked: String(o.value) === String(value) || null, onchange: notify }),
        h('span', {}, o.label))));
    const shell = fieldShell(spec, id, group, { legend: true });
    const checked = () => group.querySelector('input:checked');
    return {
      spec, el: shell.el, setError: (m) => shell.setError(m, group.querySelector('input')),
      focus: () => (checked() || group.querySelector('input')).focus(),
      raw: () => checked()?.value ?? '',
      parse() {
        const v = checked()?.value ?? '';
        return req(v) ? { value: null, error: `Please choose "${spec.label}".` } : { value: spec.number ? Number(v) : v };
      },
    };
  }

  if (type === 'switch') {
    const input = h('input', { id, type: 'checkbox', role: 'switch', checked: value ? true : null, onchange: notify });
    const ctl = h('label', { class: 'switch', for: id }, input, h('span', { class: 'switch-ui', 'aria-hidden': 'true' }),
      h('span', { class: 'switch-label' }, spec.label));
    const shell = fieldShell(spec, id, ctl);
    if (spec.hint) input.setAttribute('aria-describedby', `${id}-hint`);
    return { spec, el: shell.el, setError: shell.setError, focus: () => input.focus(), raw: () => input.checked, parse: () => ({ value: input.checked }) };
  }

  if (type === 'colour') {
    const presets = spec.presets || ['#1E4FD8', '#0B1A3A', '#F5C400', '#157F3B', '#B42318', '#7A3BC2', '#0E7C86', '#C2410C'];
    const input = h('input', { id, type: 'color', value: value || presets[0], oninput: notify, onchange: notify });
    const swatches = h('div', { class: 'swatches', role: 'group', 'aria-label': `${spec.label}: quick choices` },
      presets.map((c) => h('button', {
        type: 'button', class: 'swatch', style: { '--swatch': c }, 'aria-label': `Use colour ${c}`, title: c,
        onclick: () => { input.value = c.toLowerCase(); notify(); },
      })));
    const shell = fieldShell(spec, id, h('div', { class: 'colour-field' }, input, swatches));
    return { spec, el: shell.el, setError: shell.setError, focus: () => input.focus(), raw: () => input.value, parse: () => ({ value: input.value.toUpperCase() }) };
  }

  if (type === 'tags') {
    const input = h('input', { id, type: 'text', value: (value || []).join(', '), oninput: notify, autocomplete: 'off', placeholder: spec.placeholder || null });
    const presets = h('div', { class: 'btn-row tight' }, (spec.presets || []).map((p) =>
      button(p.label, { kind: 'outline', small: true, onClick: () => { input.value = p.value.join(', '); notify(); } })));
    const shell = fieldShell(spec, id, h('div', {}, input, presets));
    input.setAttribute('aria-describedby', shell.describedBy);
    return {
      spec, el: shell.el, setError: (m) => shell.setError(m, input), focus: () => input.focus(), raw: () => input.value,
      parse() {
        const list = [...new Set(input.value.split(',').map((s) => s.trim()).filter(Boolean))];
        if (list.some((s) => s.length > 20)) return { value: list, error: 'Each option must be 20 characters or less.' };
        return { value: list };
      },
    };
  }

  if (type === 'image') return imageControl(spec, id, value, notify);
  if (type === 'pdf') return pdfControl(spec, id, value, notify);
  if (type === 'list' || type === 'repeater') return repeaterControl(spec, id, value, notify);
  throw new Error(`Unknown field type ${type}`);
}

// ---- Image field: preview, upload (resized), remove, alt text ----
function imageControl(spec, id, value, notify) {
  let url = value?.url || '';
  const preview = h('div', { class: 'image-preview' });
  const file = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', class: 'sr-only', tabindex: '-1', 'aria-hidden': 'true' });
  const status = h('p', { class: 'upload-status', role: 'status', 'aria-live': 'polite' });
  const uploadBtn = button(url ? 'Replace photo' : 'Upload photo', { kind: 'outline', small: true, icon: 'upload', onClick: () => file.click(), id });
  const removeBtn = button('Remove', { kind: 'ghost', small: true, icon: 'trash', onClick: () => { url = ''; render(); notify(); } });
  const altId = nextId('alt');
  const alt = h('input', { id: altId, type: 'text', value: value?.alt || '', maxlength: 200, oninput: notify, autocomplete: 'off' });
  const altErr = h('p', { class: 'field-error', id: `${altId}-err`, hidden: true });
  const altField = h('div', { class: 'field alt-field' },
    h('label', { for: altId }, spec.altLabel || 'Describe the photo'),
    h('p', { class: 'hint', id: `${altId}-hint` }, spec.altHint || 'For people who use screen readers, e.g. "Players celebrating a point at Niagara Park".'),
    alt, altErr);
  alt.setAttribute('aria-describedby', `${altId}-hint ${altId}-err`);

  function render() {
    fill(preview, url ? h('img', { src: previewUrl(url), alt: '' }) : h('div', { class: 'image-empty' }, icon('image'), h('span', {}, 'No photo yet')));
    uploadBtn.querySelector('.btn-label').textContent = url ? 'Replace photo' : 'Upload photo';
    removeBtn.hidden = !url || spec.required;
    altField.hidden = !url;
  }
  async function handle(f) {
    if (!f) return;
    status.textContent = 'Resizing and uploading…';
    uploadBtn.disabled = true;
    try {
      url = await uploadImage(f, spec.folder || 'images');
      if (!alt.value.trim() && spec.defaultAlt) alt.value = spec.defaultAlt();
      status.textContent = 'Uploaded. Remember to save.';
      render();
      notify();
      if (!alt.value.trim()) alt.focus();
    } catch (e) {
      status.textContent = '';
      toast(e.message, 'error');
    } finally { uploadBtn.disabled = false; file.value = ''; }
  }
  file.addEventListener('change', () => handle(file.files[0]));
  preview.addEventListener('dragover', (e) => { e.preventDefault(); preview.classList.add('is-drop'); });
  preview.addEventListener('dragleave', () => preview.classList.remove('is-drop'));
  preview.addEventListener('drop', (e) => { e.preventDefault(); preview.classList.remove('is-drop'); handle(e.dataTransfer.files[0]); });
  render();

  const box = h('div', { class: 'image-field' }, preview,
    h('div', { class: 'image-tools' }, h('div', { class: 'btn-row tight' }, uploadBtn, removeBtn), file,
      h('p', { class: 'hint' }, 'JPG, PNG or WebP. Big photos are shrunk automatically. You can also drag a photo onto the box.'),
      status));
  const shell = fieldShell(spec, id, h('div', {}, box, altField));
  return {
    spec, el: shell.el,
    setError(m) {
      const altProblem = m && url;
      shell.setError(altProblem ? '' : m, uploadBtn);
      altErr.textContent = altProblem ? m : ''; altErr.hidden = !altProblem;
      alt.setAttribute('aria-invalid', altProblem ? 'true' : 'false');
    },
    focus: () => (url ? alt : uploadBtn).focus(),
    raw: () => ({ url, alt: alt.value }),
    parse() {
      if (spec.required && !url) return { value: { url: '', alt: '' }, error: 'Please upload a photo.' };
      if (url && !alt.value.trim() && !spec.altOptional) return { value: { url, alt: '' }, error: 'Please describe the photo in a few words.' };
      return { value: { url, alt: url ? alt.value.trim() : '' } };
    },
  };
}

// ---- PDF/link field: paste a link or upload a PDF ----
function pdfControl(spec, id, value, notify) {
  const input = h('input', { id, type: 'text', inputmode: 'url', value: value || '', oninput: notify, autocomplete: 'off', spellcheck: 'false',
    placeholder: 'Paste a link, or upload a PDF' });
  const file = h('input', { type: 'file', accept: 'application/pdf', class: 'sr-only', tabindex: '-1', 'aria-hidden': 'true' });
  const status = h('span', { class: 'upload-status', role: 'status', 'aria-live': 'polite' });
  const up = button('Upload PDF', { kind: 'outline', small: true, icon: 'upload', onClick: () => file.click() });
  file.addEventListener('change', async () => {
    const f = file.files[0];
    if (!f) return;
    status.textContent = 'Uploading…';
    try {
      input.value = await uploadPdf(f, spec.folder || 'documents');
      status.textContent = 'Uploaded.';
      notify();
    } catch (e) { status.textContent = ''; toast(e.message, 'error'); } finally { file.value = ''; }
  });
  const shell = fieldShell(spec, id, h('div', { class: 'pdf-field' }, input, h('div', { class: 'btn-row tight' }, up, file, status)));
  input.setAttribute('aria-describedby', shell.describedBy);
  return {
    spec, el: shell.el, setError: (m) => shell.setError(m, input), focus: () => input.focus(), raw: () => input.value,
    parse() {
      const r = normaliseUrl(input.value, { allowRelative: true });
      if (!r.error) input.value = r.value;
      return r;
    },
  };
}

// ---- Repeater: a list of rows, each with the same small set of fields ----
// type 'list' is a repeater of plain strings (value: ['a', 'b']).
function repeaterControl(spec, id, value, notify) {
  const isList = spec.type === 'list';
  const sub = isList ? [{ name: 'text', label: spec.itemLabel || 'Text', type: 'text', required: true, maxlength: spec.maxlength }] : spec.fields;
  const rows = [];
  const listEl = h('ol', { class: 'repeater', role: 'list' });
  const addBtn = button(spec.addLabel || 'Add', { kind: 'outline', small: true, icon: 'plus', onClick: () => { addRow(isList ? '' : {}); renumber(); rows.at(-1).form.control(sub[0].name).focus(); notify(); } });

  function addRow(item) {
    const form = buildForm(sub.map((s) => ({ ...s, half: false })), isList ? { text: item } : item, { onChange: notify });
    const row = { form };
    const up = iconButton('arrow-up', 'Move up', () => move(row, -1));
    const down = iconButton('arrow-down', 'Move down', () => move(row, 1));
    const del = iconButton('trash', 'Remove', () => {
      const i = rows.indexOf(row);
      rows.splice(i, 1);
      row.el.remove();
      renumber();
      notify();
      (rows[Math.min(i, rows.length - 1)]?.form.control(sub[0].name) ?? { focus: () => addBtn.focus() }).focus();
    }, { class: 'danger' });
    row.el = h('li', { class: ['repeater-row', isList && 'is-simple'] }, form.el, h('div', { class: 'repeater-tools' }, up, down, del));
    row.buttons = { up, down };
    rows.push(row);
    listEl.append(row.el);
  }
  function move(row, dir) {
    const i = rows.indexOf(row);
    const j = i + dir;
    if (j < 0 || j >= rows.length) return;
    rows.splice(i, 1);
    rows.splice(j, 0, row);
    if (dir < 0) listEl.insertBefore(row.el, rows[j + 1].el); else rows[j - 1].el.after(row.el);
    renumber();
    (dir < 0 ? row.buttons.up : row.buttons.down).focus();
    notify();
  }
  function renumber() {
    rows.forEach((r, i) => {
      r.buttons.up.disabled = i === 0;
      r.buttons.down.disabled = i === rows.length - 1;
      r.el.querySelectorAll('label').forEach((l) => {
        if (!l.dataset.base) l.dataset.base = l.firstChild.textContent;
        l.firstChild.textContent = `${l.dataset.base} ${i + 1}`;
      });
    });
    addBtn.hidden = spec.max ? rows.length >= spec.max : false;
  }
  (value || []).forEach(addRow);
  renumber();

  const shell = fieldShell(spec, id, h('div', {}, listEl, addBtn), { legend: true });
  return {
    spec, el: shell.el, setError: shell.setError, focus: () => (rows[0]?.form.control(sub[0].name) ?? addBtn).focus(),
    raw: () => rows.map((r) => (isList ? r.form.raw().text : r.form.raw())),
    parse() {
      const out = [];
      let bad = false;
      for (const r of rows) {
        const v = r.form.read({ focus: false });
        if (!v) { bad = true; break; }
        out.push(isList ? v.text : v);
      }
      return bad ? { value: out, error: 'Please fix the highlighted rows.' } : { value: out };
    },
  };
}
