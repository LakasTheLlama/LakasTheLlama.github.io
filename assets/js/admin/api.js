/* =============================================================================
   Admin data access: the Supabase client, plain-English errors, file uploads.
   -----------------------------------------------------------------------------
   Every write is checked by the database's Row Level Security rules, so even a
   bug here can't let a non-admin change anything.
   ============================================================================= */
import { CONFIG } from '../../../config.js';

export let sb = null;

/** Load supabase-js from the CDN (admin only) and create the client. */
export async function connect() {
  const { createClient } = await import(CONFIG.cdn.supabase);
  sb = createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey, {
    auth: {
      // "implicit" lets a committee member request the sign-in link on a laptop
      // and open the email on their phone (PKCE needs the same browser).
      flowType: 'implicit',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: 'ccvc-admin-auth',
    },
  });
  return sb;
}

const CONSTRAINTS = {
  ends_after_start: 'The finish time must be after the start time.',
  end_date_after_start: 'The end date must be on or after the start date.',
  weekly_needs_weekday: 'Please choose a day of the week.',
};

/** Turn a Supabase/PostgREST error into a sentence a volunteer can act on. */
export function friendlyMessage(error) {
  const msg = String(error?.message || error || '');
  const code = error?.code || '';
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) {
    return 'Couldn\'t reach the database. Check your internet connection and try again.';
  }
  if (code === 'PGRST301' || code === 'PGRST303' || /jwt expired|invalid jwt/i.test(msg)) {
    return 'Your sign-in has expired. Please refresh the page and sign in again.';
  }
  if (code === '42501' || /row-level security|permission denied/i.test(msg)) {
    return 'You don\'t have permission to do that. Are you signed in with an admin email?';
  }
  if (code === 'P0001') return msg;                       // our own plain-English messages
  if (code === '23505') return 'That already exists - please use a different name or web address.';
  if (code === '23503') return 'This is still being used somewhere else, so it can\'t be removed.';
  if (code === '23514') {
    const hit = Object.keys(CONSTRAINTS).find((k) => msg.includes(k));
    if (hit) return CONSTRAINTS[hit];
    if (/slug/.test(msg)) return 'Web addresses can only use lowercase letters, numbers and dashes.';
    if (/char_length/.test(msg)) return 'One of the boxes has too much text. Please shorten it.';
    return 'One of the values isn\'t allowed. Please check the form.';
  }
  if (code === '22007' || code === '22008') return 'One of the dates or times isn\'t valid.';
  if (code === '22P02') return 'One of the numbers isn\'t valid.';
  return `Something went wrong. Please try again. (Details for your web helper: ${msg || code || 'unknown error'})`;
}

export class AdminError extends Error {
  constructor(error) {
    super(friendlyMessage(error));
    this.code = error?.code;
    this.detail = error?.message;
  }
}

/** Await a supabase-js query and return its data, or throw an AdminError. */
export async function q(query) {
  let res;
  try { res = await query; } catch (e) { throw new AdminError(e); }
  if (res.error) throw new AdminError(res.error);
  return res.data;
}

export const rpc = (fn, args = {}) => q(sb.rpc(fn, args));

export async function currentUser() {
  const { data } = await sb.auth.getSession();
  return data.session?.user || null;
}

// ---- Storage ---------------------------------------------------------------------

/** Upload a Blob to the media bucket and return its public URL. */
export async function uploadBlob(blob, path, contentType) {
  const bucket = sb.storage.from(CONFIG.storageBucket);
  const { error } = await bucket.upload(path, blob, {
    contentType, upsert: false,
    cacheControl: '31536000',      // names are unique, so files never change: cache for a year
  });
  if (error) {
    const m = String(error.message || '');
    if (/mime|type/i.test(m)) throw new Error('That type of file can\'t be uploaded. Please use a JPG, PNG, WebP or GIF image, or a PDF.');
    if (/size|large/i.test(m)) throw new Error('That file is too big (the limit is 10 MB).');
    throw new AdminError(error);
  }
  return bucket.getPublicUrl(path).data.publicUrl;
}
