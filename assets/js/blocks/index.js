/* =============================================================================
   Section registry
   -----------------------------------------------------------------------------
   Each section type lives in its own small file and is loaded only when a page
   actually uses it. A renderer is:  render(data, ctx) -> HTMLElement (a <section>)
     data  the section's own content (block.data)
     ctx   { settings, data (lists from the database), slug, index, headingTag,
             editable, today }
   To add a new section type: create blocks/<type>.js, add it below, and add it
   to the editor's "Add a section" library (assets/js/admin/editor/library.js).
   ============================================================================= */
import { h } from '../lib/dom.js';

export const BLOCKS = {
  hero:         () => import('./hero.js'),
  'text-image': () => import('./text-image.js'),
  cards:        () => import('./cards.js'),
  cta:          () => import('./cta.js'),
  sponsors:     () => import('./sponsors.js'),
  carousel:     () => import('./carousel.js'),
  socials:      () => import('./socials.js'),
  schedule:     () => import('./schedule.js'),
  draws:        () => import('./draws.js'),
  merch:        () => import('./merch.js'),
  faq:          () => import('./faq.js'),
  contact:      () => import('./contact.js'),
  committee:    () => import('./committee.js'),
};

/**
 * Render a list of blocks. Hidden blocks are skipped (or, in the editor,
 * shown dimmed). A broken section never takes the whole page down.
 */
export async function renderBlocks(blocks = [], baseCtx = {}) {
  const visible = blocks.filter((b) => baseCtx.editable || !b.hidden);
  const modules = await Promise.all(visible.map((b) =>
    (BLOCKS[b.type]?.() ?? Promise.resolve(null)).catch((err) => { console.error(`[ccvc] couldn't load section "${b.type}"`, err); return null; })));

  let firstHeading = true;
  return visible.map((block, i) => {
    const mod = modules[i];
    let el = null;
    try {
      if (!mod) throw new Error(`Unknown section type "${block.type}"`);
      const ctx = { ...baseCtx, index: i, headingTag: firstHeading && block.type === 'hero' ? 'h1' : 'h2', block };
      el = mod.render(block.data || {}, ctx);
      if (block.type === 'hero') firstHeading = false;
    } catch (err) {
      console.error(`[ccvc] section "${block.type}" (${block.id}) failed to render`, err);
      if (!baseCtx.editable) return null;
      el = h('section', { class: 'section tone-soft' }, h('div', { class: 'container empty-state' },
        `This "${block.type}" section couldn't be shown. Try undoing your last change.`));
    }
    if (!el) return null;
    el.dataset.blockId = block.id;
    el.dataset.blockType = block.type;
    if (block.hidden) el.dataset.hidden = 'true';
    return el;
  }).filter(Boolean);
}

/** Standard section heading: eyebrow + title (with highlight) + intro text. */
export { sectionHead } from './_shared.js';
