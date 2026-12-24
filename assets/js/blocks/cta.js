/* Call-to-action band in the club gold. */
import { h, field, heading } from '../lib/dom.js';
import { buttonRow } from './_shared.js';

export function render(data) {
  // On the gold band the "accent" button style becomes navy (see .tone-accent in base.css).
  return h('section', { class: 'section tone-accent cta' },
    h('div', { class: 'container' },
      heading('h2', data),
      field('p', 'text', data.text, { class: 'lead' }),
      buttonRow(data.buttons)));
}
