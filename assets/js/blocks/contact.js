/* =============================================================================
   Contact form + ways to reach the club.
   The form is validated in the browser, has a hidden honeypot field for bots,
   and is sent through data.sendMessage() (Edge Function -> email, with a
   database fallback). Every message is also kept in admin -> Messages.
   ============================================================================= */
import { h, field, paragraphs, link, nextId } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { sendMessage } from '../data.js';
import {
  inputField, honeypot, statusArea, showStatus, validate, required, email, optionalPhone, privacyNote,
} from '../lib/forms.js';
import { section } from './_shared.js';

function contactForm(data, settings) {
  const status = statusArea();
  const titleId = nextId('contact-title');
  const submit = h('button', { class: 'btn btn-block', type: 'submit' }, icon('send'), 'Send message');
  const form = h('form', { novalidate: true, 'aria-labelledby': titleId },
    status,
    h('div', { class: 'field-row' },
      inputField({ label: 'First name', name: 'first_name', required: true, autocomplete: 'given-name', maxlength: 60 }),
      inputField({ label: 'Last name', name: 'last_name', required: true, autocomplete: 'family-name', maxlength: 60 })),
    h('div', { class: 'field-row' },
      inputField({ label: 'Email', name: 'email', type: 'email', required: true, autocomplete: 'email', maxlength: 200 }),
      inputField({ label: 'Phone', name: 'phone', type: 'tel', autocomplete: 'tel', maxlength: 30 })),
    inputField({ label: 'Subject', name: 'subject', required: true, maxlength: 150, placeholder: 'e.g. Registration enquiry' }),
    inputField({ label: 'Message', name: 'message', type: 'textarea', required: true, rows: 6, maxlength: 5000 }),
    honeypot(),
    submit,
    privacyNote(settings.clubName));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = validate(form, {
      first_name: required('your first name'),
      last_name: required('your last name'),
      email,
      phone: optionalPhone,
      subject: required('a subject'),
      message: (v) => (!v ? 'Please enter your message.' : v.length < 10 ? 'Please tell us a little more (at least 10 characters).' : ''),
    });
    if (!values) { showStatus(status, 'error', 'Please fix the highlighted fields.'); return; }

    submit.disabled = true;
    showStatus(status, 'info', 'Sending…');
    try {
      const res = await sendMessage(values);
      form.reset();
      showStatus(status, 'success', res.demo
        ? 'Preview mode: your message looks good, but the website isn\'t connected yet so it wasn\'t sent.'
        : res.emailed === false
          ? 'Thanks! Your message has been received and the committee will get back to you soon.'
          : 'Thanks! Your message has been sent. We aim to reply within 2 business days.');
      status.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } catch (err) {
      showStatus(status, 'error', `${err.message} You can also email us at ${settings.contact?.email || 'secretary.ccvc@gmail.com'}.`);
    } finally {
      submit.disabled = false;
    }
  });

  return h('div', { class: 'card contact-form' }, h('div', { class: 'card-body' },
    h('h2', { id: titleId, 'data-field': 'title' }, data.title || 'Send a message'),
    form));
}

function methods(settings) {
  const c = settings.contact || {};
  const s = settings.socials || {};
  const items = [];
  if (c.email) items.push(h('a', { class: 'card contact-method', href: `mailto:${c.email}` },
    h('span', { class: 'tile-icon' }, icon('mail')), h('div', {}, h('strong', {}, 'Email'), h('span', {}, c.email))));
  if (c.phone) items.push(h('a', { class: 'card contact-method', href: `tel:${c.phone.replace(/[^\d+]/g, '')}` },
    h('span', { class: 'tile-icon' }, icon('phone')), h('div', {}, h('strong', {}, 'Phone'), h('span', {}, c.phone))));
  if (s.instagram?.url) items.push(link(s.instagram.url, { class: 'card contact-method', 'data-brand': 'instagram' },
    h('span', { class: 'tile-icon' }, icon('instagram')), h('div', {}, h('strong', {}, 'Instagram'), h('span', {}, s.instagram.handle || s.instagram.blurb || 'Message us'))));
  const fb = s.facebookIndoor?.url ? s.facebookIndoor : s.facebookBeach;
  if (fb?.url) items.push(link(fb.url, { class: 'card contact-method', 'data-brand': 'facebook' },
    h('span', { class: 'tile-icon' }, icon('facebook')), h('div', {}, h('strong', {}, 'Facebook'), h('span', {}, settings.clubName || 'Message us'))));
  if (c.location) items.push(link(c.locationUrl || '', { class: 'card contact-method' },
    h('span', { class: 'tile-icon' }, icon('map-pin')), h('div', {}, h('strong', {}, 'Where we play'), h('span', {}, c.location))));
  return items;
}

export function render(data, ctx) {
  return section('light', 'contact',
    h('div', { class: 'contact-grid' },
      contactForm(data, ctx.settings),
      h('aside', { class: 'contact-aside', 'aria-label': 'Other ways to contact us' },
        h('div', { class: 'contact-methods' }, methods(ctx.settings)),
        data.asideTitle || data.asideText
          ? h('div', { class: 'card', style: { marginTop: 'var(--space-4)' } }, h('div', { class: 'card-body' },
              field('h3', 'asideTitle', data.asideTitle),
              paragraphs('asideText', data.asideText)))
          : null)));
}
