/* Frequently asked questions: accessible accordion using native <details>. */
import { h, paragraphs } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { sectionHead, section, emptyState } from './_shared.js';

export function render(data, ctx) {
  const items = data.items || [];
  return section('light', 'faq',
    sectionHead(data),
    items.length
      ? h('div', { class: 'faq-list' }, items.map((item, i) => h('details', { class: 'faq-item', open: ctx.editable || null },
          h('summary', {}, h('span', { 'data-field': `items.${i}.q` }, item.q), icon('chevron-down')),
          paragraphs(`items.${i}.a`, item.a, { class: 'faq-answer' }))))
      : emptyState('No questions added yet.'));
}
