/* =============================================================================
   Shared layout: theme colours, header (logo, nav, hamburger, ticker), footer.
   Everything here comes from the site settings (admin -> Settings / editor).
   Elements carry data-field markers with data-scope="settings" so the visual
   editor can edit the ticker, footer text, etc. in place.
   ============================================================================= */
import { h, link, img, safeUrl, field, prefersReducedMotion } from './lib/dom.js';
import { icon } from './lib/icons.js';
import { formatDate } from './lib/dates.js';
import { timeAgo } from './lib/format.js';

const HEX = /^#[0-9a-f]{6}$/i;
const THEME_KEYS = { primary: '--c-primary', dark: '--c-dark', accent: '--c-accent', background: '--c-bg', text: '--c-text' };
export const SOCIALS = [
  ['youtube', 'youtube'], ['instagram', 'instagram'], ['facebookIndoor', 'facebook'],
  ['facebookBeach', 'facebook'], ['whatsapp', 'whatsapp'],
];

/** Apply the theme colours and remember them so the next visit paints instantly. */
export function applyTheme(theme = {}, { remember = true } = {}) {
  const root = document.documentElement;
  for (const [key, cssVar] of Object.entries(THEME_KEYS)) {
    if (HEX.test(theme[key] || '')) root.style.setProperty(cssVar, theme[key]);
    else root.style.removeProperty(cssVar);
  }
  if (remember) {
    try { localStorage.setItem('ccvc:theme', JSON.stringify(theme)); } catch { /* ignore */ }
  }
}

/** Which nav link is the current page? */
function isCurrent(url) {
  const here = location.pathname.split('/').pop() || 'index.html';
  const target = String(url || '').split(/[?#]/)[0].split('/').pop() || 'index.html';
  return here === target;
}

// ---- Header ----------------------------------------------------------------------

let headerListeners = null;   // so re-rendering (in the editor) doesn't stack listeners

export function renderHeader(settings) {
  headerListeners?.abort();
  headerListeners = new AbortController();
  const { signal } = headerListeners;
  const navItems = settings.nav || [];
  const openIcon = icon('menu');
  const closeIcon = icon('x');
  closeIcon.style.display = 'none';
  const toggleLabel = h('span', {}, 'Menu');
  const toggle = h('button', { class: 'nav-toggle', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'nav-links' },
    openIcon, closeIcon, toggleLabel);
  const list = h('ul', { id: 'nav-links', class: 'nav-links', role: 'list' },
    navItems.map((item, i) => h('li', {},
      h('a', {
        href: safeUrl(item.url) || '#',
        class: item.highlight ? 'nav-cta' : null,
        'aria-current': isCurrent(item.url) ? 'page' : null,
        'data-field': `nav.${i}.label`,
      }, item.label))));

  const setOpen = (open) => {
    list.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    // Update in place: replacing the button's contents mid-click would make the
    // "click outside closes the menu" handler think the click came from outside.
    openIcon.style.display = open ? 'none' : '';
    closeIcon.style.display = open ? '' : 'none';
    toggleLabel.textContent = open ? 'Close' : 'Menu';
  };
  toggle.addEventListener('click', () => setOpen(!list.classList.contains('is-open')));
  list.addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && list.classList.contains('is-open')) { setOpen(false); toggle.focus(); }
  }, { signal });
  document.addEventListener('click', (e) => {
    const insideHeader = e.composedPath().some((n) => n.classList?.contains('site-header'));
    if (list.classList.contains('is-open') && !insideHeader) setOpen(false);
  }, { signal });

  const logo = settings.logo?.url
    ? img(settings.logo, 'logo', { alt: `${settings.clubName || 'Club'} - home`, eager: true, width: 142, height: 80 })
    : h('span', { class: 'brand-name' }, settings.shortName || 'CCVC');

  const header = h('header', { class: 'site-header', 'data-scope': 'settings' },
    h('div', { class: 'container nav-bar' },
      h('a', { class: 'brand', href: 'index.html' }, logo),
      toggle,
      h('nav', { class: 'main-nav', 'aria-label': 'Main' }, list)),
    renderTicker(settings.ticker));

  // Shadow once the page scrolls.
  const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 4);
  window.addEventListener('scroll', onScroll, { passive: true, signal });
  onScroll();
  return header;
}

export function renderTicker(ticker) {
  const items = (ticker?.items || []).filter((t) => t && t.trim());
  if (!ticker?.enabled || !items.length) return null;

  const makeList = (hidden) => items.map((text, i) =>
    h('span', { class: 'ticker-item', 'aria-hidden': hidden ? 'true' : null,
      'data-field': hidden ? null : `ticker.items.${i}` }, text));

  const track = h('div', { class: 'ticker-track' }, makeList(false), makeList(true));
  const chars = items.join('').length;
  track.style.setProperty('--ticker-duration', `${Math.max(20, Math.round(chars * 0.28))}s`);

  const wrap = h('div', { class: 'ticker', role: 'region', 'aria-label': 'Club notices' }, track);
  if (!prefersReducedMotion()) {
    const btn = h('button', { class: 'ticker-pause', type: 'button', 'aria-pressed': 'false' }, 'Pause');
    btn.addEventListener('click', () => {
      const paused = wrap.classList.toggle('is-paused');
      btn.setAttribute('aria-pressed', String(paused));
      btn.textContent = paused ? 'Play' : 'Pause';
    });
    wrap.append(btn);
  }
  return wrap;
}

// ---- Footer ----------------------------------------------------------------------

export function renderFooter(settings) {
  const footer = settings.footer || {};
  const contact = settings.contact || {};
  const socials = settings.socials || {};
  const year = new Date().getFullYear();

  const socialLinks = SOCIALS
    .filter(([key]) => socials[key]?.url)
    .map(([key, ico]) => link(socials[key].url, { 'aria-label': `${socials[key].label || key} - ${socials[key].blurb || ''}`.trim() }, icon(ico)));
  if (contact.email) socialLinks.push(h('a', { href: `mailto:${contact.email}`, 'aria-label': `Email ${contact.email}` }, icon('mail')));

  const policies = (footer.policies || []).filter((p) => p.label && p.url);

  return h('footer', { class: 'site-footer', 'data-scope': 'settings' },
    h('div', { class: 'container' },
      h('div', { class: 'footer-grid' },
        h('div', { class: 'footer-brand' },
          settings.logo?.url ? img(settings.logo, 'logo', { width: 142, height: 80 }) : null,
          field('p', 'footer.blurb', footer.blurb),
          socialLinks.length ? h('div', { class: 'social-icons' }, socialLinks) : null),

        h('nav', { class: 'footer-col', 'aria-label': 'Footer' },
          h('h2', {}, 'Navigate'),
          h('ul', { role: 'list' }, (settings.nav || []).map((n) => h('li', {}, h('a', { href: safeUrl(n.url) }, n.label))))),

        policies.length ? h('div', { class: 'footer-col' },
          h('h2', {}, 'Policies'),
          h('ul', { role: 'list' }, policies.map((p) => h('li', {}, link(p.url, {}, p.label))))) : null,

        h('div', { class: 'footer-col' },
          h('h2', {}, 'Contact'),
          h('ul', { role: 'list' },
            contact.email ? h('li', {}, h('a', { href: `mailto:${contact.email}` }, icon('mail'), contact.email)) : null,
            contact.phone ? h('li', {}, h('a', { href: `tel:${contact.phone.replace(/\s/g, '')}` }, icon('phone'), contact.phone)) : null,
            contact.location ? h('li', {}, contact.locationUrl
              ? link(contact.locationUrl, {}, icon('map-pin'), contact.location)
              : h('span', {}, icon('map-pin'), contact.location)) : null))),

      h('div', { class: 'footer-bottom' },
        h('span', {}, `© ${year} ${settings.legalName || `${settings.clubName || 'Central Coast Volleyball Club'} Inc.`}`),
        footer.affiliation?.label
          ? h('span', {}, 'Affiliated with ', link(footer.affiliation.url, {}, footer.affiliation.label))
          : null)));
}

// ---- Status notice (cached / demo content) ------------------------------------------

export function renderNotice(source, bundle) {
  let text = '';
  if (source === 'cache') {
    text = `We couldn't reach the club database, so you're seeing a copy saved ${timeAgo(bundle.savedAt)}. Some details may be out of date.`;
  } else if (source === 'demo') {
    text = bundle.mode === 'demo' && bundle.data?.draws?.today
      ? `Preview mode: showing sample content (as of ${formatDate(bundle.data.draws.today, 'dm')}). The website isn't connected to the club database yet.`
      : 'Preview mode: showing sample content. The website isn\'t connected to the club database yet.';
  }
  if (!text) return null;
  return h('div', { class: 'site-notice', role: 'note' }, h('div', { class: 'container' }, icon('info'), h('span', {}, text)));
}
