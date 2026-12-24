/* =============================================================================
   Section library for the page editor.
   -----------------------------------------------------------------------------
   For every section type (see assets/js/blocks/index.js):
     label, icon, description   shown in "Add a section"
     fields                     the edit form (field specs for ui.js buildForm)
     defaults()                 starting content for a new section
     toForm(data) / fromForm(values, data)   only where the form's shape differs
     manage                     for sections that show a list kept elsewhere
   Keys the form doesn't know about are kept (fromForm merges over the old data).
   ============================================================================= */

const BUTTON_STYLES = [
  { value: '', label: 'Blue' }, { value: 'accent', label: 'Gold' },
  { value: 'dark', label: 'Navy' }, { value: 'outline', label: 'Outline' },
];
const LINK_HINT = 'A page on this website (e.g. play.html or contact.html#form) or a full web address.';

/** Eyebrow, heading, highlighted words and intro text: the top of most sections. */
function headingFields({ text = true, textLabel = 'Intro text', required = false } = {}) {
  return [
    { name: 'eyebrow', label: 'Small heading above', maxlength: 40, half: true, hint: 'e.g. "About us"' },
    { name: 'title', label: 'Heading', maxlength: 80, half: true, required },
    { name: 'accent', label: 'Highlighted words', maxlength: 60,
      hint: 'Shown straight after the heading in the club colour. Heading "Who we" + highlight "are" reads "Who we are".' },
    ...(text ? [{ name: 'text', label: textLabel, type: 'textarea', rows: 3, maxlength: 800, hint: 'Leave a blank line between paragraphs.' }] : []),
  ];
}

const buttonsField = (max = 2) => ({
  name: 'buttons', label: 'Buttons', type: 'repeater', max, addLabel: 'Add a button',
  fields: [
    { name: 'label', label: 'Button text', required: true, maxlength: 40 },
    { name: 'url', label: 'Goes to', type: 'url', allowRelative: true, required: true, hint: LINK_HINT },
    { name: 'style', label: 'Colour', type: 'select', options: BUTTON_STYLES },
  ],
});

// A single optional button stored as data.button = { label, url }.
const singleButtonFields = [
  { type: 'heading', label: 'Button (optional)' },
  { name: 'buttonLabel', label: 'Button text', maxlength: 40, half: true },
  { name: 'buttonUrl', label: 'Goes to', type: 'url', allowRelative: true, half: true, hint: LINK_HINT,
    validate: (v, all) => (all.buttonLabel?.trim() && !v ? 'Add where the button goes, or clear the button text.' : '') },
];
const buttonToForm = (d) => ({ buttonLabel: d.button?.label || '', buttonUrl: d.button?.url || '' });
const buttonFromForm = (v) => ({ button: v.buttonLabel ? { label: v.buttonLabel, url: v.buttonUrl } : null });
const strip = (v, keys) => { const o = { ...v }; keys.forEach((k) => delete o[k]); return o; };

/** Sections that show a list managed on another admin screen. */
function listSection(label, icon, description, route, routeLabel, defaults, extra = []) {
  return {
    label, icon, description, manage: { route, label: routeLabel },
    fields: [...headingFields(), ...extra],
    defaults: () => defaults,
  };
}

export const LIBRARY = {
  hero: {
    label: 'Banner', icon: 'image',
    description: 'Big heading at the top of a page, with an optional photo and buttons.',
    fields: [
      { name: 'size', label: 'Size', type: 'radio', options: [
        { value: 'large', label: 'Large (home page, with numbers)' }, { value: 'small', label: 'Small (page heading)' }] },
      ...headingFields({ textLabel: 'Text under the heading' }),
      { name: 'image', label: 'Background photo', type: 'image', folder: 'banners',
        hint: 'A wide photo works best. Text sits on top, so the photo is darkened automatically.' },
      buttonsField(2),
      { name: 'stats', label: 'Numbers to show', type: 'repeater', max: 4, addLabel: 'Add a number',
        showIf: (v) => v.size === 'large',
        fields: [
          { name: 'value', label: 'Number', required: true, maxlength: 12, hint: 'e.g. 150+' },
          { name: 'label', label: 'What it counts', required: true, maxlength: 30, hint: 'e.g. Members' },
        ] },
    ],
    defaults: () => ({ size: 'small', title: 'New page', accent: 'heading', text: '' }),
  },

  'text-image': {
    label: 'Text and photo', icon: 'layout',
    description: 'A heading and paragraphs, with a photo beside them (or just text).',
    fields: [
      ...headingFields({ textLabel: 'Text' }),
      { name: 'image', label: 'Photo', type: 'image', folder: 'photos' },
      { name: 'imageSide', label: 'Photo side', type: 'radio', half: true, options: [
        { value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }] },
      { name: 'tone', label: 'Background', type: 'radio', half: true, options: [
        { value: 'light', label: 'White' }, { value: 'soft', label: 'Light grey' }, { value: 'dark', label: 'Navy' }] },
      ...singleButtonFields,
    ],
    toForm: (d) => ({ imageSide: 'right', tone: 'light', ...d, ...buttonToForm(d) }),
    fromForm: (v) => ({ ...strip(v, ['buttonLabel', 'buttonUrl']), ...buttonFromForm(v), image: v.image?.url ? v.image : null }),
    defaults: () => ({ eyebrow: '', title: 'A new', accent: 'section', text: 'Write something here.', imageSide: 'right', tone: 'light' }),
  },

  cards: {
    label: 'Cards', icon: 'copy',
    description: 'A row of boxes, e.g. sessions, prices or steps to follow.',
    fields: [
      { name: 'style', label: 'Look', type: 'radio', options: [
        { value: 'light', label: 'Light' }, { value: 'dark', label: 'Navy' }, { value: 'numbered', label: 'Numbered steps' }] },
      ...headingFields(),
      { name: 'cards', label: 'Cards', type: 'repeater', max: 8, addLabel: 'Add a card', fields: [
        { name: 'title', label: 'Card heading', required: true, maxlength: 60 },
        { name: 'price', label: 'Price or highlight', maxlength: 30, hint: 'Optional, e.g. $70 / season' },
        { name: 'text', label: 'Text', type: 'textarea', rows: 2, maxlength: 400 },
        { name: 'details', label: 'Details', type: 'list', itemLabel: 'Detail', maxlength: 80, max: 4, addLabel: 'Add a detail',
          hint: 'Short lines such as the venue and time.' },
        { name: 'linkLabel', label: 'Link text', maxlength: 40, half: true },
        { name: 'linkUrl', label: 'Link goes to', type: 'url', allowRelative: true, half: true },
      ] },
      ...singleButtonFields,
    ],
    toForm: (d) => ({ style: 'light', ...d, ...buttonToForm(d),
      cards: (d.cards || []).map((c) => ({ ...c, details: c.details || [], linkLabel: c.link?.label || '', linkUrl: c.link?.url || '' })) }),
    fromForm: (v) => ({ ...strip(v, ['buttonLabel', 'buttonUrl']), ...buttonFromForm(v),
      cards: (v.cards || []).map((c) => ({ ...strip(c, ['linkLabel', 'linkUrl']), link: c.linkUrl ? { label: c.linkLabel, url: c.linkUrl } : null })) }),
    defaults: () => ({ style: 'light', title: 'New', accent: 'cards', cards: [{ title: 'First card', text: 'Some words about it.', details: [] }] }),
  },

  cta: {
    label: 'Gold call-to-action', icon: 'arrow-right',
    description: 'A bright gold band with a short message and a button, e.g. "Join today".',
    fields: [...headingFields({ text: false }), { name: 'text', label: 'Text', type: 'textarea', rows: 2, maxlength: 300 }, buttonsField(2)],
    defaults: () => ({ title: 'Ready to', accent: 'play?', text: '', buttons: [{ label: 'Register', url: 'register.html', style: 'dark' }] }),
  },

  faq: {
    label: 'Questions and answers', icon: 'info',
    description: 'Questions that open to show their answers.',
    fields: [...headingFields(), { name: 'items', label: 'Questions', type: 'repeater', max: 40, addLabel: 'Add a question', fields: [
      { name: 'q', label: 'Question', required: true, maxlength: 160 },
      { name: 'a', label: 'Answer', type: 'textarea', rows: 3, required: true, maxlength: 2000, hint: 'Leave a blank line between paragraphs.' },
    ] }],
    defaults: () => ({ title: 'Questions', accent: 'answered', items: [{ q: 'A question people ask?', a: 'The answer.' }] }),
  },

  carousel: {
    label: 'Photo and video gallery', icon: 'image',
    description: 'Photos and YouTube videos people can swipe through.',
    fields: [
      ...headingFields(),
      { name: 'items', label: 'Photos and videos', type: 'repeater', max: 20, addLabel: 'Add a photo or video', fields: [
        { name: 'type', label: 'Type', type: 'radio', options: [{ value: 'image', label: 'Photo' }, { value: 'youtube', label: 'YouTube video' }] },
        { name: 'image', label: 'Photo', type: 'image', folder: 'gallery', required: true, showIf: (v) => v.type !== 'youtube' },
        { name: 'video', label: 'YouTube link', type: 'url', required: true, showIf: (v) => v.type === 'youtube',
          hint: 'Copy the address of the video on YouTube and paste it here.',
          validate: (v) => (v && !/youtu\.?be/i.test(v) ? 'That doesn\'t look like a YouTube link.' : '') },
        { name: 'caption', label: 'Caption', maxlength: 60 },
      ] },
      ...singleButtonFields,
    ],
    toForm: (d) => ({ ...d, ...buttonToForm(d), items: (d.items || []).map((it) => ({
      type: it.type === 'youtube' ? 'youtube' : 'image', caption: it.caption || '',
      image: it.type === 'youtube' ? null : { url: it.url, alt: it.alt || '' }, video: it.type === 'youtube' ? it.url : '',
    })) }),
    fromForm: (v) => ({ ...strip(v, ['buttonLabel', 'buttonUrl']), ...buttonFromForm(v), items: (v.items || []).map((it) => (it.type === 'youtube'
      ? { type: 'youtube', url: it.video, caption: it.caption }
      : { type: 'image', url: it.image?.url || '', alt: it.image?.alt || '', caption: it.caption })) }),
    defaults: () => ({ title: 'Photo', accent: 'gallery', items: [] }),
  },

  schedule: listSection('Weekly schedule', 'calendar', 'This week\'s training, games and events, with "cancelled" notices.',
    'schedule', 'Change sessions under Schedule', { eyebrow: 'Timetable', title: 'This week at', accent: 'CCVC' }),
  draws: listSection('Draws and results', 'trophy', 'Fixtures and scores for each competition.',
    'draws', 'Change games and scores under Draws & scores', { eyebrow: 'Weekly draw', title: 'Fixtures &', accent: 'results', competitions: [] }),
  merch: listSection('Merch shop', 'shirt', 'Club merchandise with an order request form.',
    'products', 'Change items under Merch products', { eyebrow: 'Shop', title: 'Available', accent: 'now' }),
  sponsors: listSection('Sponsors', 'heart', 'Sponsor logos with links to their websites.',
    'sponsors', 'Change sponsors under Sponsors', { eyebrow: 'Partners', title: 'Brought to you by', accent: '' }),
  committee: listSection('Committee', 'users', 'Committee members with their roles and contact details.',
    'committee', 'Change people under Committee', { eyebrow: 'Committee', title: 'Meet the', accent: 'committee' }),
  socials: listSection('Social media', 'instagram', 'Buttons for the club\'s Instagram, Facebook, YouTube and WhatsApp.',
    'settings/socials', 'Change the links under Site settings → Social links', { eyebrow: 'Follow us', title: 'Find us', accent: 'online' }),

  contact: {
    label: 'Contact form', icon: 'mail',
    description: 'The message form, with a note beside it.',
    manage: { route: 'messages', label: 'Read messages under Messages' },
    fields: [
      { name: 'title', label: 'Form heading', maxlength: 80 },
      { name: 'asideTitle', label: 'Side note heading', maxlength: 60, half: true },
      { name: 'asideText', label: 'Side note', type: 'textarea', rows: 4, maxlength: 800 },
    ],
    defaults: () => ({ title: 'Send a message', asideTitle: 'Response times', asideText: 'We aim to reply within 2 business days.' }),
  },
};

/** Order of the "Add a section" choices. */
export const ADD_ORDER = ['text-image', 'cards', 'cta', 'faq', 'carousel', 'hero', 'schedule', 'draws', 'merch', 'sponsors', 'committee', 'socials', 'contact'];

/** One line describing a section in the list, e.g. "Who we are". */
export function blockSummary(block) {
  const d = block.data || {};
  const text = [d.title, d.accent, d.titleEnd].filter(Boolean).join(' ').trim();
  return text || d.asideTitle || d.items?.[0]?.q || d.cards?.[0]?.title || '';
}

/** Form values for a section, and section data back from the form. */
export function toForm(type, data) {
  const def = LIBRARY[type];
  return def?.toForm ? def.toForm(data || {}) : { ...(data || {}) };
}
export function fromForm(type, values, data) {
  const def = LIBRARY[type];
  const fromValues = def?.fromForm ? def.fromForm(values, data || {}) : values;
  const out = { ...(data || {}), ...fromValues };
  for (const k of Object.keys(out)) {
    const v = out[k];
    // Drop empty values, including a photo field with no photo ({ url: '', alt: '' }).
    if (v === null || v === undefined || (typeof v === 'object' && !Array.isArray(v) && 'url' in v && !v.url)) delete out[k];
  }
  return out;
}
