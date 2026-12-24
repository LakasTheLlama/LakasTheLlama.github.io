/* =============================================================================
   Simple list screens: Sponsors, Committee, Merch products.
   -----------------------------------------------------------------------------
   One shared screen, configured per list: drag (or Move up/down) to reorder,
   "On website" switch, Edit in a dialog, Delete with confirmation.
   Changes go live as soon as they're saved.
   ============================================================================= */
import { CONFIG } from '../../../../config.js';
import { h, fill } from '../../lib/dom.js';
import { icon } from '../../lib/icons.js';
import { money, parseMoney } from '../../lib/format.js';
import { sb, q, rpc } from '../api.js';
import {
  pageHeader, button, iconButton, toast, confirmDialog, formDialog, emptyState, loading, errorBox, switchToggle, previewUrl,
} from '../ui.js';

const SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL'];

const CONFIGS = {
  sponsors: {
    table: 'sponsors', title: 'Sponsors', singular: 'sponsor',
    intro: 'Sponsor logos appear on the home page. Drag to change the order. Changes go live as soon as you save.',
    empty: ['heart', 'No sponsors yet', 'Add your first sponsor and their logo will appear on the home page.'],
    darkThumb: true,
    fields: [
      { name: 'name', label: 'Sponsor name', required: true, maxlength: 80 },
      { name: 'website_url', label: 'Their website', type: 'url', placeholder: 'https://', hint: 'Clicking the logo opens this site.' },
      { name: 'logo', label: 'Logo', type: 'image', folder: 'sponsors',
        hint: 'A PNG with a transparent background looks best. Logos are shown on the dark blue band, so white or light logos work well.',
        altLabel: 'Logo description', altHint: 'Usually the sponsor\'s name and "logo", e.g. "Volleyball NSW logo".' },
      { name: 'is_visible', label: 'Show on the website', type: 'switch' },
    ],
    toForm: (r) => ({ ...r, logo: { url: r.logo_url, alt: r.logo_alt } }),
    toRow: (v) => ({ name: v.name, website_url: v.website_url, logo_url: v.logo.url, logo_alt: v.logo.alt, is_visible: v.is_visible }),
    blank: { is_visible: true },
    thumb: (r) => r.logo_url,
    sub: (r) => r.website_url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') || 'No website link',
  },

  committee: {
    table: 'committee_members', title: 'Committee', singular: 'committee member',
    intro: 'Committee members are shown on the Contact page. Drag to change the order.',
    empty: ['users', 'No committee members yet', 'Add the president, secretary and others so members know who to contact.'],
    fields: [
      { name: 'name', label: 'Name', required: true, maxlength: 80, half: true },
      { name: 'role', label: 'Role', maxlength: 80, half: true, placeholder: 'e.g. Secretary' },
      { name: 'phone', label: 'Phone', type: 'tel', maxlength: 30, half: true, hint: 'Leave blank to keep it private.' },
      { name: 'email', label: 'Email', type: 'email', maxlength: 120, half: true, hint: 'Leave blank to keep it private.' },
      { name: 'photo', label: 'Photo', type: 'image', folder: 'committee', hint: 'Optional. Without a photo their initials are shown.',
        altHint: 'e.g. "Elizabeth Meyer, club president".' },
      { name: 'is_visible', label: 'Show on the website', type: 'switch' },
    ],
    toForm: (r) => ({ ...r, photo: { url: r.photo_url, alt: r.photo_alt } }),
    toRow: (v) => ({ name: v.name, role: v.role, phone: v.phone, email: v.email, photo_url: v.photo.url, photo_alt: v.photo.alt, is_visible: v.is_visible }),
    blank: { is_visible: true },
    thumb: (r) => r.photo_url,
    sub: (r) => [r.role, r.email, r.phone].filter(Boolean).join(' · ') || 'No contact details',
  },

  products: {
    table: 'products', title: 'Merch products', singular: 'product',
    intro: 'Items in the merch store. Turn "In stock" off to stop new requests without removing the item. Drag to change the order.',
    empty: ['shirt', 'No products yet', 'Add a product with a photo and prices, and it will appear on the Merch page.'],
    fields: [
      { name: 'name', label: 'Product name', required: true, maxlength: 80, half: true },
      { name: 'category', label: 'Category', maxlength: 40, half: true, placeholder: 'e.g. Clothing' },
      { name: 'public_price_cents', label: 'Price', type: 'money', required: true, half: true },
      { name: 'member_price_cents', label: 'Member price', type: 'money', required: true, half: true,
        validate: (v, all) => (v !== null && parseMoney(all.public_price_cents) !== null && parseMoney(all.public_price_cents) < v
          ? 'The member price is usually lower than the normal price - please check.' : '') },
      { name: 'sizes', label: 'Sizes', type: 'tags', placeholder: 'XS, S, M, L, XL',
        hint: 'Separate sizes with commas. Leave empty if there\'s only one size.',
        presets: [{ label: 'Clothing sizes (XXS-XXL)', value: SIZES }, { label: 'One size', value: [] }] },
      { name: 'description', label: 'Description', type: 'textarea', rows: 3, maxlength: 600 },
      { name: 'image', label: 'Photo', type: 'image', folder: 'products', altHint: 'e.g. "Navy club hoodie with the CCVC logo on the chest".' },
      { name: 'in_stock', label: 'In stock (people can request it)', type: 'switch', half: true },
      { name: 'is_visible', label: 'Show on the website', type: 'switch', half: true },
    ],
    toForm: (r) => ({ ...r, image: { url: r.image_url, alt: r.image_alt } }),
    toRow: (v) => ({
      name: v.name, category: v.category, description: v.description, sizes: v.sizes,
      public_price_cents: v.public_price_cents, member_price_cents: v.member_price_cents,
      image_url: v.image.url, image_alt: v.image.alt, in_stock: v.in_stock, is_visible: v.is_visible,
    }),
    blank: { in_stock: true, is_visible: true, sizes: [] },
    thumb: (r) => r.image_url,
    sub: (r) => `${money(r.public_price_cents)} · Members ${money(r.member_price_cents)}${r.sizes.length ? ` · ${r.sizes.join(', ')}` : ''}`,
    extraToggle: { column: 'in_stock', label: 'In stock', on: 'Back in stock', off: 'Marked out of stock' },
    deleteNote: 'Past orders keep the item\'s name. If you might sell it again, turn off "Show on the website" instead.',
  },
};

function makeScreen(cfg) {
  return {
    title: cfg.title,
    async render(main) {
      let items = [];
      let sortable = null;
      const listEl = h('ul', { class: 'item-list', role: 'list', 'aria-label': cfg.title });
      const body = h('div', {}, loading());
      const addBtn = button(`Add ${cfg.singular}`, { icon: 'plus', onClick: () => edit(null) });
      main.append(pageHeader(cfg.title, cfg.intro, addBtn), body);

      async function load() {
        fill(body, loading());
        try {
          items = await q(sb.from(cfg.table).select('*').order('sort').order('name'));
          draw();
        } catch (e) { fill(body, errorBox(e.message, load)); }
      }

      function draw(focusId, focusWhat) {
        if (!items.length) {
          fill(body, emptyState(cfg.empty[0], cfg.empty[1], cfg.empty[2], button(`Add ${cfg.singular}`, { icon: 'plus', onClick: () => edit(null) })));
          return;
        }
        fill(listEl, items.map((item, i) => row(item, i)));
        fill(body, listEl);
        enableDrag();
        if (focusId) listEl.querySelector(`[data-id="${focusId}"] [data-focus="${focusWhat}"]`)?.focus();
      }

      function row(item, i) {
        const url = cfg.thumb(item);
        const chips = [
          !item.is_visible && h('span', { class: 'chip' }, icon('eye-off'), 'Hidden'),
          cfg.extraToggle && !item[cfg.extraToggle.column] && h('span', { class: 'chip is-bad' }, 'Out of stock'),
        ].filter(Boolean);
        return h('li', { class: ['item-row', !item.is_visible && 'is-hidden-item'], dataset: { id: item.id } },
          h('button', { type: 'button', class: 'drag-handle', 'aria-label': `Drag to reorder ${item.name} (or use Move up / Move down)`, tabindex: '-1' }, icon('grip')),
          h('div', { class: ['item-thumb', cfg.darkThumb && 'is-dark'] }, url ? h('img', { src: previewUrl(url), alt: '', loading: 'lazy' }) : icon('image')),
          h('div', { class: 'item-main' }, h('h2', { class: 'item-title' }, item.name), h('p', {}, cfg.sub(item)), chips.length ? h('div', { class: 'chips' }, chips) : null),
          h('div', { class: 'item-controls' },
            tagged(switchToggle('On website', item.is_visible, (on) => toggle(item, 'is_visible', on, on ? 'Now shown on the website' : 'Hidden from the website')), 'is_visible'),
            cfg.extraToggle ? tagged(switchToggle(cfg.extraToggle.label, item[cfg.extraToggle.column],
              (on) => toggle(item, cfg.extraToggle.column, on, on ? cfg.extraToggle.on : cfg.extraToggle.off)), cfg.extraToggle.column) : null,
            iconButton('arrow-up', `Move ${item.name} up`, () => move(i, -1), { disabled: i === 0 || null, dataset: { focus: 'up' } }),
            iconButton('arrow-down', `Move ${item.name} down`, () => move(i, 1), { disabled: i === items.length - 1 || null, dataset: { focus: 'down' } }),
            button('Edit', { kind: 'outline', small: true, icon: 'pencil', onClick: () => edit(item), 'aria-label': `Edit ${item.name}`, dataset: { focus: 'edit' } }),
            iconButton('trash', `Delete ${item.name}`, () => remove(item), { class: 'danger' })));
      }

      const tagged = (sw, key) => { sw.querySelector('input').dataset.focus = key; return sw; };

      async function toggle(item, column, on, message) {
        await q(sb.from(cfg.table).update({ [column]: on }).eq('id', item.id));
        item[column] = on;
        toast(`${item.name}: ${message}.`);
        // Redraw just this row (chips change) and keep focus on the switch.
        const old = listEl.querySelector(`[data-id="${item.id}"]`);
        const fresh = row(item, items.indexOf(item));
        old.replaceWith(fresh);
        fresh.querySelector(`[data-focus="${column}"]`)?.focus();
      }

      async function saveOrder(message = 'New order saved.') {
        await rpc('set_sort_order', { p_table: cfg.table, p_ids: items.map((x) => x.id) });
        toast(message);
      }

      async function move(i, dir) {
        const j = i + dir;
        [items[i], items[j]] = [items[j], items[i]];
        draw(items[j].id, dir < 0 ? 'up' : 'down');
        const focusAfter = listEl.querySelector(`[data-id="${items[j].id}"] [data-focus="${dir < 0 ? 'up' : 'down'}"]`);
        if (focusAfter?.disabled) listEl.querySelector(`[data-id="${items[j].id}"] [data-focus="edit"]`)?.focus();
        try { await saveOrder(`${items[j].name} moved ${dir < 0 ? 'up' : 'down'}.`); } catch (e) { toast(e.message, 'error'); load(); }
      }

      async function enableDrag() {
        if (sortable || !items.length) { sortable?.option('disabled', false); return; }
        try {
          const { default: Sortable } = await import(CONFIG.cdn.sortable);
          sortable = Sortable.create(listEl, {
            handle: '.drag-handle', animation: 150,
            onEnd: async (e) => {
              if (e.oldIndex === e.newIndex) return;
              const [moved] = items.splice(e.oldIndex, 1);
              items.splice(e.newIndex, 0, moved);
              draw();
              try { await saveOrder(); } catch (err) { toast(err.message, 'error'); load(); }
            },
          });
        } catch { /* Drag library didn't load: Move up/down still work. */ }
      }

      async function edit(item) {
        const isNew = !item;
        const saved = await formDialog({
          title: isNew ? `Add ${cfg.singular}` : `Edit ${item.name}`,
          fields: cfg.fields,
          values: isNew ? cfg.blank : cfg.toForm(item),
          saveLabel: isNew ? `Add ${cfg.singular}` : 'Save changes',
          size: 'lg',
          onSave: async (v) => {
            const data = cfg.toRow(v);
            if (isNew) {
              data.sort = items.length ? Math.max(...items.map((x) => x.sort)) + 10 : 10;
              return (await q(sb.from(cfg.table).insert(data).select().single()));
            }
            return q(sb.from(cfg.table).update(data).eq('id', item.id).select().single());
          },
        });
        if (!saved) return;
        if (isNew) items.push(saved); else items[items.findIndex((x) => x.id === saved.id)] = saved;
        toast(isNew ? `${saved.name} added${saved.is_visible ? ' and shown on the website' : ''}.` : `${saved.name} saved.`);
        draw(saved.id, 'edit');
      }

      async function remove(item) {
        const yes = await confirmDialog({
          title: `Delete ${item.name}?`,
          message: h('div', {}, h('p', {}, `This removes ${item.name} from the website and can't be undone.`),
            cfg.deleteNote ? h('p', { class: 'muted' }, cfg.deleteNote) : null),
          confirmLabel: `Delete ${cfg.singular}`,
        });
        if (!yes) return;
        try {
          await q(sb.from(cfg.table).delete().eq('id', item.id));
          items = items.filter((x) => x.id !== item.id);
          toast(`${item.name} deleted.`);
          draw();
          (listEl.querySelector('[data-focus="edit"]') || addBtn).focus();
        } catch (e) { toast(e.message, 'error'); }
      }

      await load();
      return { destroy: () => sortable?.destroy() };
    },
  };
}

export const sponsors = makeScreen(CONFIGS.sponsors);
export const committee = makeScreen(CONFIGS.committee);
export const products = makeScreen(CONFIGS.products);
