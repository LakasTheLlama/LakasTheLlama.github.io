/* =============================================================================
   Accessible form helpers: labelled fields, inline errors, a live status area.
   Validation messages are plain English and announced to screen readers.
   ============================================================================= */
import { h, nextId } from './dom.js';
import { icon } from './icons.js';

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const PHONE_RE = /^[0-9 +()-]{6,20}$/;

/**
 * A labelled input. opts: { label, name, type, required, hint, autocomplete,
 * options: [{value,label}] (for select), rows (textarea), maxlength, min, max, value, placeholder }
 */
export function inputField(opts) {
  const id = nextId(opts.name);
  const hintId = opts.hint ? `${id}-hint` : null;
  const errId = `${id}-err`;
  const common = {
    id, name: opts.name, required: opts.required || null,
    autocomplete: opts.autocomplete || null, maxlength: opts.maxlength || null,
    placeholder: opts.placeholder || null,
    'aria-describedby': [hintId, errId].filter(Boolean).join(' '),
  };
  let control;
  if (opts.type === 'textarea') {
    control = h('textarea', { ...common, rows: opts.rows || 5 }, opts.value || '');
  } else if (opts.type === 'select') {
    control = h('select', common,
      (opts.options || []).map((o) => h('option', { value: o.value, selected: o.value === opts.value || null }, o.label)));
  } else {
    control = h('input', {
      ...common, type: opts.type || 'text', value: opts.value ?? null,
      min: opts.min ?? null, max: opts.max ?? null, inputmode: opts.inputmode || null,
    });
  }
  return h('div', { class: ['field', opts.class] },
    h('label', { for: id }, opts.label, opts.required ? null : h('span', { class: 'optional' }, ' (optional)')),
    opts.hint ? h('p', { class: 'hint', id: hintId }, opts.hint) : null,
    control,
    h('p', { class: 'field-error', id: errId, hidden: true }));
}

/** Hidden "honeypot" field: invisible to people, tempting to bots. */
export function honeypot() {
  return h('div', { class: 'hp', 'aria-hidden': 'true' },
    h('label', {}, 'Leave this empty', h('input', { type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off' })));
}

/** Live region for "Sending...", success and error messages. */
export function statusArea() {
  return h('div', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
}

export function showStatus(area, kind, message) {
  area.replaceChildren();
  if (!kind) return;
  area.className = `form-status is-${kind}`;
  area.append(icon(kind === 'success' ? 'check' : kind === 'error' ? 'alert' : 'info'), h('span', {}, message));
}

/** Mark a field invalid (or clear it with message = ''). */
export function setError(control, message) {
  const err = document.getElementById(`${control.id}-err`);
  control.setAttribute('aria-invalid', message ? 'true' : 'false');
  if (err) { err.textContent = message; err.hidden = !message; }
}

/**
 * Validate a form against rules: { fieldName: (value, form) => 'error message' | '' }.
 * Shows inline errors, focuses the first bad field, returns the values or null.
 */
export function validate(form, rules) {
  const values = Object.fromEntries(new FormData(form).entries());
  for (const k of Object.keys(values)) if (typeof values[k] === 'string') values[k] = values[k].trim();
  let first = null;
  for (const [name, rule] of Object.entries(rules)) {
    const control = form.elements[name];
    if (!control || !control.id) continue;
    const msg = rule(values[name] ?? '', values) || '';
    setError(control, msg);
    if (msg && !first) first = control;
  }
  if (first) { first.focus(); return null; }
  return values;
}

// Common rules
export const required = (label) => (v) => (v ? '' : `Please enter ${label}.`);
export const email = (v) => (!v ? 'Please enter your email address.' : EMAIL_RE.test(v) ? '' : 'Please check your email address - it doesn\'t look quite right.');
export const optionalPhone = (v) => (!v || PHONE_RE.test(v) ? '' : 'Please enter a valid phone number, e.g. 0400 123 456.');

/** Short privacy note shown under every public form. */
export function privacyNote(clubName = 'Central Coast Volleyball Club') {
  return h('p', { class: 'privacy-note' },
    icon('info'),
    h('span', {},
      `Privacy: ${clubName} only uses these details to respond to you. They're stored securely, never sold or shared, and you can ask us to delete them at any time.`));
}
