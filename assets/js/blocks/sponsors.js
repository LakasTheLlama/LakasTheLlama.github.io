/* Sponsor logo grid. Logos are grey until hovered/focused, then full colour. */
import { h, img, link } from '../lib/dom.js';
import { sectionHead, section, emptyState } from './_shared.js';

export function render(data, ctx) {
  const sponsors = ctx.data.sponsors || [];
  const tiles = sponsors.map((s) => {
    const logo = img({ url: s.logo_url, alt: s.logo_alt || s.name }, null, { width: 240, height: 120 });
    const content = logo || h('span', { class: 'sponsor-name' }, s.name);
    return s.website_url
      ? link(s.website_url, { class: 'sponsor', title: s.name }, content)
      : h('div', { class: 'sponsor', title: s.name }, content);
  });
  return section('dark', 'sponsors',
    sectionHead(data),
    tiles.length ? h('div', { class: 'sponsor-grid' }, tiles)
      : emptyState(ctx.editable ? 'No sponsors yet. Add them under "Sponsors" in the admin menu.' : 'Sponsors coming soon.'));
}
