/* =============================================================================
   Safe DOM helpers
   -----------------------------------------------------------------------------
   All page content is built with these helpers, which create real DOM nodes
   and set text with textContent. Content from the database can therefore
   never inject HTML or scripts, even if an admin types "<script>".

   Editor markers (used by the visual editor in /admin):
     data-field="path"     an editable piece of text inside the section's data,
                           e.g. "title" or "cards.2.text"
     data-multiline        that text may contain line breaks / paragraphs
     data-image="path"     an image whose { url, alt } lives at that path
   ============================================================================= */

/**
 * h('a', { class: 'btn', href: '/x', onclick: fn, dataset: { id: 1 } }, 'Label', childNode, [more])
 * - attrs: `class`, `style` (object or string), `dataset`, `on<event>` functions,
 *   booleans (true -> present, false/null/undefined -> omitted), everything else as attributes.
 * - children: strings/numbers become text nodes; null/false are skipped; arrays are flattened.
 */
export function h(tag, attrs = {}, ...children) {
  const el = tag === 'svg' || attrs?.xmlns
    ? document.createElementNS('http://www.w3.org/2000/svg', tag)
    : document.createElement(tag);

  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.setAttribute('class', Array.isArray(v) ? v.flat(Infinity).filter(Boolean).join(' ') : v);
    else if (k === 'dataset') Object.entries(v).forEach(([dk, dv]) => { if (dv !== undefined && dv !== null) el.dataset[dk] = dv; });
    else if (k === 'style' && typeof v === 'object') {
      for (const [prop, val] of Object.entries(v)) {
        if (val === null || val === undefined) continue;
        if (prop.startsWith('--')) el.style.setProperty(prop, val); else el.style[prop] = val;
      }
    }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false || c === '') continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/** Remove all children. */
export function clear(el) { while (el.firstChild) el.firstChild.remove(); return el; }

/** Replace an element's children (accepts nested arrays and skips null/false, unlike replaceChildren). */
export function fill(el, ...children) { return append(clear(el), children); }

/** An editable piece of text: h(tag) with a data-field marker. Omitted when empty unless `keepEmpty`. */
export function field(tag, path, value, attrs = {}, { keepEmpty = false } = {}) {
  if (!value && !keepEmpty) return null;
  return h(tag, { ...attrs, 'data-field': path }, value || '');
}

/**
 * Multi-paragraph text. Blank lines start a new paragraph; single line breaks
 * become <br>. Returns a <div data-field data-multiline> wrapper.
 */
export function paragraphs(path, text, attrs = {}) {
  if (!text) return null;
  const wrap = h('div', { ...attrs, 'data-field': path, 'data-multiline': true });
  for (const para of String(text).split(/\n\s*\n/)) {
    const p = h('p');
    para.split('\n').forEach((line, i) => { if (i) p.append(h('br')); p.append(line); });
    wrap.append(p);
  }
  return wrap;
}

/** Heading with an optional highlighted part: "Who we <span>are</span>". */
export function heading(tag, data, attrs = {}, prefix = '') {
  const p = prefix ? `${prefix}.` : '';
  if (!data.title && !data.accent && !data.titleEnd) return null;
  return h(tag, attrs,
    field('span', `${p}title`, data.title),
    data.title && data.accent ? ' ' : '',
    field('span', `${p}accent`, data.accent, { class: 'accent' }),
    data.titleEnd ? ' ' : '',
    field('span', `${p}titleEnd`, data.titleEnd));
}

// ---- URLs --------------------------------------------------------------------

/**
 * Only allow web, email, phone and relative links. Anything else
 * (javascript:, data:, ...) becomes '#'.
 */
export function safeUrl(url) {
  const u = String(url || '').trim();
  if (!u) return '';
  if (/^(https?:|mailto:|tel:)/i.test(u)) return u;
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return '#';     // some other scheme
  if (/^\/\//.test(u)) return `https:${u}`;
  return u;                                            // relative or #anchor
}

export const isExternal = (url) => /^https?:\/\//i.test(url) && !url.startsWith(location.origin);

/** A link that opens external sites in a new tab, safely. */
export function link(url, attrs = {}, ...children) {
  const href = safeUrl(url);
  const ext = isExternal(href);
  return h('a', {
    href: href || '#',
    ...(ext ? { target: '_blank', rel: 'noopener noreferrer' } : {}),
    ...attrs,
  }, ...children, ext ? h('span', { class: 'sr-only' }, ' (opens in a new tab)') : null);
}

// ---- Images ------------------------------------------------------------------

/**
 * Lazy-loaded image with editor marker. `image` = { url, alt }.
 * Returns null when there's no url (callers show a placeholder instead).
 */
export function img(image, path, attrs = {}) {
  if (!image?.url) return null;
  return h('img', {
    src: safeUrl(image.url),
    alt: image.alt || '',
    loading: attrs.eager ? 'eager' : 'lazy',
    decoding: 'async',
    'data-image': path,
    ...attrs,
    eager: null,
  });
}

// ---- Misc ------------------------------------------------------------------------

let uid = 0;
export const nextId = (prefix = 'id') => `${prefix}-${++uid}`;

export const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Run `fn` once the element scrolls near the viewport (for lazy embeds). */
export function whenVisible(el, fn, rootMargin = '200px') {
  if (!('IntersectionObserver' in window)) return fn();
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) { io.disconnect(); fn(); }
  }, { rootMargin });
  io.observe(el);
}

/** Load a third-party script once. */
const loadedScripts = new Map();
export function loadScript(src) {
  if (!loadedScripts.has(src)) {
    loadedScripts.set(src, new Promise((resolve, reject) => {
      const s = h('script', { src, async: true });
      s.onload = resolve;
      s.onerror = reject;
      document.head.append(s);
    }));
  }
  return loadedScripts.get(src);
}
