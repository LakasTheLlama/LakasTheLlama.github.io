/* Committee contact cards: photo (or initials), name, role, phone and email. */
import { h, img } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { initials } from '../lib/format.js';
import { sectionHead, section, emptyState } from './_shared.js';

export function render(data, ctx) {
  const people = ctx.data.committee || [];
  const cards = people.map((p) => h('article', { class: 'card person' },
    img({ url: p.photo_url, alt: p.photo_alt || `Photo of ${p.name}` }, null, { class: 'avatar', width: 96, height: 96 })
      || h('div', { class: 'avatar', 'aria-hidden': 'true' }, initials(p.name)),
    h('h3', {}, p.name),
    p.role ? h('p', { class: 'role' }, p.role) : null,
    h('div', { class: 'person-links' },
      p.phone ? h('a', { href: `tel:${p.phone.replace(/[^\d+]/g, '')}` }, icon('phone'), h('span', {}, p.phone)) : null,
      p.email ? h('a', { href: `mailto:${p.email}` }, icon('mail'), h('span', {}, p.email)) : null)));

  return section('soft', 'committee',
    sectionHead(data),
    cards.length ? h('div', { class: 'people' }, cards)
      : emptyState(ctx.editable ? 'No committee members yet. Add them under "Committee" in the admin menu.' : 'Committee details coming soon.', 'users'));
}
