/* Messages from the Contact form: read, reply by email, mark unread, delete. */
import { h, fill } from '../../lib/dom.js';
import { icon } from '../../lib/icons.js';
import { timeAgo } from '../../lib/format.js';
import { sb, q } from '../api.js';
import { pageHeader, button, toast, confirmDialog, emptyState, loading, errorBox, formatStamp } from '../ui.js';

export default {
  title: 'Messages',
  async render(main, ctx) {
    let messages = [];
    let selected = null;
    let showUnreadOnly = false;

    const listEl = h('ul', { class: 'inbox-list', role: 'list' });
    const detail = h('section', { class: 'inbox-detail', 'aria-label': 'Message', tabindex: '-1' });
    const filterBtns = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Show' },
      ['All', 'Unread'].map((label) => h('button', { type: 'button', 'aria-pressed': String(label === 'All'),
        onclick: (e) => {
          showUnreadOnly = label === 'Unread';
          filterBtns.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
          drawList();
        } }, label)));
    const layout = h('div', { class: 'inbox' }, h('div', { class: 'inbox-side' }, filterBtns, listEl), detail);
    const body = h('div', {}, loading());
    main.append(pageHeader('Messages', 'Messages sent from the Contact page. They\'re also emailed to the club address when email is set up.'), body);

    async function load() {
      fill(body, loading());
      try {
        messages = await q(sb.from('contact_messages').select('*').order('created_at', { ascending: false }).limit(500));
        if (!messages.length) {
          fill(body, emptyState('inbox', 'No messages yet', 'When someone uses the Contact form, their message appears here.'));
          return;
        }
        fill(body, layout);
        drawList();
        drawDetail();
      } catch (e) { fill(body, errorBox(e.message, load)); }
    }

    function drawList() {
      const list = messages.filter((m) => !showUnreadOnly || !m.is_read);
      fill(listEl, list.length ? list.map((m) => h('li', {},
        h('button', {
          type: 'button', class: ['inbox-item', !m.is_read && 'is-unread', selected?.id === m.id && 'is-selected'],
          'aria-current': selected?.id === m.id ? 'true' : null, onclick: () => open(m), dataset: { id: m.id },
        },
        h('span', { class: 'inbox-from' }, !m.is_read ? h('span', { class: 'dot', 'aria-hidden': 'true' }) : null,
          `${m.first_name} ${m.last_name}`.trim(), !m.is_read ? h('span', { class: 'sr-only' }, ' (unread)') : null),
        h('span', { class: 'inbox-when' }, timeAgo(Date.parse(m.created_at))),
        h('span', { class: 'inbox-subject' }, m.subject || '(no subject)'),
        h('span', { class: 'inbox-preview' }, m.message.slice(0, 90))))) : h('li', { class: 'muted inbox-none' }, 'No unread messages. 🎉'));
    }

    function drawDetail() {
      layout.classList.toggle('has-selection', Boolean(selected));
      if (!selected) {
        fill(detail, h('div', { class: 'inbox-placeholder' }, icon('mail'), h('p', {}, 'Choose a message to read it.')));
        return;
      }
      const m = selected;
      const subject = m.subject || 'Your message to CCVC';
      fill(detail,
        h('button', { type: 'button', class: 'btn btn-ghost btn-small inbox-back', onclick: () => { selected = null; drawDetail(); drawList(); listEl.querySelector('button')?.focus(); } },
          icon('chevron-left'), 'All messages'),
        h('h2', {}, m.subject || '(no subject)'),
        h('dl', { class: 'meta' },
          h('dt', {}, 'From'), h('dd', {}, `${m.first_name} ${m.last_name}`.trim(), ' · ', h('a', { href: `mailto:${m.email}` }, m.email)),
          m.phone ? [h('dt', {}, 'Phone'), h('dd', {}, h('a', { href: `tel:${m.phone.replace(/\s/g, '')}` }, m.phone))] : null,
          h('dt', {}, 'Received'), h('dd', {}, formatStamp(m.created_at)),
          h('dt', {}, 'Emailed'), h('dd', {}, m.email_sent ? 'Yes - also sent to the club\'s email' : 'No - only saved here')),
        h('div', { class: 'message-body' }, m.message),
        h('div', { class: 'btn-row' },
          h('a', { class: 'btn', href: `mailto:${m.email}?subject=${encodeURIComponent(`Re: ${subject}`)}` }, icon('mail'), 'Reply by email'),
          button('Mark as unread', { kind: 'outline', icon: 'eye-off', onClick: () => setRead(m, false) }),
          button('Delete', { kind: 'ghost', icon: 'trash', onClick: () => remove(m) })));
    }

    async function open(m) {
      selected = m;
      drawDetail();
      drawList();
      detail.focus();
      if (!m.is_read) await setRead(m, true);
    }

    async function setRead(m, read) {
      try {
        await q(sb.from('contact_messages').update({ is_read: read }).eq('id', m.id));
        m.is_read = read;
        if (!read) { selected = null; drawDetail(); toast('Marked as unread.'); }
        drawList();
        if (!read) listEl.querySelector(`[data-id="${m.id}"]`)?.focus();
        ctx.refreshSummary();
      } catch (e) { toast(e.message, 'error'); }
    }

    async function remove(m) {
      if (!(await confirmDialog({ title: 'Delete this message?', message: `The message from ${m.first_name} will be removed for good.`, confirmLabel: 'Delete message' }))) return;
      try {
        await q(sb.from('contact_messages').delete().eq('id', m.id));
        messages = messages.filter((x) => x !== m);
        selected = null;
        toast('Message deleted.');
        ctx.refreshSummary();
        if (!messages.length) return load();
        drawDetail();
        drawList();
        listEl.querySelector('button')?.focus();
      } catch (e) { toast(e.message, 'error'); }
    }

    await load();
  },
};
