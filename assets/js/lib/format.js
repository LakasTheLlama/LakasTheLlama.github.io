/* Number and text formatting (Australian English, AUD). */

const aud = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' });

/** 7000 -> "$70.00" */
export const money = (cents) => aud.format((Number(cents) || 0) / 100);

/** "Elizabeth Meyer" -> "EM" (for avatar placeholders). */
export const initials = (name = '') =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

/** "3 hours ago" style text for a timestamp in ms. */
export function timeAgo(ms, now = Date.now()) {
  const mins = Math.round((now - ms) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? '' : 's'} ago`;
  const days = Math.round(hrs / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

/** YouTube video id from any common link form, or ''. */
export function youTubeId(url = '') {
  const m = String(url).match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/);
  return m ? m[1] : '';
}

/** Dollars typed by a person ('70', '$70.50', '1,234.5') -> cents, or null if not a valid price. */
export function parseMoney(text) {
  const t = String(text ?? '').trim().replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(parseFloat(t) * 100);
}

/** 7000 -> '70', 7050 -> '70.50' (for price inputs). */
export const centsToInput = (cents) =>
  (cents === null || cents === undefined ? '' : cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100));

/** "SVL Men's Div 2!" -> 'svl-mens-div-2' (for web addresses). */
export const slugify = (text = '') =>
  String(text).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f']/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
