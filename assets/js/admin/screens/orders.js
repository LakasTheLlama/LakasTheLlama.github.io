/* Merch orders: filter, update status, keep notes, export to a spreadsheet. */
import { h, fill } from '../../lib/dom.js';
import { money } from '../../lib/format.js';
import { toCSV } from '../../lib/csv.js';
import { todayISO } from '../../lib/dates.js';
import { sb, q } from '../api.js';
import {
  pageHeader, button, toast, confirmDialog, formDialog, emptyState, loading, errorBox, downloadText, formatStamp,
} from '../ui.js';

export const STATUSES = [
  { value: 'new', label: 'New', chip: 'is-new' },
  { value: 'contacted', label: 'Contacted', chip: 'is-info' },
  { value: 'paid', label: 'Paid', chip: 'is-good' },
  { value: 'fulfilled', label: 'Fulfilled (handed over)', chip: 'is-good' },
  { value: 'cancelled', label: 'Cancelled', chip: 'is-bad' },
];
const statusLabel = (v) => STATUSES.find((s) => s.value === v)?.label || v;

export default {
  title: 'Merch orders',
  async render(main, ctx) {
    let orders = [];
    let products = [];
    const filters = { status: 'open', product: '', search: '' };

    const statusSel = h('select', { id: 'f-status', onchange: () => { filters.status = statusSel.value; draw(); } },
      h('option', { value: 'open' }, 'Still to do (new, contacted, paid)'),
      h('option', { value: '' }, 'All orders'),
      STATUSES.map((s) => h('option', { value: s.value }, s.label)));
    const productSel = h('select', { id: 'f-product', onchange: () => { filters.product = productSel.value; draw(); } });
    const search = h('input', { id: 'f-search', type: 'search', placeholder: 'Name, email or phone', autocomplete: 'off',
      oninput: () => { filters.search = search.value.trim().toLowerCase(); draw(); } });
    const exportBtn = button('Export CSV', { kind: 'outline', icon: 'download', onClick: exportCsv });
    const addBtn = button('Add an order', { kind: 'outline', icon: 'plus', onClick: () => addOrder() });
    const summary = h('p', { class: 'muted', role: 'status', 'aria-live': 'polite' });
    const body = h('div', {}, loading());

    main.append(
      pageHeader('Merch orders', 'Requests from the Merch page. Nobody has paid online - contact each person to arrange payment and pick-up, then update the status.', addBtn, exportBtn),
      h('div', { class: 'toolbar' },
        h('div', { class: 'field' }, h('label', { for: 'f-status' }, 'Show'), statusSel),
        h('div', { class: 'field' }, h('label', { for: 'f-product' }, 'Item'), productSel),
        h('div', { class: 'field grow' }, h('label', { for: 'f-search' }, 'Search'), search)),
      summary, body);

    async function load() {
      fill(body, loading());
      try {
        [orders, products] = await Promise.all([
          q(sb.from('orders').select('*').order('created_at', { ascending: false }).limit(1000)),
          q(sb.from('products').select('id, name, sizes, in_stock, member_price_cents, public_price_cents').order('sort')),
        ]);
        const names = [...new Set([...products.map((p) => p.name), ...orders.map((o) => o.product_name)])].filter(Boolean);
        fill(productSel, h('option', { value: '' }, 'All items'), names.map((n) => h('option', { value: n }, n)));
        productSel.value = filters.product;
        draw();
      } catch (e) { fill(body, errorBox(e.message, load)); }
    }

    const filtered = () => orders.filter((o) =>
      (filters.status === 'open' ? ['new', 'contacted', 'paid'].includes(o.status) : !filters.status || o.status === filters.status)
      && (!filters.product || o.product_name === filters.product)
      && (!filters.search || [o.name, o.email, o.phone].join(' ').toLowerCase().includes(filters.search)));

    function draw() {
      const list = filtered();
      const items = list.reduce((n, o) => n + o.quantity, 0);
      const total = list.reduce((n, o) => n + o.quantity * o.unit_price_cents, 0);
      summary.textContent = `${list.length} ${list.length === 1 ? 'order' : 'orders'} · ${items} ${items === 1 ? 'item' : 'items'} · ${money(total)} in total`;
      exportBtn.disabled = !list.length;
      if (!orders.length) {
        fill(body, emptyState('bag', 'No merch requests yet', 'When someone requests an item on the Merch page, it appears here and the menu shows a red number.'));
        return;
      }
      if (!list.length) {
        fill(body, emptyState('search', 'No orders match', 'Try "All orders" or clear the search box.'));
        return;
      }
      fill(body, h('div', { class: 'table-wrap' }, h('table', { class: 'data-table' },
        h('caption', { class: 'sr-only' }, 'Merch orders, newest first'),
        h('thead', {}, h('tr', {}, ['Received', 'Customer', 'Item', 'Total', 'Status', ''].map((t, i) =>
          h('th', { scope: 'col', class: i === 3 ? 'num' : null }, t || h('span', { class: 'sr-only' }, 'Notes'))))),
        h('tbody', {}, list.map(rowFor)))));
    }

    function rowFor(o) {
      const sel = h('select', { 'aria-label': `Status of ${o.name}'s order` },
        STATUSES.map((s) => h('option', { value: s.value, selected: s.value === o.status || null }, s.label)));
      sel.addEventListener('change', async () => {
        const before = o.status;
        sel.disabled = true;
        try {
          await q(sb.from('orders').update({ status: sel.value }).eq('id', o.id));
          o.status = sel.value;
          toast(`${o.name}'s order marked as ${statusLabel(o.status).toLowerCase()}.`);
          ctx.refreshSummary();
        } catch (e) { sel.value = before; toast(e.message, 'error'); } finally { sel.disabled = false; }
      });
      const notesCount = [o.notes, o.admin_notes].filter(Boolean).length;
      return h('tr', {},
        h('td', { 'data-label': 'Received' }, formatStamp(o.created_at)),
        h('td', { 'data-label': 'Customer' },
          h('strong', {}, o.name), h('br'),
          h('a', { href: `mailto:${o.email}?subject=${encodeURIComponent(`Your CCVC merch request: ${o.product_name}`)}` }, o.email),
          o.phone ? [h('br'), h('a', { href: `tel:${o.phone.replace(/\s/g, '')}` }, o.phone)] : null),
        h('td', { 'data-label': 'Item' },
          h('strong', {}, o.product_name || '(item removed)'), h('br'),
          [o.size && `Size ${o.size}`, `Qty ${o.quantity}`].filter(Boolean).join(' · '), ' ',
          h('span', { class: ['chip', o.is_member && 'is-info'] }, o.is_member ? 'Member' : 'Non-member')),
        h('td', { 'data-label': 'Total', class: 'num' }, money(o.unit_price_cents * o.quantity),
          o.quantity > 1 ? h('div', { class: 'small muted' }, `${money(o.unit_price_cents)} each`) : null),
        h('td', { 'data-label': 'Status' }, sel),
        h('td', { 'data-label': 'Notes' }, button(notesCount ? `Notes (${notesCount})` : 'Notes', {
          kind: 'ghost', small: true, icon: 'pencil', onClick: () => notes(o), 'aria-label': `Notes for ${o.name}'s order`,
        })));
    }

    async function notes(o) {
      const saved = await formDialog({
        title: `${o.name}'s order`,
        subtitle: `${o.product_name}${o.size ? `, size ${o.size}` : ''} × ${o.quantity} - received ${formatStamp(o.created_at)}`,
        fields: [
          { name: 'customer', label: 'Their note', type: 'heading', hint: o.notes || 'They didn\'t leave a note.' },
          { name: 'admin_notes', label: 'Committee notes', type: 'textarea', rows: 4, maxlength: 1000,
            hint: 'Only admins see this, e.g. "Paid cash at training 12 May".' },
        ],
        values: { admin_notes: o.admin_notes },
        saveLabel: 'Save notes',
        extraActions: [{ label: 'Delete order', icon: 'trash', onClick: async (d) => {
          if (!(await confirmDialog({ title: 'Delete this order?', message: `${o.name}'s request will be removed for good. Do this if it was a test, a duplicate, or they asked for their details to be deleted.`, confirmLabel: 'Delete order' }))) return;
          try {
            await q(sb.from('orders').delete().eq('id', o.id));
            orders = orders.filter((x) => x.id !== o.id);
            await d.close(null);
            toast('Order deleted.');
            ctx.refreshSummary();
            draw();
          } catch (e) { toast(e.message, 'error'); }
        } }],
        onSave: (v) => q(sb.from('orders').update({ admin_notes: v.admin_notes }).eq('id', o.id).select().single()),
      });
      if (saved) { Object.assign(o, saved); toast('Notes saved.'); draw(); }
    }

    async function addOrder() {
      if (!products.length) { toast('Add a product first (Merch products).', 'info'); return; }
      const saved = await formDialog({
        title: 'Add an order',
        subtitle: 'For requests made in person, by phone or by message.',
        fields: [
          { name: 'product_id', label: 'Item', type: 'select', required: true, options: products.map((p) => ({ value: p.id, label: p.name })) },
          { name: 'size', label: 'Size', maxlength: 20, half: true, placeholder: 'e.g. M' },
          { name: 'quantity', label: 'Quantity', type: 'number', min: 1, max: 20, required: true, half: true },
          { name: 'is_member', label: 'Club member (member price)', type: 'switch' },
          { name: 'name', label: 'Their name', required: true, maxlength: 100 },
          { name: 'email', label: 'Their email', type: 'email', required: true, half: true },
          { name: 'phone', label: 'Their phone', type: 'tel', maxlength: 30, half: true },
          { name: 'status', label: 'Status', type: 'select', options: STATUSES, half: true },
          { name: 'admin_notes', label: 'Committee notes', type: 'textarea', rows: 2, maxlength: 1000 },
        ],
        values: { quantity: 1, is_member: true, status: 'new', product_id: products[0].id },
        saveLabel: 'Add order',
        onSave: (v) => {
          const p = products.find((x) => x.id === v.product_id);
          return q(sb.from('orders').insert({
            ...v, product_name: p.name, unit_price_cents: v.is_member ? p.member_price_cents : p.public_price_cents,
          }).select().single());
        },
      });
      if (saved) { orders.unshift(saved); toast(`Order for ${saved.name} added.`); ctx.refreshSummary(); draw(); }
    }

    function exportCsv() {
      const csv = toCSV(filtered(), [
        { label: 'Received', get: (o) => formatStamp(o.created_at) },
        { label: 'Name', key: 'name' }, { label: 'Email', key: 'email' }, { label: 'Phone', key: 'phone' },
        { label: 'Item', key: 'product_name' }, { label: 'Size', key: 'size' }, { label: 'Quantity', key: 'quantity' },
        { label: 'Member', get: (o) => (o.is_member ? 'Yes' : 'No') },
        { label: 'Price each (AUD)', get: (o) => (o.unit_price_cents / 100).toFixed(2) },
        { label: 'Total (AUD)', get: (o) => ((o.unit_price_cents * o.quantity) / 100).toFixed(2) },
        { label: 'Status', get: (o) => statusLabel(o.status) },
        { label: 'Their note', key: 'notes' }, { label: 'Committee notes', key: 'admin_notes' },
      ]);
      downloadText(`ccvc-merch-orders-${todayISO()}.csv`, `\uFEFF${csv}`);
      toast('Spreadsheet downloaded. It opens in Excel, Numbers or Google Sheets.');
    }

    await load();
  },
};
