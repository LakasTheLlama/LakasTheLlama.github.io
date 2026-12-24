/* =============================================================================
   Media carousel: photos and YouTube videos.
   - Native horizontal scrolling with scroll-snap = smooth swipe on phones.
   - Arrow buttons and dots for mouse/keyboard; arrow keys work when focused.
   - Images lazy-load; videos show a thumbnail and only load YouTube when played.
   ============================================================================= */
import { h, img, nextId, safeUrl } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { youTubeId } from '../lib/format.js';
import { sectionHead, section, emptyState, button } from './_shared.js';

/** A YouTube thumbnail that swaps itself for the real player when clicked. */
export function youTubeLite(url, title = 'Video') {
  const id = youTubeId(url);
  if (!id) return null;
  const thumb = h('img', { src: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, alt: '', loading: 'lazy', decoding: 'async' });
  const play = h('button', { class: 'yt-play', type: 'button', 'aria-label': `Play video: ${title}` }, h('span', {}, icon('play')));
  const wrap = h('div', { class: 'yt-lite', style: { position: 'absolute', inset: '0' } }, thumb, play);
  play.addEventListener('click', () => {
    wrap.replaceChildren(h('iframe', {
      src: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`,
      title, allow: 'accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen',
      allowfullscreen: true, style: { width: '100%', height: '100%' },
    }));
  });
  return wrap;
}

export function render(data, ctx) {
  const items = (data.items || []).filter((it) => it.url);
  if (!items.length) {
    return section('light', 'carousel-section', sectionHead(data),
      emptyState(ctx.editable ? 'Add photos or YouTube links to this carousel.' : 'Photos coming soon.'));
  }

  const trackId = nextId('carousel');
  const slides = items.map((it, i) => {
    const label = `${i + 1} of ${items.length}`;
    const media = it.type === 'youtube'
      ? youTubeLite(it.url, it.caption || it.alt || 'Club video')
      : img({ url: safeUrl(it.url), alt: it.alt }, `items.${i}`);
    return h('figure', { class: 'slide', role: 'group', 'aria-roledescription': 'slide', 'aria-label': label },
      media,
      it.caption ? h('figcaption', { 'data-field': `items.${i}.caption` }, it.caption) : null);
  });

  const track = h('div', { class: 'carousel-track', id: trackId, tabindex: '0', 'aria-label': 'Use arrow keys to move between slides' }, slides);
  const prev = h('button', { class: 'icon-btn', type: 'button', 'aria-controls': trackId, 'aria-label': 'Previous slide' }, icon('chevron-left'));
  const next = h('button', { class: 'icon-btn', type: 'button', 'aria-controls': trackId, 'aria-label': 'Next slide' }, icon('chevron-right'));
  const dots = h('div', { class: 'carousel-dots' }, items.map((_, i) =>
    h('button', { type: 'button', 'aria-controls': trackId, 'aria-label': `Go to slide ${i + 1}` })));

  let current = 0;
  const goTo = (i) => {
    const target = slides[Math.max(0, Math.min(items.length - 1, i))];
    track.scrollTo({ left: target.offsetLeft - (track.clientWidth - target.clientWidth) / 2, behavior: 'smooth' });
  };
  const update = () => {
    // The slide whose centre is closest to the track's centre is "current".
    const mid = track.scrollLeft + track.clientWidth / 2;
    let best = 0;
    slides.forEach((s, i) => {
      if (Math.abs(s.offsetLeft + s.clientWidth / 2 - mid) < Math.abs(slides[best].offsetLeft + slides[best].clientWidth / 2 - mid)) best = i;
    });
    current = best;
    [...dots.children].forEach((d, i) => d.setAttribute('aria-current', String(i === current)));
    prev.disabled = current === 0;
    next.disabled = current === items.length - 1;
  };
  prev.addEventListener('click', () => goTo(current - 1));
  next.addEventListener('click', () => goTo(current + 1));
  [...dots.children].forEach((d, i) => d.addEventListener('click', () => goTo(i)));
  track.addEventListener('scroll', () => requestAnimationFrame(update), { passive: true });
  track.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); goTo(current + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(current - 1); }
  });
  requestAnimationFrame(update);

  return section('light', 'carousel-section',
    sectionHead(data),
    h('div', { class: 'carousel', role: 'region', 'aria-roledescription': 'carousel', 'aria-label': data.title || 'Media' },
      track,
      items.length > 1 ? h('div', { class: 'carousel-controls' }, prev, dots, next) : null),
    data.button?.label ? h('div', { class: 'section-foot' }, button(data.button, 'button')) : null);
}
