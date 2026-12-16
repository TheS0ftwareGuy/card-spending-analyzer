// Colour themes: presets plus any background/accent the viewer picks. Keeps text readable and charts
// on a validated palette (light or dark steps, whichever suits the background).

export const PRESETS = [
  { id: 'deepsea', name: 'Deep sea', bg: '#0a2540', accent: '#8fd3ff' },
  { id: 'midnight', name: 'Midnight', bg: '#111827', accent: '#a5b4fc' },
  { id: 'forest', name: 'Forest', bg: '#0e2a22', accent: '#7ee2b8' },
  { id: 'plum', name: 'Plum', bg: '#2b1236', accent: '#f0a6ff' },
  { id: 'ember', name: 'Ember', bg: '#2a1410', accent: '#ffb38a' },
  { id: 'paper', name: 'Paper', bg: '#ffffff', accent: '#1d63c4' },
  { id: 'mist', name: 'Mist', bg: '#eef3f8', accent: '#0a7a6c' },
  { id: 'blush', name: 'Blush', bg: '#fbf1f2', accent: '#b4235a' },
];
export const DEFAULT_THEME = { bg: PRESETS[0].bg, accent: PRESETS[0].accent };

// dataviz reference palette: same hues, stepped for light or dark surfaces
const DARK = { slots: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef'], own: '#338ced', oth: '#e76624', other: '#5d7894', neg: '#eb6263', heat: ['rgba(255,255,255,.06)', '#0f4a96', '#1b64be', '#338ced', '#6aabf1', '#b6d5f8'], warn: '#ff5c8a', good: '#53c556' };
const LIGHT = { slots: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'], own: '#257de0', oth: '#f47230', other: '#9aa7b4', neg: '#ec4647', heat: ['rgba(0,0,0,.06)', '#cce3fd', '#9dc8f7', '#519ced', '#2370cd', '#0e3d7e'], warn: '#c2185b', good: '#1e7d32' };

const hex2rgb = h => { const s = h.replace('#', ''); const f = s.length === 3 ? s.split('').map(c => c + c).join('') : s; return [0, 2, 4].map(i => parseInt(f.slice(i, i + 2), 16)); };
const rgb2hex = c => '#' + c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
export const lum = h => { const [r, g, b] = hex2rgb(h); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const mix = (a, b, t) => { const A = hex2rgb(a), B = hex2rgb(b); return rgb2hex(A.map((v, i) => v + (B[i] - v) * t)); };
const isHex = h => typeof h === 'string' && /^#[0-9a-f]{6}$/i.test(h);

function rgb2hsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function hsl2rgb([h, s, l]) {
  if (!s) return [l, l, l].map(v => v * 255);
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map(v => v * 255);
}

// Mid-tone backgrounds make both light and dark text hard to read: nudge them to a usable lightness.
export function normalize(theme) {
  const t = { ...DEFAULT_THEME, ...(theme || {}) };
  if (!isHex(t.bg)) t.bg = DEFAULT_THEME.bg;
  if (!isHex(t.accent)) t.accent = DEFAULT_THEME.accent;
  let adjusted = false;
  const hsl = rgb2hsl(hex2rgb(t.bg));
  if (hsl[2] > 0.22 && hsl[2] < 0.86) { hsl[2] = hsl[2] < 0.55 ? 0.15 : 0.95; t.bg = rgb2hex(hsl2rgb(hsl)); adjusted = true; }
  const light = lum(t.bg) > 0.4;
  // accent must stand out from the background (3:1) to work for links, focus rings and highlights
  let acc = t.accent, guard = 0;
  while (contrast(acc, t.bg) < 3 && guard++ < 20) acc = mix(acc, light ? '#000000' : '#ffffff', 0.12);
  if (acc !== t.accent) adjusted = true;
  t.accent = acc;
  return { ...t, light, adjusted };
}

export function applyTheme(theme, root = document.documentElement) {
  const t = normalize(theme);
  const P = t.light ? LIGHT : DARK;
  const ink = t.light ? '#14171c' : '#ffffff';
  const vars = {
    '--bg': t.bg, '--b2': mix(t.bg, ink, 0.035), '--b3': mix(t.bg, ink, 0.07),
    '--ink': ink, '--ink2': mix(ink, t.bg, 0.28), '--ink3': mix(ink, t.bg, 0.45),
    '--sky': t.accent, '--onacc': contrast('#000000', t.accent) > contrast('#ffffff', t.accent) ? '#0b1220' : '#ffffff',
    '--line': `color-mix(in srgb, ${t.accent} 18%, transparent)`, '--grid': t.light ? 'rgba(0,0,0,.08)' : 'rgba(255,255,255,.08)', '--axis': t.light ? 'rgba(0,0,0,.3)' : 'rgba(255,255,255,.3)',
    '--own': P.own, '--oth': P.oth, '--pink': P.warn, '--good': P.good, '--neg': P.neg,
    '--tipbg': t.light ? '#14171c' : '#ffffff', '--tipink': t.light ? '#ffffff' : '#0a2540',
  };
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.style.colorScheme = t.light ? 'light' : 'dark';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = t.bg;
  return { ...P, light: t.light, adjusted: t.adjusted, bg: t.bg, accent: t.accent };
}
