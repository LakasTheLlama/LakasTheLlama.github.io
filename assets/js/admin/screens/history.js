/* =============================================================================
   Version history: every Publish is saved (the 30 most recent). Any of them
   can be put back on the website. Also: see and throw away unpublished drafts.
   ============================================================================= */
import { h, fill } from '../../lib/dom.js';
import { icon } from '../../lib/icons.js';
import { sb, q, rpc } from '../api.js';
import { pageHeader, button, toast, confirmDialog, loading, errorBox, emptyState, busy, formatStamp } from '../ui.js';

export default {
  title: 'Version history',
  async render(main, ctx) {
    const drafts = h('section', { class: 'panel' });
    const versions = h('section', { class: 'panel' });
    main.append(pageHeader('Version history',
      'Each time someone presses Publish, a copy of the whole website (words, sections, colours and settings) is kept here. Lists like the schedule, draws and orders aren\'t included - they change straight away.'),
    drafts, versions);

    async function load() {
      fill(drafts, loading());
      fill(versions, loading());
      try {
        const [rows, draftRows, pages, summary] = await Promise.all([
          q(sb.from('publish_history').select('id, note, published_at, published_by').order('id', { ascending: false })),
          q(sb.from('drafts').select('key, updated_at, updated_by').order('updated_at', { ascending: false })),
          q(sb.from('pages').select('slug, title')),
          rpc('admin_summary'),
        ]);
        const titleOf = Object.fromEntries(pages.map((p) => [p.slug, p.title]));
        drawDrafts(summary.unpublished ? draftRows : [], titleOf);
        drawVersions(rows);
      } catch (e) {
        fill(versions, errorBox(e.message, load));
        fill(drafts);
      }
    }

    function drawDrafts(rows, titleOf) {
      if (!rows.length) {
        fill(drafts, h('h2', {}, 'Unpublished changes'),
          h('p', { class: 'muted' }, icon('check'), ' None - the website shows the latest changes.'));
        return;
      }
      const discardBtn = button('Discard all unpublished changes', { kind: 'danger', small: true, icon: 'trash', onClick: discard });
      fill(drafts, h('h2', {}, 'Unpublished changes'),
        h('p', { class: 'small muted' }, 'These are saved as drafts. Press Publish at the top to put them on the website, or discard them.'),
        h('ul', { class: 'draft-list', role: 'list' }, rows.map((d) => h('li', {},
          h('strong', {}, d.key === 'settings' ? 'Site settings and colours' : `${titleOf[d.key.slice(5)] || d.key.slice(5)} page`),
          h('span', { class: 'small muted' }, ` - last changed ${formatStamp(d.updated_at)}${d.updated_by ? ` by ${d.updated_by}` : ''}`)))),
        h('div', { class: 'btn-row' }, discardBtn));

      async function discard() {
        const ok = await confirmDialog({
          title: 'Discard all unpublished changes?',
          message: 'Every page and setting goes back to what visitors see now. This can\'t be undone.',
          confirmLabel: 'Discard changes',
        });
        if (!ok) return;
        try {
          await busy(discardBtn, () => rpc('discard_drafts'));
          toast('Unpublished changes discarded.');
          ctx.refreshSummary();
          await load();
          main.querySelector('h1').focus();
        } catch (e) { toast(e.message, 'error'); }
      }
    }

    function drawVersions(rows) {
      if (!rows.length) {
        fill(versions, h('h2', {}, 'Published versions'), emptyState('history', 'Nothing published yet', 'Versions appear here each time someone presses Publish.'));
        return;
      }
      fill(versions, h('h2', {}, 'Published versions'),
        h('table', { class: 'data-table' },
          h('caption', { class: 'sr-only' }, 'Published versions, newest first'),
          h('thead', {}, h('tr', {}, ['When', 'Who', 'What changed', ''].map((t) => h('th', { scope: 'col' }, t ? t : h('span', { class: 'sr-only' }, 'Actions'))))),
          h('tbody', {}, rows.map((r, i) => h('tr', { class: i === 0 ? 'is-current' : null },
            h('td', { 'data-label': 'When' }, formatStamp(r.published_at), i === 0 ? h('span', { class: 'chip is-good' }, 'Live now') : null),
            h('td', { 'data-label': 'Who' }, r.published_by || '-'),
            h('td', { 'data-label': 'What changed' }, r.note || h('span', { class: 'muted' }, 'No note')),
            h('td', { class: 'cell-actions' }, i === 0 ? null
              : button('Restore this version', { kind: 'outline', small: true, icon: 'undo', onClick: (e) => restore(r, e.currentTarget),
                'aria-label': `Restore the version from ${formatStamp(r.published_at)}` })))))));
    }

    async function restore(r, btn) {
      const ok = await confirmDialog({
        title: 'Put this version back on the website?',
        message: `The website goes back to how it was on ${formatStamp(r.published_at)}. Any unpublished changes are replaced. The current version stays in this list, so you can switch back.`,
        confirmLabel: 'Restore this version', danger: false,
      });
      if (!ok) return;
      try {
        await busy(btn, () => rpc('restore_version', { p_history_id: r.id }));
        toast('Restored. The website now shows that version.');
        ctx.refreshSummary();
        await load();
        main.querySelector('h1').focus();
      } catch (e) { toast(e.message, 'error'); }
    }

    const onPublished = () => load();
    window.addEventListener('ccvc:published', onPublished);
    await load();
    return { destroy: () => window.removeEventListener('ccvc:published', onPublished) };
  },
};
