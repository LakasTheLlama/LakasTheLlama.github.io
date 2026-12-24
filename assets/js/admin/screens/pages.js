/* =============================================================================
   Pages: the visual page editor.
   -----------------------------------------------------------------------------
   #/pages          list of the website's pages
   #/pages/<slug>   edit one page: sections list (or one section's form) on the
                    left, live preview on the right. Click a section in the
                    preview to edit it.
   Every change saves automatically into the page's DRAFT (drafts table, key
   "page:<slug>") and shows in the preview straight away. Nothing reaches the
   public website until someone presses Publish. Undo/Redo cover everything
   done since the editor was opened.
   Pages themselves are fixed (each is an HTML file); their sections are free.
   ============================================================================= */
import { CONFIG } from '../../../../config.js';
import { h, fill } from '../../lib/dom.js';
import { icon } from '../../lib/icons.js';
import { sb, q, rpc } from '../api.js';
import {
  pageHeader, button, iconButton, toast, confirmDialog, formDialog, openDialog, loading, errorBox, buildForm, debounce, formatStamp,
} from '../ui.js';
import { LIBRARY, ADD_ORDER, blockSummary, toForm, fromForm } from '../editor/library.js';
import {
  newId, insertBlock, moveBlock, duplicateBlock, removeBlock, updateBlock, pageFile, UndoHistory, splitFieldPath,
} from '../editor/ops.js';
import { createPreview } from '../editor/preview.js';

export default {
  title: 'Pages',
  render(main, ctx) {
    return ctx.params[0] ? renderEditor(main, ctx, ctx.params[0]) : renderList(main, ctx);
  },
};

const sameContent = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- Page list ------------------------------------------------------------------------------

async function renderList(main, ctx) {
  const body = h('div', {}, loading());
  main.append(pageHeader('Pages', 'Choose a page to change its words, photos and sections. You\'ll see a live preview as you go.'), body);
  try {
    const [pages, drafts] = await Promise.all([
      q(sb.from('pages').select('slug, title, blocks, sort').order('sort')),
      q(sb.from('drafts').select('key, data, updated_at, updated_by').like('key', 'page:%')),
    ]);
    const draftOf = Object.fromEntries(drafts.map((d) => [d.key.slice(5), d]));
    fill(body, h('ul', { class: 'page-cards', role: 'list' }, pages.map((p) => {
      const d = draftOf[p.slug];
      const changed = d && !(sameContent(d.data.blocks ?? p.blocks, p.blocks) && (d.data.title || p.title) === p.title);
      const blocks = d?.data.blocks ?? p.blocks;
      return h('li', { class: 'page-card' },
        h('div', { class: 'page-card-main' },
          h('h2', { class: 'item-title' }, h('a', { href: `#/pages/${p.slug}` }, d?.data.title || p.title)),
          h('p', { class: 'muted small' }, `${blocks.length} ${blocks.length === 1 ? 'section' : 'sections'} · ${pageFile(p.slug)}`),
          changed ? h('p', { class: 'chips' }, h('span', { class: 'chip is-new' }, 'Changes not live yet'),
            h('span', { class: 'small muted' }, ` Edited ${formatStamp(d.updated_at)}${d.updated_by ? ` by ${d.updated_by}` : ''}`)) : null),
        h('div', { class: 'btn-row tight' },
          h('a', { class: 'btn btn-small', href: `#/pages/${p.slug}` }, icon('pencil'), h('span', {}, 'Edit page')),
          h('a', { class: 'btn btn-small btn-ghost', href: `../${pageFile(p.slug)}`, target: '_blank', rel: 'noopener' },
            icon('external'), h('span', {}, 'View live'), h('span', { class: 'sr-only' }, ' (opens in a new tab)'))));
    })),
    h('p', { class: 'small muted' }, 'The pages themselves are fixed, but you can add, remove and reorder the sections on each one. ',
      'To change the menu at the top, go to ', h('a', { href: '#/settings/menu' }, 'Site settings → Menu'), '.'));
  } catch (e) {
    fill(body, errorBox(e.message, () => { fill(main); renderList(main, ctx); }));
  }
}

// ---- Editor ----------------------------------------------------------------------------------

async function renderEditor(main, ctx, slug) {
  const key = `page:${slug}`;
  const history = new UndoHistory();
  let bundle;                       // settings + lists for the preview
  let page;                         // { title, blocks } being edited
  let pages = [];
  let selectedId = null;
  let editing = null;               // { block, form } while a section's form is open
  let lastSavedAt = null;           // drafts.updated_at of our last save (to spot other people's edits)
  let pending = false;
  let destroyed = false;
  let sortable = null;              // drag-to-reorder on the section list

  main.classList.add('is-wide');
  const status = h('p', { class: 'save-status', role: 'status', 'aria-live': 'polite' });
  const undoBtn = button('Undo', { kind: 'outline', small: true, icon: 'undo', onClick: () => undoRedo('undo'), 'aria-keyshortcuts': 'Control+Z' });
  const redoBtn = button('Redo', { kind: 'outline', small: true, icon: 'redo', onClick: () => undoRedo('redo'), 'aria-keyshortcuts': 'Control+Shift+Z' });
  const deviceBtns = ['desktop', 'phone'].map((d) => h('button', {
    type: 'button', 'aria-pressed': String(d === 'desktop'), onclick: () => setDevice(d),
  }, icon(d === 'desktop' ? 'monitor' : 'smartphone'), h('span', {}, d === 'desktop' ? 'Computer' : 'Phone')));
  const viewBtns = ['panel', 'preview'].map((v) => h('button', {
    type: 'button', 'aria-pressed': String(v === 'panel'), onclick: () => setView(v),
  }, v === 'panel' ? 'Edit' : 'Preview'));
  const panel = h('div', { class: 'editor-panel' });
  const previewSlot = h('div', { class: 'editor-preview' });
  const editorEl = h('div', { class: 'editor', dataset: { view: 'panel' } }, panel, previewSlot);
  const pagePicker = h('select', { id: 'page-picker', onchange: () => ctx.navigate(`pages/${pagePicker.value}`) });

  main.append(
    h('div', { class: 'editor-head' },
      h('div', {},
        h('p', { class: 'breadcrumb' }, h('a', { href: '#/pages' }, 'Pages'), ' / '),
        h('h1', { tabindex: '-1' }, 'Edit page'),
        h('div', { class: 'field inline-field' }, h('label', { for: 'page-picker' }, 'Page'), pagePicker)),
      h('div', { class: 'editor-tools' },
        h('div', { class: 'btn-row tight' }, undoBtn, redoBtn),
        h('div', { class: 'segmented', role: 'group', 'aria-label': 'Preview size' }, deviceBtns),
        button('View live page', { kind: 'ghost', small: true, icon: 'external', onClick: () => window.open(`../${pageFile(slug)}`, '_blank', 'noopener') }))),
    h('div', { class: 'editor-status' }, status),
    h('div', { class: 'segmented editor-switch', role: 'group', 'aria-label': 'Show' }, viewBtns),
    editorEl);

  const body = h('div', {}, loading('Loading the page…'));
  panel.append(body);

  // ---- Load ----
  let preview;
  try {
    const [b, list, draftRows] = await Promise.all([
      rpc('get_draft_page', { p_slug: slug }),
      q(sb.from('pages').select('slug, title').order('sort')),
      q(sb.from('drafts').select('updated_at, updated_by').eq('key', key)),
    ]);
    if (!b.page) throw new Error('That page doesn\'t exist. Choose one from the list of pages.');
    bundle = b;
    pages = list;
    page = { title: b.page.title, blocks: b.page.blocks || [] };
    lastSavedAt = draftRows[0]?.updated_at || null;
  } catch (e) {
    fill(panel, errorBox(e.message, () => ctx.navigate('pages')));
    return { destroy: () => main.classList.remove('is-wide') };
  }
  fill(pagePicker, pages.map((p) => h('option', { value: p.slug, selected: p.slug === slug || null }, p.title)));
  main.querySelector('h1').textContent = `Edit page: ${page.title}`;

  preview = createPreview({
    slug, title: page.title,
    onSelect: (id, field) => { openSection(id, { field, fromPreview: true }); },
    onOutside: () => toast('The menu, news ticker and footer are changed under Site settings.', 'info'),
  });
  previewSlot.append(preview.el);
  if (!matchMedia('(min-width: 64rem)').matches) setDevice('phone');   // a shrunken desktop page is unreadable on a phone
  const redraw = debounce(() => preview.render({ ...bundle, page: { ...bundle.page, ...page } }), 120);
  redraw.flush();

  status.textContent = lastSavedAt ? `Draft last saved ${formatStamp(lastSavedAt)}.` : 'Changes save automatically as a draft.';
  showList();
  updateUndo();

  // ---- Changes ------------------------------------------------------------------------------
  /** Make a change: remember the old state for Undo, then redraw and save. */
  function change(fn, { record = true } = {}) {
    if (record) history.record(page);
    page = fn(page);
    afterChange();
  }
  function afterChange() {
    redraw();
    pending = true;
    status.className = 'save-status';
    status.textContent = 'Saving…';
    autosave();
    updateUndo();
  }
  function updateUndo() {
    undoBtn.disabled = !history.canUndo;
    redoBtn.disabled = !history.canRedo;
  }

  function undoRedo(which) {
    const next = history[which](page);
    if (!next) return;
    page = next;
    afterChange();
    // Re-open what was being edited, with its restored content.
    if (editing && page.blocks.some((b) => b.id === editing.block.id)) openSection(editing.block.id, { keepFocus: true });
    else showList();
    toast(which === 'undo' ? 'Undone.' : 'Redone.', 'info');
  }

  const onKey = (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k !== 'z' && k !== 'y') return;
    // Inside a text box the browser's own undo (for that box) is more useful.
    if (e.target.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    undoRedo(k === 'y' || e.shiftKey ? 'redo' : 'undo');
  };
  document.addEventListener('keydown', onKey);

  // ---- Saving ---------------------------------------------------------------------------------
  async function save() {
    if (destroyed && !pending) return;
    try {
      // Someone else saved this page since we last did? Ask before overwriting.
      const [row] = await q(sb.from('drafts').select('updated_at, updated_by').eq('key', key));
      if (row && row.updated_at !== lastSavedAt && row.updated_by && row.updated_by !== ctx.user.email) {
        const keepMine = await confirmDialog({
          title: 'Someone else is editing this page',
          message: `${row.updated_by} changed this page at ${formatStamp(row.updated_at)}. Keep your version (theirs is replaced), or reload to see theirs (your latest changes are lost)?`,
          confirmLabel: 'Keep my version', cancelLabel: 'Reload theirs', danger: false,
        });
        if (!keepMine) { pending = false; history.clear(); location.reload(); return; }
      }
      const saved = await q(sb.from('drafts').upsert({ key, data: page, updated_by: ctx.user.email }).select('updated_at').single());
      lastSavedAt = saved.updated_at;
      pending = false;
      status.className = 'save-status is-saved';
      fill(status, icon('check'), 'Saved as a draft. Press ', h('strong', {}, 'Publish'), ' at the top to put it on the website.');
      ctx.refreshSummary();
    } catch (e) {
      status.className = 'save-status is-error';
      status.textContent = `Not saved: ${e.message}`;
    }
  }
  const autosave = debounce(save, 800);

  // ---- Section list ---------------------------------------------------------------------------
  function showList(focusId) {
    editing = null;
    selectedId = null;
    preview.select(null);
    sortable?.destroy(); sortable = null;
    const list = h('ol', { class: 'section-list', role: 'list' });
    page.blocks.forEach((b, i) => list.append(sectionRow(b, i)));
    fill(panel,
      h('div', { class: 'panel-head' },
        h('h2', {}, 'Sections on this page'),
        button('Page details', { kind: 'ghost', small: true, icon: 'pencil', onClick: editPageDetails })),
      page.blocks.length ? list : h('p', { class: 'muted' }, 'This page has no sections yet.'),
      h('div', { class: 'btn-row' }, button('Add a section', { icon: 'plus', onClick: () => addSection(page.blocks.length - 1) })),
      h('details', { class: 'panel-more' }, h('summary', {}, 'More options'),
        h('p', { class: 'small muted' }, 'Throw away every change made to this page since it was last published.'),
        button('Discard changes to this page', { kind: 'danger', small: true, icon: 'trash', onClick: discardPage })));
    if (focusId) panel.querySelector(`[data-id="${CSS.escape(focusId)}"] .section-edit`)?.focus();
    enableDrag(list);
  }

  function sectionRow(b, i) {
    const def = LIBRARY[b.type] || { label: b.type, icon: 'info' };
    const summary = blockSummary(b);
    const n = page.blocks.length;
    return h('li', { class: ['section-row', b.hidden && 'is-hidden'], dataset: { id: b.id } },
      h('span', { class: 'drag-handle', title: 'Drag to move', 'aria-hidden': 'true' }, icon('grip')),
      h('button', { type: 'button', class: 'section-edit', onclick: () => openSection(b.id) },
        icon(def.icon),
        h('span', {}, h('strong', {}, def.label), summary ? h('span', { class: 'section-sum' }, summary) : null,
          b.hidden ? h('span', { class: 'chip' }, 'Hidden') : null),
        h('span', { class: 'sr-only' }, `, section ${i + 1} of ${n}. Edit`)),
      h('div', { class: 'section-tools' },
        iconButton('arrow-up', `Move ${def.label} up`, () => move(i, -1), { disabled: i === 0 || null, dataset: { focus: 'up' } }),
        iconButton('arrow-down', `Move ${def.label} down`, () => move(i, 1), { disabled: i === n - 1 || null, dataset: { focus: 'down' } }),
        iconButton(b.hidden ? 'eye-off' : 'eye', b.hidden ? `Show ${def.label} to visitors` : `Hide ${def.label} from visitors`,
          () => toggleHidden(b.id), { 'aria-pressed': String(!!b.hidden), dataset: { focus: 'hide' } })));
  }

  function move(i, dir) {
    const id = page.blocks[i].id;
    change((p) => ({ ...p, blocks: moveBlock(p.blocks, i, i + dir) }));
    showList();
    const row = panel.querySelector(`[data-id="${CSS.escape(id)}"]`);
    const btn = row?.querySelector(`[data-focus="${dir < 0 ? 'up' : 'down'}"]`);
    (btn && !btn.disabled ? btn : row?.querySelector('.section-edit'))?.focus();
  }

  function toggleHidden(id, { stay = true } = {}) {
    const b = page.blocks.find((x) => x.id === id);
    change((p) => ({ ...p, blocks: updateBlock(p.blocks, id, { hidden: !b.hidden }) }));
    toast(b.hidden ? 'Section shown to visitors again (after you Publish).' : 'Section hidden from visitors (after you Publish). It stays here so you can show it again.', 'info');
    if (editing) openSection(id, { keepFocus: true }); else if (stay) {
      showList();
      panel.querySelector(`[data-id="${CSS.escape(id)}"] [data-focus="hide"]`)?.focus();
    }
  }

  async function enableDrag(list) {
    if (!page.blocks.length) return;
    try {
      const { default: Sortable } = await import(CONFIG.cdn.sortable);
      if (editing || !list.isConnected) return;
      sortable = Sortable.create(list, {
        handle: '.drag-handle', animation: 150,
        onEnd: (e) => {
          if (e.oldIndex === e.newIndex) return;
          change((p) => ({ ...p, blocks: moveBlock(p.blocks, e.oldIndex, e.newIndex) }));
          showList();
        },
      });
    } catch { /* drag library didn't load: the arrow buttons still work */ }
  }

  // ---- One section's form ---------------------------------------------------------------------
  function openSection(id, { field = '', fromPreview = false, keepFocus = false } = {}) {
    const block = page.blocks.find((b) => b.id === id);
    if (!block) return;
    const def = LIBRARY[block.type];
    sortable?.destroy(); sortable = null;
    selectedId = id;
    preview.select(id, { scroll: !fromPreview });
    if (fromPreview) setView('panel');
    if (!def) {
      fill(panel, backButton(), h('p', {}, `This "${block.type}" section can't be edited here.`));
      return;
    }
    const activeName = keepFocus ? document.activeElement?.id : null;
    let burst = null;
    const form = buildForm(def.fields, toForm(block.type, block.data), {
      onChange: () => {
        const values = form.read({ focus: false });
        if (!values) { status.className = 'save-status is-error'; status.textContent = 'Not saved yet - please fix the highlighted box.'; return; }
        const current = page.blocks.find((b) => b.id === id);
        const data = fromForm(block.type, values, current.data);
        if (sameContent(data, current.data)) return;
        // Typing is grouped: one Undo step per burst of changes.
        if (!burst) history.record(page);
        clearTimeout(burst);
        burst = setTimeout(() => { burst = null; }, 1500);
        change((p) => ({ ...p, blocks: updateBlock(p.blocks, id, { data }) }), { record: false });
      },
    });
    editing = { block, form };
    const i = page.blocks.indexOf(block);
    fill(panel,
      backButton(),
      h('div', { class: 'panel-head' },
        h('h2', {}, icon(def.icon), def.label),
        block.hidden ? h('span', { class: 'chip' }, 'Hidden') : null),
      h('p', { class: 'small muted' }, def.description),
      def.manage ? h('p', { class: 'notice' }, icon('info'), h('span', {}, 'This section shows a list kept elsewhere. ',
        h('a', { href: `#/${def.manage.route}` }, def.manage.label), '.')) : null,
      h('form', { novalidate: true, class: 'section-form', onsubmit: (e) => { e.preventDefault(); autosave.flush(); } }, form.el),
      h('div', { class: 'section-actions' },
        button(block.hidden ? 'Show to visitors' : 'Hide from visitors', { kind: 'outline', small: true, icon: block.hidden ? 'eye' : 'eye-off', onClick: () => toggleHidden(id) }),
        button('Duplicate', { kind: 'outline', small: true, icon: 'copy', onClick: () => duplicate(i) }),
        button('Add a section below', { kind: 'outline', small: true, icon: 'plus', onClick: () => addSection(page.blocks.findIndex((b) => b.id === id)) }),
        button('Delete section', { kind: 'danger', small: true, icon: 'trash', onClick: () => deleteSection(id) })));
    if (keepFocus) (document.getElementById(activeName) || panel.querySelector('.back-btn')).focus();
    else if (field) focusField(form, field);
    else panel.querySelector('.back-btn').focus();
    panel.scrollTop = 0;
  }

  function focusField(form, path) {
    const { top, index, sub } = splitFieldPath(path);
    const names = { 'button': 'buttonLabel', url: 'image', alt: 'image' };
    const control = form.control(top) || form.control(names[top]) || form.control(top === 'button' && sub === 'url' ? 'buttonUrl' : '');
    if (!control) return;
    const el = control.el;
    let target = null;
    if (index !== null) {
      const row = el.querySelectorAll('.repeater-row')[index];
      target = row?.querySelector(sub ? `[id$="-${sub}"], [name="${sub}"]` : 'input, textarea, select') || row?.querySelector('input, textarea, select, button');
    }
    (target || el.querySelector('input:not([type=file]), textarea, select, button'))?.focus();
    (target || el).scrollIntoView({ block: 'center' });
  }

  function backButton() {
    return button('All sections', { kind: 'ghost', small: true, icon: 'chevron-left', class: 'back-btn', onClick: () => { const id = selectedId; showList(id); } });
  }

  function duplicate(i) {
    let copyId;
    change((p) => { const r = duplicateBlock(p.blocks, i); copyId = r.block.id; return { ...p, blocks: r.blocks }; });
    toast('Section copied. You\'re now editing the copy.');
    openSection(copyId);
  }

  async function deleteSection(id) {
    const i = page.blocks.findIndex((b) => b.id === id);
    const def = LIBRARY[page.blocks[i].type];
    const ok = await confirmDialog({
      title: `Delete this ${def?.label.toLowerCase() || 'section'}?`,
      message: 'It will be removed from the page. You can bring it back with Undo, or hide it instead if you might want it later.',
      confirmLabel: 'Delete section',
    });
    if (!ok) return;
    change((p) => ({ ...p, blocks: removeBlock(p.blocks, i) }));
    toast('Section deleted. Press Undo to bring it back.');
    showList();
    const next = page.blocks[Math.min(i, page.blocks.length - 1)];
    (next ? panel.querySelector(`[data-id="${CSS.escape(next.id)}"] .section-edit`) : panel.querySelector('.btn-row .btn'))?.focus();
  }

  // ---- Add a section --------------------------------------------------------------------------
  function addSection(afterIndex) {
    const has = new Set(page.blocks.map((b) => b.type));
    const choose = (type) => {
      const def = LIBRARY[type];
      const block = { id: newId(page.blocks.map((b) => b.id)), type, hidden: false, data: def.defaults() };
      change((p) => ({ ...p, blocks: insertBlock(p.blocks, block, afterIndex) }));
      d.close(type);
      toast(`${def.label} added. Fill it in on the left.`);
      openSection(block.id);
      setTimeout(() => panel.querySelector('.section-form input:not([type=file]), .section-form textarea')?.focus(), 50);
    };
    const d = openDialog({
      title: 'Add a section', size: 'lg',
      subtitle: afterIndex < page.blocks.length - 1 ? 'It goes below the section you were on. You can move it afterwards.' : 'It goes at the bottom of the page. You can move it afterwards.',
      body: h('div', { class: 'modal-body' }, h('ul', { class: 'library', role: 'list' }, ADD_ORDER.map((type, n) => {
        const def = LIBRARY[type];
        return h('li', {}, h('button', { type: 'button', class: 'library-item', onclick: () => choose(type), 'data-autofocus': n === 0 || null },
          icon(def.icon), h('span', {}, h('strong', {}, def.label), h('span', {}, def.description),
            has.has(type) && def.manage ? h('em', {}, 'Already on this page') : null)));
      }))),
      footer: [button('Cancel', { kind: 'outline', onClick: () => d.close(null) })],
    });
  }

  // ---- Page details / discard -----------------------------------------------------------------
  async function editPageDetails() {
    const v = await formDialog({
      title: 'Page details',
      fields: [{ name: 'title', label: 'Page name', required: true, maxlength: 80,
        hint: 'Shown in the browser tab and Google results. The menu wording is changed under Site settings → Menu.' }],
      values: { title: page.title }, saveLabel: 'Save',
      onSave: (vals) => vals,
    });
    if (!v || v.title === page.title) return;
    change((p) => ({ ...p, title: v.title }));
    main.querySelector('h1').textContent = `Edit page: ${page.title}`;
    toast('Page name saved as a draft.');
  }

  async function discardPage() {
    const ok = await confirmDialog({
      title: 'Discard changes to this page?',
      message: 'This page goes back to what visitors see now. Changes on other pages and in Site settings are kept. This can\'t be undone.',
      confirmLabel: 'Discard changes',
    });
    if (!ok) return;
    try {
      autosave.cancel();
      pending = false;
      await q(sb.from('drafts').delete().eq('key', key));
      const live = await q(sb.from('pages').select('title, blocks').eq('slug', slug).single());
      history.clear();
      page = { title: live.title, blocks: live.blocks };
      lastSavedAt = null;
      redraw();
      updateUndo();
      showList();
      status.className = 'save-status';
      status.textContent = 'Changes discarded. This page now matches the live website.';
      ctx.refreshSummary();
      panel.querySelector('.section-edit, .btn')?.focus();
    } catch (e) { toast(e.message, 'error'); }
  }

  // ---- View switching (phones) and preview size -------------------------------------------------
  function setView(v) {
    editorEl.dataset.view = v;
    viewBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(['panel', 'preview'][i] === v)));
  }
  function setDevice(d) {
    deviceBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(['desktop', 'phone'][i] === d)));
    preview.setDevice(d);
  }

  return {
    // Leaving saves straight away instead of asking.
    isDirty: () => { if (pending) autosave.flush(); return false; },
    destroy() {
      destroyed = true;
      if (pending) autosave.flush();
      redraw.cancel();
      document.removeEventListener('keydown', onKey);
      sortable?.destroy();
      preview.destroy();
      main.classList.remove('is-wide');
    },
  };
}
