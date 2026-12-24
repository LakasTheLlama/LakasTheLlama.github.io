/* =============================================================================
   Colour contrast (WCAG 2.2). Used by the admin Colours screen to warn when a
   theme colour would make text hard to read. No DOM, unit-tested.
   ============================================================================= */

const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i;

/** "#1e4fd8" / "1E4FD8" / "#fff" -> "#1E4FD8", or null if it isn't a colour. */
export function normaliseHex(value) {
  const m = HEX.exec(String(value || '').trim());
  if (!m) return null;
  let hex = m[1];
  if (hex.length === 3) hex = [...hex].map((c) => c + c).join('');
  return `#${hex.toUpperCase()}`;
}

/** Relative luminance (0 = black, 1 = white). */
export function luminance(hex) {
  const h = normaliseHex(hex);
  if (!h) return null;
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio between two colours, 1 to 21, rounded to 2 decimals. */
export function contrastRatio(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  if (la === null || lb === null) return null;
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

export const CLUB_COLOURS = { primary: '#1E4FD8', dark: '#0B1A3A', accent: '#F5C400', background: '#FFFFFF', text: '#14213D' };

/**
 * The colour pairs the website actually uses, each with the minimum WCAG AA
 * contrast it needs (4.5 for normal text, 3 for large headings and icons).
 */
export function checkTheme(theme = {}) {
  const t = { ...CLUB_COLOURS };
  for (const k of Object.keys(t)) t[k] = normaliseHex(theme[k]) || t[k];
  const white = '#FFFFFF';
  const pairs = [
    { id: 'text', label: 'Body text on the page background', fg: t.text, bg: t.background, min: 4.5 },
    { id: 'links', label: 'Links and highlighted words on the page background', fg: t.primary, bg: t.background, min: 4.5 },
    { id: 'primary-button', label: 'White text on blue buttons', fg: white, bg: t.primary, min: 4.5 },
    { id: 'dark', label: 'White text on the menu bar, banners and footer', fg: white, bg: t.dark, min: 4.5 },
    { id: 'accent-on-dark', label: 'Highlighted words on the menu bar and banners', fg: t.accent, bg: t.dark, min: 3 },
    { id: 'on-accent', label: 'Text on gold buttons and the gold band', fg: t.dark, bg: t.accent, min: 4.5 },
  ];
  return pairs.map((p) => {
    const ratio = contrastRatio(p.fg, p.bg);
    return { ...p, ratio, ok: ratio >= p.min };
  });
}
