/* =============================================================================
   Merch store: product grid + order request dialog.
   Nothing is paid online - the form only saves a request; the committee gets in
   touch to arrange payment when the bulk order is placed.
   ============================================================================= */
import { h, img, nextId, fill } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { money } from '../lib/format.js';
import { sendOrder } from '../data.js';
import {
  inputField, honeypot, statusArea, showStatus, validate, required, email, optionalPhone, privacyNote,
} from '../lib/forms.js';
import { sectionHead, section, emptyState } from './_shared.js';

const productIcon = (p) => icon(/hood|shirt|jersey|tee|top|singlet|jacket/i.test(p.name) ? 'shirt' : 'package', { class: 'placeholder' });
const productImage = (p, attrs = {}) => img({ url: p.image_url, alt: p.image_alt || p.name }, null, attrs) || productIcon(p);

function orderDialog(product, clubName) {
  const titleId = nextId('order-title');
  const dialog = h('dialog', { class: 'modal', 'aria-labelledby': titleId });
  const close = () => dialog.close();
  const status = statusArea();

  const sizes = product.sizes || [];
  const sizeGroup = sizes.length
    ? h('fieldset', { class: 'choice-group', id: nextId('size') },
        h('legend', {}, 'Size'),
        sizes.map((s) => h('label', { class: 'choice' }, h('input', { type: 'radio', name: 'size', value: s }), h('span', {}, s))))
    : null;

  const memberGroup = h('fieldset', { class: 'choice-group' },
    h('legend', {}, 'Are you a CCVC member?'),
    h('label', { class: 'choice' }, h('input', { type: 'radio', name: 'is_member', value: 'yes', checked: true }), h('span', {}, `Yes – ${money(product.member_price_cents)}`)),
    h('label', { class: 'choice' }, h('input', { type: 'radio', name: 'is_member', value: 'no' }), h('span', {}, `No – ${money(product.public_price_cents)}`)));

  const total = h('p', { class: 'order-total', 'aria-live': 'polite' });
  const submit = h('button', { class: 'btn btn-accent btn-block', type: 'submit' }, icon('send'), 'Send request');

  const form = h('form', { novalidate: true },
    status,
    h('div', { class: 'field-row' },
      inputField({ label: 'Full name', name: 'name', required: true, autocomplete: 'name', maxlength: 100 }),
      inputField({ label: 'Phone', name: 'phone', type: 'tel', autocomplete: 'tel', maxlength: 30, required: true })),
    inputField({ label: 'Email', name: 'email', type: 'email', required: true, autocomplete: 'email', maxlength: 200 }),
    memberGroup,
    sizeGroup,
    inputField({ label: 'Quantity', name: 'quantity', type: 'number', required: true, value: '1', min: 1, max: 20, inputmode: 'numeric', class: 'qty' }),
    inputField({ label: 'Notes', name: 'notes', type: 'textarea', rows: 3, maxlength: 500,
      hint: 'For example, a name and number for a jersey, or a colour preference.' }),
    honeypot(),
    total,
    submit,
    privacyNote(clubName));

  const updateTotal = () => {
    const member = form.elements.is_member.value === 'yes';
    const qty = Math.max(1, Math.min(20, Number(form.elements.quantity.value) || 1));
    const each = member ? product.member_price_cents : product.public_price_cents;
    total.textContent = `Estimated total: ${money(each * qty)}${qty > 1 ? ` (${qty} × ${money(each)})` : ''}`;
  };
  form.addEventListener('input', updateTotal);
  updateTotal();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = validate(form, {
      name: required('your name'),
      email,
      phone: (v) => (!v ? 'Please enter a phone number so we can reach you.' : optionalPhone(v)),
      quantity: (v) => (Number(v) >= 1 && Number(v) <= 20 ? '' : 'Please choose a quantity from 1 to 20.'),
    });
    if (!values) return;
    if (sizes.length && !form.elements.size.value) {
      showStatus(status, 'error', 'Please choose a size.');
      sizeGroup.querySelector('input').focus();
      return;
    }
    if (values.website) { done(); return; }   // honeypot tripped: quietly "succeed"

    submit.disabled = true;
    showStatus(status, 'info', 'Sending your request…');
    try {
      await sendOrder({
        product_id: product.id, is_member: values.is_member === 'yes', size: values.size || '',
        quantity: Number(values.quantity), name: values.name, email: values.email, phone: values.phone, notes: values.notes,
      });
      done();
    } catch (err) {
      showStatus(status, 'error', err.message);
      submit.disabled = false;
    }
  });

  function done() {
    const body = dialog.querySelector('.modal-body');
    fill(body, h('div', { class: 'order-done', role: 'status' },
      icon('check'),
      h('h3', {}, 'Request received – we\'ll be in touch'),
      h('p', {}, `Thanks! We've saved your request for ${product.name}. Orders are placed in bulk, and we'll contact you to arrange payment and pick-up when the order goes in.`),
      h('button', { class: 'btn btn-dark', type: 'button', onclick: close }, 'Done')));
    body.querySelector('button').focus();
  }

  dialog.append(
    h('div', { class: 'modal-head' },
      h('div', {}, h('h2', { id: titleId }, 'Request merch'), h('p', {}, 'No payment now – we\'ll contact you.')),
      h('button', { class: 'icon-btn modal-close', type: 'button', 'aria-label': 'Close', onclick: close }, icon('x'))),
    h('div', { class: 'modal-body' },
      h('div', { class: 'order-summary' },
        productImage(product, { width: 72, height: 72 }),
        h('div', {}, h('strong', {}, product.name),
          h('div', { class: 'prices' },
            h('span', { class: 'member' }, 'Members ', h('strong', {}, money(product.member_price_cents))),
            h('span', {}, 'Public ', h('strong', {}, money(product.public_price_cents)))))),
      form));

  // Click on the dimmed backdrop closes; remove from the page once closed.
  dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); });
  dialog.addEventListener('close', () => dialog.remove());
  return dialog;
}

export function render(data, ctx) {
  const products = ctx.data.products || [];
  const clubName = ctx.settings.clubName;

  const cards = products.map((p) => {
    const out = !p.in_stock;
    let opener;
    const open = () => {
      const dlg = orderDialog(p, clubName);
      document.body.append(dlg);
      dlg.showModal();
      dlg.addEventListener('close', () => opener?.focus(), { once: true });
    };
    opener = h('button', { class: ['btn', out ? 'btn-outline' : 'btn-dark', 'btn-block'], type: 'button',
      disabled: out || null, onclick: open, 'aria-label': out ? `${p.name} is out of stock` : `Request ${p.name}` },
      out ? 'Out of stock' : 'Request this item');

    return h('article', { class: ['card', 'product', out && 'is-out'] },
      h('div', { class: 'product-media' },
        productImage(p, { width: 400, height: 400 }),
        out ? h('span', { class: 'badge badge-danger' }, 'Out of stock') : null),
      h('div', { class: 'card-body' },
        p.category ? h('span', { class: 'product-cat' }, p.category) : null,
        h('h3', {}, p.name),
        p.description ? h('p', { style: { color: 'var(--c-muted)', margin: 0, fontSize: 'var(--fs-sm)' } }, p.description) : null,
        h('div', { class: 'prices' },
          h('span', { class: 'member' }, 'Members ', h('strong', {}, money(p.member_price_cents))),
          h('span', {}, 'Public ', h('strong', {}, money(p.public_price_cents)))),
        p.sizes?.length ? h('ul', { class: 'sizes', 'aria-label': 'Sizes available' }, p.sizes.map((s) => h('li', {}, s))) : null,
        opener));
  });

  return section('light', 'merch',
    sectionHead(data),
    cards.length ? h('div', { class: 'grid' }, cards)
      : emptyState(ctx.editable ? 'No products yet. Add them under "Merch products" in the admin menu.' : 'New club merch coming soon.', 'shirt'));
}
