/* =============================================================================
   Live preview of a public page, inside the admin.
   -----------------------------------------------------------------------------
   Loads the real page file (e.g. ../play.html?edit=1) in an <iframe>. In that
   mode page.js doesn't fetch anything; it hands us its renderBundle() and we
   draw the page from the admin's draft. So the preview uses exactly the same
   code as the live website.
     "Desktop" draws the page 1280px wide and shrinks it to fit;
     "Phone" draws it 390px wide.
   Clicking a section calls onSelect(blockId, fieldPath). Links don't navigate
   and forms don't send inside the preview.
   ============================================================================= */
import { h } from '../../lib/dom.js';
import { pageFile } from './ops.js';

const WIDTHS = { desktop: 1280, phone: 390 };

// Styles added inside the preview page (colours come from the site's own variables).
const PREVIEW_CSS = `
  [data-block-id] { position: relative; cursor: pointer; }
  [data-block-id]:hover { outline: 2px dashed var(--c-primary); outline-offset: -2px; }
  [data-block-id].ccvc-selected { outline: 4px solid var(--c-accent); outline-offset: -4px; }
  [data-block-id][data-hidden="true"] { opacity: 0.45; }
  [data-block-id][data-hidden="true"]::before {
    content: 'Hidden from visitors'; position: absolute; top: 0.75rem; left: 0.75rem; z-index: 5;
    background: var(--c-dark); color: var(--c-on-dark); font: 700 0.8rem/1 var(--font-body);
    padding: 0.4rem 0.6rem; border-radius: 4px; }
  .site-header, .site-footer { cursor: default; }
  html { scroll-behavior: smooth; }
`;

export function createPreview({ slug, title, onSelect, onOutside, interactive = true }) {
  const frame = h('iframe', {
    src: `../${pageFile(slug)}?edit=1`, title: `Preview of the ${title} page`, class: 'preview-frame',
    tabindex: interactive ? null : '-1',
  });
  const stage = h('div', { class: 'preview-stage' }, frame);
  const el = h('div', { class: 'preview-box' }, stage);
  let device = 'desktop';
  let ready = false;
  let queued = null;
  let selected = null;
  let readyResolve;
  const whenReady = new Promise((r) => { readyResolve = r; });

  function fit() {
    const width = WIDTHS[device];
    const avail = el.clientWidth || width;
    const scale = Math.min(1, avail / width);
    frame.style.width = `${width}px`;
    frame.style.height = `${Math.max(200, el.clientHeight / scale)}px`;
    frame.style.transform = `scale(${scale})`;
    stage.style.width = `${width * scale}px`;
    el.dataset.device = device;
  }
  const ro = new ResizeObserver(fit);
  ro.observe(el);

  function onMessage(e) {
    if (e.source !== frame.contentWindow || e.data?.type !== 'ccvc:page-ready') return;
    const doc = frame.contentDocument;
    doc.head.append(h('style', {}, PREVIEW_CSS));
    if (interactive) {
      doc.addEventListener('click', (ev) => {
        if (ev.target.closest('a')) ev.preventDefault();
        const block = ev.target.closest('[data-block-id]');
        if (!block) { if (ev.target.closest('.site-header, .site-footer')) onOutside?.(); return; }
        const f = ev.target.closest('[data-field], [data-image]');
        onSelect?.(block.dataset.blockId, f?.dataset.field || f?.dataset.image || '');
      }, true);
    } else {
      doc.addEventListener('click', (ev) => { if (ev.target.closest('a')) ev.preventDefault(); }, true);
    }
    doc.addEventListener('submit', (ev) => ev.preventDefault(), true);
    ready = true;
    readyResolve();
    if (queued) { const b = queued; queued = null; render(b); }
  }
  window.addEventListener('message', onMessage);

  let drawing = Promise.resolve();
  function render(bundle) {
    if (!ready) { queued = bundle; return whenReady; }
    drawing = drawing.then(async () => {
      try {
        await frame.contentWindow.CCVC_PAGE.renderBundle(bundle, { source: 'draft', editable: true });
        markSelected(false);
      } catch (e) { console.error('[ccvc] preview failed', e); }
    });
    return drawing;
  }

  function markSelected(scroll = true) {
    const doc = frame.contentDocument;
    if (!ready || !doc) return;
    doc.querySelectorAll('.ccvc-selected').forEach((n) => n.classList.remove('ccvc-selected'));
    const target = selected && doc.querySelector(`[data-block-id="${CSS.escape(selected)}"]`);
    if (target) {
      target.classList.add('ccvc-selected');
      if (scroll) target.scrollIntoView({ block: 'start' });
    }
  }

  return {
    el,
    whenReady,
    render,
    select(id, { scroll = true } = {}) { selected = id; markSelected(scroll); },
    setDevice(d) { device = d; fit(); },
    destroy() { ro.disconnect(); window.removeEventListener('message', onMessage); },
  };
}
