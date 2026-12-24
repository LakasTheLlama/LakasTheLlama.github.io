/* =============================================================================
   Public data layer
   -----------------------------------------------------------------------------
   The public site talks to Supabase with plain fetch() - no 50 KB client
   library - because it only ever does three things:
     1. loadPage(slug)       ONE request that returns everything a page needs
     2. sendOrder(order)     insert a merch request   (can't read it back)
     3. sendMessage(msg)     contact form -> Edge Function (email) or table
   The admin area uses the full Supabase client instead (see admin/js/).

   Resilience:
     - Every successful page load is cached in localStorage. If the database is
       slow or down, visitors get the last good copy with a small notice.
     - With no Supabase settings in config.js (or on a first visit while the
       database is down) the bundled demo content in assets/data/demo/ is used.
   ============================================================================= */

import { CONFIG } from '../../config.js';

const CACHE_PREFIX = 'ccvc:page:';
const CACHE_VERSION = 1;

export const isConfigured = () => Boolean(CONFIG.supabaseUrl && CONFIG.supabaseAnonKey);

/** Base URL of this site (works on a custom domain or a /repo-name/ subpath). */
export const siteRoot = new URL('../../', import.meta.url).href;

function headers(extra = {}) {
  return {
    apikey: CONFIG.supabaseAnonKey,
    Authorization: `Bearer ${CONFIG.supabaseAnonKey}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function fetchWithTimeout(url, options = {}, ms = CONFIG.requestTimeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Turn a PostgREST / Edge Function error response into a friendly Error. */
async function toError(res) {
  let message = '';
  try {
    const body = await res.json();
    message = body.message || body.error || '';
  } catch { /* not JSON */ }
  // Our database triggers raise plain-English messages (errcode P0001); show those as-is.
  const friendly = message && !/violates|permission|JWT|syntax|relation|function/i.test(message);
  const err = new Error(friendly ? message : 'Something went wrong on our end. Please try again in a moment.');
  err.status = res.status;
  err.detail = message;
  return err;
}

// ---- 1. Page loading ---------------------------------------------------------

function readCache(slug) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + slug);
    if (!raw) return null;
    const c = JSON.parse(raw);
    return c.v === CACHE_VERSION ? c : null;
  } catch {
    return null;
  }
}

function writeCache(slug, bundle) {
  try {
    localStorage.setItem(CACHE_PREFIX + slug, JSON.stringify({ v: CACHE_VERSION, at: Date.now(), bundle }));
  } catch { /* storage full or disabled - not important */ }
}

async function loadDemo(slug) {
  const res = await fetch(new URL(`assets/data/demo/${slug}.json`, siteRoot));
  if (!res.ok) throw new Error(`No demo content for "${slug}"`);
  return res.json();
}

/**
 * Load everything a page needs.
 * Resolves to { bundle, source } where source is one of:
 *   'live'   fresh from the database
 *   'cache'  database unreachable; last saved copy (bundle.savedAt = when)
 *   'demo'   sample content (not connected yet, or nothing better available)
 * Rejects only if there's nothing at all to show.
 */
export async function loadPage(slug) {
  if (!isConfigured()) {
    return { bundle: await loadDemo(slug), source: 'demo' };
  }

  try {
    const res = await fetchWithTimeout(`${CONFIG.supabaseUrl}/rest/v1/rpc/get_public_page`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ p_slug: slug }),
    });
    if (!res.ok) throw await toError(res);
    const bundle = await res.json();
    if (!bundle?.page) throw new Error(`Page "${slug}" not found`);
    writeCache(slug, bundle);
    return { bundle, source: 'live' };
  } catch (err) {
    console.warn('[ccvc] live load failed, falling back:', err);
    const cached = readCache(slug);
    if (cached) return { bundle: { ...cached.bundle, savedAt: cached.at }, source: 'cache' };
    return { bundle: await loadDemo(slug), source: 'demo' };
  }
}

// ---- 2. Merch requests ------------------------------------------------------

/**
 * Save a merch request. The database fills in the product name and price and
 * rejects out-of-stock items or missing sizes with a friendly message.
 */
export async function sendOrder({ product_id, is_member, size, quantity, name, email, phone, notes }) {
  if (!isConfigured()) {
    await new Promise((r) => setTimeout(r, 500));
    return { demo: true };
  }
  const res = await fetchWithTimeout(`${CONFIG.supabaseUrl}/rest/v1/orders`, {
    method: 'POST',
    headers: headers({ Prefer: 'return=minimal' }),
    body: JSON.stringify({ product_id, is_member, size: size || '', quantity, name, email, phone: phone || '', notes: notes || '' }),
  });
  if (!res.ok) throw await toError(res);
  return { demo: false };
}

// ---- 3. Contact messages ----------------------------------------------------

/**
 * Send the contact form. Tries the Edge Function (saves + emails the club);
 * if that isn't set up or can't be reached, saves straight to the database so
 * the committee still sees it under "Messages".
 * `website` is the honeypot field: humans leave it empty.
 */
export async function sendMessage({ first_name, last_name, email, phone, subject, message, website = '' }) {
  if (!isConfigured()) {
    await new Promise((r) => setTimeout(r, 500));
    return { demo: true, emailed: false };
  }
  const payload = { first_name, last_name: last_name || '', email, phone: phone || '', subject: subject || '', message };

  if (CONFIG.contactForm.mode === 'edge-function') {
    try {
      const res = await fetchWithTimeout(`${CONFIG.supabaseUrl}/functions/v1/${CONFIG.contactForm.functionName}`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ ...payload, website }),
      });
      if (res.ok) return { demo: false, ...(await res.json()) };
      // 4xx = the function understood and refused (validation, rate limit): show that.
      if (res.status >= 400 && res.status < 500 && res.status !== 404) throw await toError(res);
      console.warn('[ccvc] contact function unavailable, saving to database instead', res.status);
    } catch (err) {
      if (err.status) throw err;
      console.warn('[ccvc] contact function unreachable, saving to database instead', err);
    }
  }

  if (website) return { demo: false, emailed: false }; // bot: pretend success, store nothing
  const res = await fetchWithTimeout(`${CONFIG.supabaseUrl}/rest/v1/contact_messages`, {
    method: 'POST',
    headers: headers({ Prefer: 'return=minimal' }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await toError(res);
  return { demo: false, emailed: false };
}
