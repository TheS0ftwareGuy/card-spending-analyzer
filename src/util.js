// Shared helpers: money, dates, merchant names, ids.

export const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// "1,234.56" "-$1,234.56" "$1,234.56-" "1,234.56 CR" "(12.00)" -> number (negative = credit)
export function parseMoney(s) {
  if (s == null) return null;
  let t = String(s).trim();
  if (!t) return null;
  let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
  if (/\bCR\b\.?$/i.test(t)) { neg = true; t = t.replace(/\s*CR\.?$/i, ''); }
  if (/-$/.test(t)) { neg = !neg; t = t.slice(0, -1).trim(); }
  t = t.replace(/^\$/, '');
  if (/^[-−–]/.test(t)) { neg = !neg; t = t.slice(1); }
  t = t.replace(/^\$/, '').replace(/[,\s]/g, '');
  if (!/^\d*\.?\d+$/.test(t)) return null;
  const v = Math.round(parseFloat(t) * 100) / 100;
  return neg ? -v : v;
}

export const round2 = v => Math.round(v * 100) / 100;
export const sum = (arr, f = x => x) => arr.reduce((a, x) => a + f(x), 0);

export function pad(n) { return String(n).padStart(2, '0'); }
export function ymd(y, m, d) { return `${y}-${pad(m)}-${pad(d)}`; }
export function monthKey(date) { return date.slice(0, 7); }

// Dates are kept as 'YYYY-MM-DD' strings and handled in UTC to avoid timezone drift.
export function toDate(s) { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); }
export function fromDate(dt) { return ymd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()); }
export function addDays(s, n) { const d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return fromDate(d); }
export function daysBetween(a, b) { return Math.round((toDate(b) - toDate(a)) / 86400000); }
export function daysInMonth(key) { const [y, m] = key.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
export function weekday(s) { return toDate(s).getUTCDay(); } // 0 = Sunday
export function monthLabel(key, long = false) {
  const [y, m] = key.split('-').map(Number);
  return long ? `${MONTH_NAMES[m - 1]} ${y}` : `${MONTH_NAMES[m - 1].slice(0, 3)} ${String(y).slice(2)}`;
}
export function monthRange(first, last) {
  const out = [];
  let [y, m] = first.split('-').map(Number);
  const [ly, lm] = last.split('-').map(Number);
  while (y < ly || (y === ly && m <= lm)) { out.push(`${y}-${pad(m)}`); m++; if (m > 12) { m = 1; y++; } }
  return out;
}
export function todayLocal() { const d = new Date(); return ymd(d.getFullYear(), d.getMonth() + 1, d.getDate()); }

// Parse many date spellings; `hintYear` resolves dates without a year.
export function parseDate(s, hintYear) {
  if (!s) return null;
  const t = String(s).trim().replace(/\s+/g, ' ');
  let m;
  if ((m = t.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/))) return ymd(+m[1], +m[2], +m[3]);
  if ((m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) return ymd(+m[3], +m[1], +m[2]); // MM/DD/YYYY (TD)
  if ((m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/))) return ymd(2000 + +m[3], +m[1], +m[2]);
  if ((m = t.match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})$/))) {
    const mi = MONTHS.indexOf(m[1].toUpperCase()); if (mi >= 0) return ymd(+m[3], mi + 1, +m[2]);
  }
  if ((m = t.match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]*\.?,? (\d{4})$/))) {
    const mi = MONTHS.indexOf(m[2].toUpperCase()); if (mi >= 0) return ymd(+m[3], mi + 1, +m[1]);
  }
  if ((m = t.match(/^([A-Za-z]{3})[a-z]*\.? ?(\d{1,2})$/))) {
    const mi = MONTHS.indexOf(m[1].toUpperCase()); if (mi >= 0 && hintYear) return ymd(hintYear, mi + 1, +m[2]);
  }
  if ((m = t.match(/^(\d{1,2}) ?([A-Za-z]{3})$/))) {
    const mi = MONTHS.indexOf(m[2].toUpperCase()); if (mi >= 0 && hintYear) return ymd(hintYear, mi + 1, +m[1]);
  }
  return null;
}

// Clean a card descriptor into a stable merchant name.
// "SQ *BLUE DOOR CAFE GUELPH ON" -> "Blue Door Cafe"; "TIM HORTONS #2231" -> "Tim Hortons"
const PREFIX = /^(SQ ?\*|TST ?\*|SP \*|SP ?\*|PAYPAL ?\*|PP\*|IC\*|DD \*|DD\*|PY \*|CKO\*|FS \*|GOOGLE \*|APPLE\.COM\/BILL|AMZN MKTP CA\*?|AMZN MKTP|AMAZON\.CA\*?|UBER\*|LYFT \*)/i;
const PROVINCES = '(ON|QC|BC|AB|MB|SK|NS|NB|NL|PE|YT|NT|NU|CA|CAN|US|USA)';
// Well-known merchants get one canonical name, whatever the descriptor looks like.
const CANON = [
  [/UBER\s*\*?\s*EATS|UBEREATS/, 'Uber Eats'], [/\bUBER\b/, 'Uber'], [/DOORDASH/, 'DoorDash'], [/SKIP ?THE ?DISHES/, 'SkipTheDishes'],
  [/NETFLIX/, 'Netflix'], [/SPOTIFY/, 'Spotify'], [/DISNEY ?PLUS|DISNEYPLUS/, 'Disney+'], [/\bCRAVE\b/, 'Crave'], [/OPENAI|CHATGPT/, 'OpenAI ChatGPT'],
  [/ANTHROPIC|CLAUDE\.AI/, 'Anthropic Claude'], [/APPLE\.COM\/BILL|ITUNES/, 'Apple services'], [/AMZN MKTP|AMAZON\.CA|AMAZON MKTPL|AMZN/, 'Amazon'],
  [/PRIME VIDEO|AMAZON PRIME/, 'Amazon Prime'], [/STEAM ?GAMES|STEAMPOWERED/, 'Steam'], [/PLAYSTATION|SONY INTERACTIVE/, 'PlayStation'],
  [/XBOX/, 'Xbox'], [/NINTENDO/, 'Nintendo'], [/YOUTUBE/, 'YouTube Premium'], [/GOOGLE ?\*?\s?(STORAGE|ONE)/, 'Google One'], [/GITHUB/, 'GitHub'],
  [/TIM HORTON/, 'Tim Hortons'], [/STARBUCKS/, 'Starbucks'], [/MCDONALD/, "McDonald's"], [/PRESTO/, 'Presto'], [/SHOPPERS DRUG|PHARMAPRIX/, 'Shoppers Drug Mart'],
  [/LCBO/, 'LCBO'], [/COSTCO GAS/, 'Costco Gas'], [/COSTCO/, 'Costco'], [/WAL-?MART/, 'Walmart'], [/HOME DEPOT|HOMEDEPOT/, 'Home Depot'], [/CANADIAN TIRE/, 'Canadian Tire'],
  [/PETRO-?CANADA|PETRO CAN/, 'Petro-Canada'], [/GOODLIFE/, 'GoodLife Fitness'], [/CINEPLEX/, 'Cineplex'], [/TICKETMASTER/, 'Ticketmaster'], [/BEST ?BUY/, 'Best Buy'],
  [/PAYMENT\s*-?\s*THANK ?YOU|PAYMENT RECEIVED/, 'Payment – thank you'], [/AIR CANADA/, 'Air Canada'], [/WESTJET/, 'WestJet'], [/PORTER AIR/, 'Porter Airlines'],
  [/E-?TRANSFER|E-?TFR/, 'Interac e-Transfer'],
];
const US_TAIL = /\s(NEW YORK|SAN FRANCISCO|SAN JOSE|SEATTLE|LOS ANGELES|CHICAGO|BOSTON|MIAMI|LAS VEGAS|STOCKHOLM|DUBLIN|LONDON|AMSTERDAM|LUXEMBOURG|PARIS|DOHA|DUBAI)\b.*$/;

export function cleanMerchant(desc) {
  let t = String(desc || '').toUpperCase().replace(/\s+/g, ' ').trim();
  for (const [re, name] of CANON) if (re.test(t)) return name;
  const keepPrefix = t.match(/^(AMZN|AMAZON|UBER|APPLE\.COM|GOOGLE|PAYPAL|LYFT)/);
  t = t.replace(PREFIX, keepPrefix ? keepPrefix[1] + ' ' : '');
  t = t.replace(/\*+/g, ' ');
  t = t.replace(/https?:\/\/\S+|WWW\.\S+/g, ' ');
  t = t.replace(/\b\d{3}[- ]?\d{3}[- ]?\d{4}\b/g, ' '); // phone numbers
  t = t.replace(/#\s?\d+/g, ' ').replace(/\b(STORE|STR|NO\.?|UNIT)\s?\d+\b/g, ' ');
  t = t.replace(new RegExp(`\\s${PROVINCES}$`), '');
  t = t.replace(/\b\d{3,}\b/g, ' ');
  t = t.replace(/\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6,}\b/g, ' '); // reference codes like P2C8F1A2B3
  t = t.replace(US_TAIL, '');
  t = t.replace(/\.(COM|CA|NET|IO|CO)\b/g, '');
  t = t.replace(/\s(GUELPH|TORONTO|WATERLOO|KITCHENER|MISSISSAUGA|OTTAWA|HAMILTON|LONDON|MONTREAL|VANCOUVER|CALGARY|MARKHAM|BRAMPTON|OAKVILLE|BURLINGTON|CAMBRIDGE|NORTH YORK|SCARBOROUGH|ETOBICOKE|VAUGHAN|RICHMOND HILL|DOHA)\b.*$/, '');
  t = t.replace(/[^A-Z0-9&'.+ -]/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/[-.\s]+$/, '');
  if (!t) t = String(desc || '').trim().toUpperCase();
  return titleCase(t);
}

const SMALL = new Set(['and', 'of', 'the', 'de', 'la', 'du', 'des', 'a', 'to', 'for']);
const KEEP_UPPER = new Set(['TD', 'LCBO', 'IKEA', 'H&M', 'CN', 'GO', 'UPS', 'BMO', 'RBC', 'CIBC', 'HBC', 'KFC', 'A&W', 'IGA', 'EB', 'TTC', 'PC', 'USA', 'CA', 'UK', 'EV', 'DQ', 'BP', 'AMC', 'VIA', 'II', 'III', 'ATM', 'UOFG', 'GO']);
export function titleCase(t) {
  return t.split(' ').map((w, i) => {
    if (KEEP_UPPER.has(w)) return w;
    const lw = w.toLowerCase();
    if (i > 0 && SMALL.has(lw)) return lw;
    return lw.replace(/(^|[-.&+])([a-z])/g, (m, a, b) => a + b.toUpperCase());
  }).join(' ');
}

export function hash(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

export function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
export function mad(arr) { const md = median(arr); return median(arr.map(x => Math.abs(x - md))); }

export function groupBy(arr, f) {
  const m = new Map();
  for (const x of arr) { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return m;
}

export function fmt(v, opts = {}) {
  const { cents = false, sign = false, compact = false } = opts;
  if (v == null || Number.isNaN(v)) return '—';
  const abs = Math.abs(v);
  let s;
  if (compact && abs >= 10000) s = '$' + (abs / 1000).toFixed(abs >= 100000 ? 0 : 1).replace(/\.0$/, '') + 'K';
  else s = '$' + abs.toLocaleString('en-CA', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
  if (v < 0) return '−' + s;
  if (sign && v > 0) return '+' + s;
  return s;
}
export function pct(v, digits = 0) { return (v * 100).toFixed(digits) + '%'; }

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Seeded RNG (mulberry32) for demo data.
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
