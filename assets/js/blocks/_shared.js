/* Pieces shared by several section renderers. */
import { h, field, heading, paragraphs, link } from '../lib/dom.js';
import { icon } from '../lib/icons.js';

/** Eyebrow + heading (+ optional intro) used at the top of most sections. */
export function sectionHead(data, { tag = 'h2', align = 'center', text = true } = {}) {
  const title = heading(tag, data);
  const eyebrow = field('p', 'eyebrow', data.eyebrow, { class: 'eyebrow' });
  const intro = text ? paragraphs('text', data.text) : null;
  if (!title && !eyebrow && !intro) return null;
  return h('header', { class: ['section-head', align === 'left' && 'align-left'] }, eyebrow, title, intro);
}

/** A button from { label, url, style: 'accent'|'outline'|'dark'|'primary' }. */
export function button(btn, path, { arrow = false } = {}) {
  if (!btn?.label) return null;
  const style = { accent: 'btn-accent', outline: 'btn-outline', dark: 'btn-dark' }[btn.style] || '';
  return link(btn.url, { class: ['btn', style] },
    h('span', { 'data-field': `${path}.label` }, btn.label), arrow ? icon('arrow-right') : null);
}

export function buttonRow(buttons = [], path = 'buttons') {
  const items = buttons.map((b, i) => button(b, `${path}.${i}`)).filter(Boolean);
  return items.length ? h('div', { class: 'btn-row' }, items) : null;
}

/** Friendly empty state. */
export function emptyState(message, iconName = 'info') {
  return h('div', { class: 'empty-state' }, icon(iconName), h('p', {}, message));
}

/** <section class="section tone-x"><div class="container">...children</div></section> */
export function section(tone, extraClass, ...children) {
  return h('section', { class: ['section', `tone-${tone}`, extraClass] }, h('div', { class: 'container' }, ...children));
}
