/* =============================================================================
   Page entry point (every public page loads this one script).
   <body data-page="home"> says which page to load.
   Flow: load bundle (1 request) -> theme -> header/footer -> sections.
   ============================================================================= */
import { loadPage } from './data.js';
import { applyTheme, renderHeader, renderFooter, renderNotice } from './layout.js';
import { renderBlocks } from './blocks/index.js';
import { h, clear } from './lib/dom.js';
import { icon } from './lib/icons.js';
import { todayISO } from './lib/dates.js';

const slug = document.body.dataset.page || 'home';

/**
 * Draw a page from a bundle. Exported so the visual editor can redraw the
 * page instantly from a draft without reloading.
 */
export async function renderBundle(bundle, { source = 'live', editable = false } = {}) {
  const settings = bundle.settings || {};
  const page = bundle.page || { title: '', blocks: [] };
  applyTheme(settings.theme, { remember: !editable });

  // Header + optional notice
  const headerSlot = document.getElementById('site-header');
  headerSlot.replaceChildren(renderHeader(settings));
  const notice = renderNotice(source, bundle);
  if (notice) headerSlot.append(notice);

  // Sections
  const sections = await renderBlocks(page.blocks, {
    settings,
    data: bundle.data || {},
    slug,
    editable,
    today: bundle.data?.schedule?.today || bundle.data?.draws?.today || todayISO(),
  });
  const main = clear(document.getElementById('main'));
  // Every page needs exactly one <h1>; heroes provide it, otherwise add a hidden one.
  if (!sections.some((s) => s.querySelector('h1'))) main.append(h('h1', { class: 'sr-only' }, page.title));
  main.append(...sections);
  main.removeAttribute('aria-busy');

  document.getElementById('site-footer').replaceChildren(renderFooter(settings));

  // Title and description for search engines / link previews.
  const club = settings.clubName || 'Central Coast Volleyball Club';
  document.title = slug === 'home' ? `${club} | ${settings.shortName || 'CCVC'}` : `${page.title} | ${club}`;
  const desc = settings.seo?.description;
  if (desc) document.querySelector('meta[name="description"]')?.setAttribute('content', desc);
}

function renderFatalError(err) {
  console.error('[ccvc] page failed to load', err);
  const main = clear(document.getElementById('main'));
  main.removeAttribute('aria-busy');
  main.append(h('div', { class: 'container page-error' },
    icon('alert'),
    h('h1', {}, 'Sorry, this page isn\'t loading'),
    h('p', {}, 'We\'re having trouble reaching the club\'s database. Please check your connection and try again in a few minutes.'),
    h('p', {}, 'Need us urgently? Email ', h('a', { href: 'mailto:secretary.ccvc@gmail.com' }, 'secretary.ccvc@gmail.com'), '.'),
    h('div', { class: 'btn-row', style: { justifyContent: 'center' } },
      h('button', { class: 'btn', type: 'button', onclick: () => location.reload() }, 'Try again'))));
}

async function boot() {
  // Inside the admin editor the page is drawn by the editor (stage 4), not from the network.
  if (new URLSearchParams(location.search).has('edit') && window.parent !== window) {
    window.CCVC_PAGE = { renderBundle, slug };
    window.parent.postMessage({ type: 'ccvc:page-ready', slug }, location.origin);
    return;
  }
  try {
    const { bundle, source } = await loadPage(slug);
    await renderBundle(bundle, { source });
    // Jump to #anchors once content exists.
    if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  } catch (err) {
    renderFatalError(err);
  }
}

boot();
