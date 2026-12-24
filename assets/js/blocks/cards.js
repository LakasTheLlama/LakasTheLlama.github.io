/* A grid of cards. style: 'light' | 'dark' | 'numbered' (steps). */
import { h, field, paragraphs, link } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { sectionHead, button, section } from './_shared.js';

const DETAIL_ICONS = ['map-pin', 'clock', 'calendar', 'info'];

export function render(data) {
  const tone = data.style === 'dark' ? 'dark' : data.style === 'numbered' ? 'light' : 'soft';
  const cards = (data.cards || []).map((c, i) => {
    const p = `cards.${i}`;
    const body = h('div', { class: 'card-body' },
      field('h3', `${p}.title`, c.title),
      field('p', `${p}.price`, c.price, { class: 'card-price' }),
      paragraphs(`${p}.text`, c.text),
      c.details?.length ? h('ul', { class: 'card-details' }, c.details.map((d, j) =>
        h('li', {}, icon(DETAIL_ICONS[j] || 'info'), h('span', { 'data-field': `${p}.details.${j}` }, d)))) : null,
      c.link?.url ? link(c.link.url, { class: 'card-link' }, c.link.label || 'Find out more') : null);
    return h('article', { class: 'card' }, body);
  });

  return section(tone, ['cards', data.style === 'numbered' && 'cards-numbered'],
    sectionHead(data),
    h('div', { class: 'grid' }, cards),
    data.button?.label ? h('div', { class: 'section-foot' }, button(data.button, 'button', { arrow: true })) : null);
}
