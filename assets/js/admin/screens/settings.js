/* =============================================================================
   Site settings: club details, contact, ticker, menu, social links, footer, admins.
   -----------------------------------------------------------------------------
   Everything except "Admins" is saved automatically as a DRAFT (the same draft
   the visual page editor uses) and goes live when someone presses Publish.
   Each section only touches its own part of the settings, so two people
   editing different sections don't overwrite each other.
   ============================================================================= */
import { h, fill } from '../../lib/dom.js';
import { icon } from '../../lib/icons.js';
import { sb, q } from '../api.js';
import {
  pageHeader, button, iconButton, toast, confirmDialog, formDialog, loading, errorBox, buildForm, debounce, formatStamp,
} from '../ui.js';

const SOCIALS = [
  ['instagram', 'Instagram'], ['facebookIndoor', 'Facebook - indoor group'], ['facebookBeach', 'Facebook - beach group'],
  ['youtube', 'YouTube'], ['whatsapp', 'WhatsApp community'],
];

const SECTIONS = {
  club: {
    label: 'Club details', keys: ['clubName', 'shortName', 'logo', 'registerUrl', 'seo'],
    intro: 'The club\'s name and logo, and where the Register buttons go.',
    fields: [
      { name: 'clubName', label: 'Club name', required: true, maxlength: 80, half: true },
      { name: 'shortName', label: 'Short name', maxlength: 20, half: true, hint: 'e.g. CCVC' },
      { name: 'logo', label: 'Logo', type: 'image', required: true, folder: 'brand',
        hint: 'Shown in the menu bar and footer on dark blue, so a light logo with a transparent background works best.',
        altHint: 'Usually the club name and "logo".' },
      { name: 'registerUrl', label: 'Registration link', type: 'url', hint: 'Where the "Register" buttons go, e.g. the Volleyball NSW registration page.' },
      { name: 'seoDescription', label: 'Description for Google', type: 'textarea', rows: 3, maxlength: 300,
        hint: 'One or two sentences shown under the club\'s name in Google results and when a link is shared.' },
    ],
    toForm: (s) => ({ ...s, seoDescription: s.seo?.description }),
    fromForm: (v, s) => ({ clubName: v.clubName, shortName: v.shortName, logo: v.logo, registerUrl: v.registerUrl,
      seo: { ...(s.seo || {}), description: v.seoDescription } }),
  },

  contact: {
    label: 'Contact details', keys: ['contact'],
    intro: 'Shown on the Contact page and in the footer.',
    fields: [
      { name: 'email', label: 'Club email (shown on the website)', type: 'email', half: true },
      { name: 'phone', label: 'Club phone (shown on the website)', type: 'tel', maxlength: 30, half: true },
      { name: 'location', label: 'Where we play', maxlength: 120, hint: 'e.g. Niagara Park Stadium, Central Coast NSW' },
      { name: 'locationUrl', label: 'Map link', type: 'url', hint: 'Find the place on Google Maps, press Share, copy the link and paste it here.' },
      { name: 'formRecipient', label: 'Send Contact form messages to', type: 'email', required: true,
        hint: 'Every message from the Contact form is emailed here (and also kept under Messages). Changes take effect after you Publish.' },
    ],
    toForm: (s) => s.contact || {},
    fromForm: (v) => ({ contact: v }),
  },

  ticker: {
    label: 'News ticker', keys: ['ticker'],
    intro: 'The scrolling news bar under the menu. Keep each line short.',
    fields: [
      { name: 'enabled', label: 'Show the scrolling news bar', type: 'switch' },
      { name: 'items', label: 'Lines of news', type: 'list', itemLabel: 'Line', maxlength: 140, addLabel: 'Add a line', max: 10,
        showIf: (v) => v.enabled },
    ],
    toForm: (s) => s.ticker || { enabled: false, items: [] },
    fromForm: (v, s) => ({ ticker: { enabled: v.enabled, items: v.items ?? s.ticker?.items ?? [] } }),
  },

  menu: {
    label: 'Menu', keys: ['nav'],
    intro: 'The links in the menu bar, in order. Turn on "Button" for the one to stand out (usually Register).',
    fields: [
      { name: 'nav', label: 'Menu links', type: 'repeater', addLabel: 'Add a link', max: 9, fields: [
        { name: 'label', label: 'Text', required: true, maxlength: 24 },
        { name: 'url', label: 'Goes to', type: 'url', allowRelative: true, required: true,
          hint: 'A page (index.html, play.html, draws.html, merch.html, contact.html, faq.html, register.html) or a full web address' },
        { name: 'highlight', label: 'Button', type: 'switch' },
      ] },
    ],
    toForm: (s) => ({ nav: s.nav || [] }),
    fromForm: (v) => ({ nav: v.nav }),
  },

  socials: {
    label: 'Social links', keys: ['socials', 'embed'],
    intro: 'Used for the social tiles and footer icons. Leave a link blank to hide that network.',
    fields: [
      ...SOCIALS.flatMap(([key, label]) => [
        { type: 'heading', label },
        { name: `${key}_url`, label: 'Link', type: 'url', half: true },
        { name: `${key}_blurb`, label: 'Short description', maxlength: 60, half: true },
        ...(key === 'instagram' ? [{ name: 'instagram_handle', label: 'Handle', maxlength: 40, placeholder: '@ccvc_volleyball', half: true }] : []),
      ]),
      { type: 'heading', label: 'Feed on the website', hint: 'Optionally show one YouTube video or Instagram post in the Socials section.' },
      { name: 'embed_enabled', label: 'Show a video or post', type: 'switch' },
      { name: 'embed_type', label: 'Type', type: 'radio', options: [{ value: 'youtube', label: 'YouTube video' }, { value: 'instagram', label: 'Instagram post' }],
        showIf: (v) => v.embed_enabled },
      { name: 'embed_url', label: 'Link to the video or post', type: 'url', showIf: (v) => v.embed_enabled,
        validate: (v, all) => (all.embed_enabled && !v ? 'Please paste the link.' : '') },
    ],
    toForm: (s) => {
      const out = { embed_enabled: s.embed?.enabled, embed_type: s.embed?.type || 'youtube', embed_url: s.embed?.url };
      for (const [key] of SOCIALS) { out[`${key}_url`] = s.socials?.[key]?.url; out[`${key}_blurb`] = s.socials?.[key]?.blurb; }
      out.instagram_handle = s.socials?.instagram?.handle;
      return out;
    },
    fromForm: (v, s) => {
      const socials = { ...(s.socials || {}) };
      for (const [key] of SOCIALS) socials[key] = { ...(socials[key] || {}), url: v[`${key}_url`], blurb: v[`${key}_blurb`] };
      socials.instagram.handle = v.instagram_handle;
      return { socials, embed: { enabled: v.embed_enabled, type: v.embed_type || s.embed?.type || 'youtube', url: v.embed_url ?? s.embed?.url ?? '' } };
    },
  },

  footer: {
    label: 'Footer & policies', keys: ['footer'],
    intro: 'The text and links at the bottom of every page.',
    fields: [
      { name: 'blurb', label: 'About the club', type: 'textarea', rows: 3, maxlength: 300 },
      { name: 'affiliation_label', label: 'Affiliated with', maxlength: 60, half: true },
      { name: 'affiliation_url', label: 'Their website', type: 'url', half: true },
      { name: 'policies', label: 'Policies and documents', type: 'repeater', addLabel: 'Add a document', max: 12,
        hint: 'Upload a PDF or paste a link (e.g. a Google Drive file shared with "Anyone with the link"). Documents without a link are hidden.',
        fields: [
          { name: 'label', label: 'Name', required: true, maxlength: 40 },
          { name: 'url', label: 'File or link', type: 'pdf', folder: 'documents' },
        ] },
    ],
    toForm: (s) => ({ ...(s.footer || {}), affiliation_label: s.footer?.affiliation?.label, affiliation_url: s.footer?.affiliation?.url }),
    fromForm: (v, s) => ({ footer: { ...(s.footer || {}), blurb: v.blurb, affiliation: { label: v.affiliation_label, url: v.affiliation_url }, policies: v.policies } }),
  },

  admins: { label: 'Admins', intro: 'People who can sign in to this admin area. They sign in with a link emailed to them.' },
};

export default {
  title: 'Site settings',
  async render(main, ctx) {
    const key = ctx.params[0] in SECTIONS ? ctx.params[0] : 'club';
    const section = SECTIONS[key];
    const tabs = h('nav', { class: 'settings-tabs', 'aria-label': 'Settings sections' },
      h('ul', { role: 'list' }, Object.entries(SECTIONS).map(([k, s]) => h('li', {},
        h('a', { href: `#/settings/${k}`, 'aria-current': k === key ? 'page' : null }, s.label)))));
    const body = h('div', { class: 'panel' }, loading());
    main.append(pageHeader('Site settings', null), tabs,
      h('div', { class: 'settings-head' }, h('h2', {}, section.label), h('p', { class: 'muted' }, section.intro)), body);
    if (key === 'admins') return renderAdmins(body, ctx);

    const status = h('p', { class: 'save-status', role: 'status', 'aria-live': 'polite' });
    let form;
    let pending = false;
    let saving = Promise.resolve();

    async function current() {
      const [draft] = await q(sb.from('drafts').select('data').eq('key', 'settings'));
      if (draft) return draft.data;
      return (await q(sb.from('settings').select('data').eq('id', 1).single())).data;
    }

    async function save() {
      const v = form.read({ focus: false });
      if (!v) { status.className = 'save-status is-error'; status.textContent = 'Not saved yet - please fix the highlighted box.'; pending = false; return; }
      status.className = 'save-status'; status.textContent = 'Saving…';
      saving = (async () => {
        try {
          const latest = await current();            // re-read so other sections' changes are kept
          const data = { ...latest, ...section.fromForm(v, latest) };
          await q(sb.from('drafts').upsert({ key: 'settings', data, updated_by: ctx.user.email }));
          form.markClean();
          pending = false;
          status.className = 'save-status is-saved';
          fill(status, icon('check'), 'Saved as a draft. Press ', h('strong', {}, 'Publish'), ' at the top to put it on the website.');
          ctx.refreshSummary();
        } catch (e) {
          status.className = 'save-status is-error';
          status.textContent = `Not saved: ${e.message}`;
        }
      })();
      return saving;
    }
    const autosave = debounce(save, 900);

    try {
      const settings = await current();
      form = buildForm(section.fields, section.toForm(settings), {
        onChange: () => { pending = true; status.className = 'save-status'; status.textContent = 'Unsaved changes…'; autosave(); },
      });
      fill(body, h('form', { novalidate: true, onsubmit: (e) => { e.preventDefault(); autosave.flush(); } },
        form.el,
        h('div', { class: 'settings-foot' }, status,
          button('Save now', { type: 'submit', kind: 'outline', icon: 'check' }))));
      status.textContent = 'Changes save automatically as you type.';
    } catch (e) {
      fill(body, errorBox(e.message, () => ctx.navigate(`settings/${key}`)));
    }
    return {
      // Leaving the screen saves straight away instead of asking.
      isDirty: () => { if (pending) autosave.flush(); return false; },
      destroy: () => { if (pending) autosave.flush(); },
    };
  },
};

// ---- Admins (live straight away; not part of the draft) ------------------------------------

async function renderAdmins(body, ctx) {
  async function load() {
    fill(body, loading());
    try {
      const admins = await q(sb.from('admins').select('*').order('added_at'));
      const me = ctx.user.email.toLowerCase();
      fill(body,
        h('ul', { class: 'admin-list', role: 'list' }, admins.map((a) => h('li', {},
          h('div', {}, h('strong', {}, a.name || a.email), a.name ? h('span', { class: 'muted' }, ` ${a.email}`) : null,
            a.email === me ? h('span', { class: 'chip is-info' }, 'You') : null,
            h('div', { class: 'small muted' }, `Added ${formatStamp(a.added_at)}`)),
          iconButton('trash', `Remove ${a.email}`, () => remove(a, a.email === me, admins.length), { class: 'danger', disabled: admins.length <= 1 || null })))),
        admins.length <= 1 ? h('p', { class: 'small muted' }, 'There must always be at least one admin, so the last one can\'t be removed.') : null,
        button('Add an admin', { icon: 'plus', onClick: add }));
    } catch (e) { fill(body, errorBox(e.message, load)); }
  }

  async function add() {
    const saved = await formDialog({
      title: 'Add an admin',
      subtitle: 'They\'ll be able to change everything in this admin area.',
      fields: [
        { name: 'email', label: 'Their email address', type: 'email', required: true, hint: 'They sign in by entering this email on the admin page.' },
        { name: 'name', label: 'Their name', maxlength: 80 },
      ],
      saveLabel: 'Add admin',
      onSave: (v) => q(sb.from('admins').insert({ email: v.email.toLowerCase(), name: v.name || null }).select().single()),
    });
    if (saved) { toast(`${saved.email} can now sign in. Let them know the admin address.`); load(); }
  }

  async function remove(a, isMe, count) {
    if (count <= 1) return;
    const yes = await confirmDialog({
      title: `Remove ${a.name || a.email}?`,
      message: isMe ? 'This is you - you\'ll lose access to the admin area straight away.' : `${a.email} won't be able to change the website any more.`,
      confirmLabel: 'Remove admin',
    });
    if (!yes) return;
    try {
      await q(sb.from('admins').delete().eq('email', a.email));
      toast(`${a.email} removed.`);
      if (isMe) { await sb.auth.signOut(); return; }
      load();
    } catch (e) { toast(e.message, 'error'); }
  }

  await load();
}
