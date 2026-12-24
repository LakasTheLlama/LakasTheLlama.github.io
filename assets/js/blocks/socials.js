/* Social media link tiles + optional embed (latest YouTube video or an Instagram post),
   switched on/off in admin -> Settings -> Social media. */
import { h, link, whenVisible, loadScript, safeUrl } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { SOCIALS } from '../layout.js';
import { sectionHead, section, emptyState } from './_shared.js';
import { youTubeLite } from './carousel.js';

function embed(settings) {
  const e = settings.embed || {};
  if (!e.enabled || !e.url) return null;

  if (e.type === 'instagram') {
    // Instagram's own embed script turns this blockquote into the post. Loaded only when scrolled near.
    const box = h('div', { class: 'social-embed' },
      h('blockquote', { class: 'instagram-media', 'data-instgrm-permalink': safeUrl(e.url), 'data-instgrm-version': '14',
        style: { margin: '0 auto', maxWidth: '540px', width: '100%' } },
        link(e.url, {}, 'View this post on Instagram')));
    whenVisible(box, () => loadScript('https://www.instagram.com/embed.js')
      .then(() => window.instgrm?.Embeds?.process())
      .catch(() => {}));
    return box;
  }

  const video = youTubeLite(e.url, e.title || 'Latest club video');
  return video ? h('div', { class: 'social-embed' }, h('div', { class: 'slide' }, video)) : null;
}

export function render(data, ctx) {
  const socials = ctx.settings.socials || {};
  const tiles = SOCIALS.filter(([key]) => socials[key]?.url).map(([key, brand]) => {
    const s = socials[key];
    return link(s.url, { class: 'card social-tile', 'data-brand': brand },
      h('span', { class: 'tile-icon' }, icon(brand)),
      h('span', {}, h('strong', {}, s.label || brand), h('small', {}, s.blurb || '')));
  });

  return section('soft', 'socials',
    sectionHead(data),
    tiles.length ? h('div', { class: 'social-tiles' }, tiles)
      : emptyState(ctx.editable ? 'Add your social media links in Settings → Social media.' : 'Follow us soon!'),
    embed(ctx.settings));
}
