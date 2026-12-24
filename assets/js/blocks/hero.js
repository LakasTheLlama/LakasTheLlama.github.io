/* Hero banner. size 'large' (home page, photo + stats) or 'small' (page header). */
import { h, field, heading, img } from '../lib/dom.js';
import { buttonRow } from './_shared.js';

export function render(data, ctx) {
  const large = data.size === 'large';
  const title = heading(ctx.headingTag, data, { class: large ? 'title-stack' : null });
  const photo = img(data.image, 'image', { eager: ctx.index === 0, fetchpriority: ctx.index === 0 ? 'high' : null });

  const stats = large && data.stats?.length
    ? h('ul', { class: 'hero-stats' }, data.stats.map((s, i) => h('li', {},
        h('span', { class: 'stat-value', 'data-field': `stats.${i}.value` }, s.value),
        h('span', { class: 'stat-label', 'data-field': `stats.${i}.label` }, s.label))))
    : null;

  return h('section', { class: ['hero', large ? 'hero-large' : 'hero-small'] },
    photo ? h('div', { class: 'hero-media' }, photo) : null,
    h('div', { class: 'container' },
      field('p', 'eyebrow', data.eyebrow, { class: 'eyebrow' }),
      title,
      field('p', 'text', data.text, { class: 'lead' }),
      buttonRow(data.buttons),
      stats));
}
