// TD credit card PDF eStatements -> transactions + statement summary.
// Text comes from pdf.js (browser: CDN build, tests: pdfjs-dist). Layout is read as lines of text.
import { parseMoney, parseDate, MONTHS, round2, sum, daysBetween, addDays } from './util.js';

// Group pdf.js text items into visual lines, keeping column gaps as runs of spaces.
export async function pdfToLines(pdf) {
  const pages = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const items = tc.items.filter(i => i.str && i.str.trim()).map(i => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width || 0 }));
    pages.push(itemsToLines(items));
  }
  return pages;
}

export function itemsToLines(items) {
  const rows = [];
  items.sort((a, b) => b.y - a.y || a.x - b.x);
  for (const it of items) {
    const row = rows.find(r => Math.abs(r.y - it.y) <= 2.5);
    if (row) row.items.push(it); else rows.push({ y: it.y, items: [it] });
  }
  rows.sort((a, b) => b.y - a.y);
  return rows.map(r => {
    r.items.sort((a, b) => a.x - b.x);
    let text = '', end = null;
    for (const it of r.items) {
      if (end != null) {
        const gap = it.x - end;
        text += gap > 12 ? '   ' : gap > 1.5 ? ' ' : '';
      }
      text += it.str;
      end = it.x + it.w;
    }
    return text.replace(/\s+$/, '');
  });
}

const MON = MONTHS.join('|');
const DATE_TOKEN = `(?:${MON})[A-Z]*\\.? ?\\d{1,2}`;
const AMOUNT = String.raw`-?\$?-?\s?[\d,]*\d\.\d{2}(?:\s?-|\s?CR)?`;
const TX_RE = new RegExp(`^\\s*(${DATE_TOKEN})\\s+(?:(${DATE_TOKEN})\\s+)?(.+?)\\s+(${AMOUNT})\\s*$`, 'i');
const FX_RE = /(?:FOREIGN CURRENCY|CURRENCY|EXCHANGE RATE|@|\bUSD\b|\bEUR\b|\bGBP\b|\bQAR\b|\bAED\b|\bJPY\b|\bMXN\b|\bINR\b)/i;
const FX_DETAIL = /(?:([\d,]+\.\d{2})\s*([A-Z]{3}))|(?:([A-Z]{3})\s*([\d,]+\.\d{2}))/;
const RATE = /(?:@|RATE)\s*:?\s*([\d.]+)/i;

const SUMMARY = [
  ['prevBalance', /PREVIOUS (?:STATEMENT )?BALANCE/i],
  ['payments', /PAYMENTS?\s*(?:&|AND)?\s*CREDITS|PAYMENTS? RECEIVED|TOTAL PAYMENTS/i],
  ['purchases', /PURCHASES\s*(?:&|AND)?\s*(?:DEBITS|OTHER CHARGES)?|TOTAL PURCHASES|NEW PURCHASES/i],
  ['cashAdvances', /CASH ADVANCES?(?! INTEREST| FEE)/i],
  ['interest', /^\s*(?:TOTAL )?INTEREST(?: CHARGES?)?\b(?! RATE)|INTEREST CHARGED/i],
  ['fees', /^\s*(?:TOTAL )?FEES(?: CHARGED)?\b/i],
  ['newBalance', /NEW (?:STATEMENT )?BALANCE|TOTAL BALANCE|CLOSING BALANCE/i],
  ['creditLimit', /CREDIT LIMIT/i],
  ['availableCredit', /AVAILABLE CREDIT/i],
  ['minPayment', /MINIMUM (?:AMOUNT )?(?:PAYMENT|DUE)/i],
];

function findPeriod(text) {
  const D = String.raw`(?:${MON})[a-z]*\.? \d{1,2},? \d{4}`;
  let m = text.match(new RegExp(`(${D})\\s*(?:to|TO|-|–|—|au)\\s*(${D})`, 'i'));
  if (m) return { start: parseDate(m[1].replace(/\./, '').replace(/,/, '')), end: parseDate(m[2].replace(/\./, '').replace(/,/, '')) };
  m = text.match(new RegExp(`STATEMENT DATE[^\\n]*?(${D}|\\d{1,2}/\\d{1,2}/\\d{4}|\\d{4}-\\d{2}-\\d{2})`, 'i'));
  if (m) { const end = parseDate(m[1].replace(/\./, '').replace(/,/, '')); if (end) return { start: addDays(end, -30), end, approx: true }; }
  return null;
}

function findDue(text) {
  const D = String.raw`(?:${MON})[a-z]*\.? \d{1,2},? \d{4}`;
  const m = text.match(new RegExp(`PAYMENT DUE DATE[^\\n]*?(${D}|\\d{1,2}/\\d{1,2}/\\d{4}|\\d{4}-\\d{2}-\\d{2})`, 'i'));
  return m ? parseDate(m[1].replace(/\./, '').replace(/,/, '')) : null;
}

function yearFor(monIdx, period) {
  if (!period) return new Date().getFullYear();
  const [sy, sm] = period.start.split('-').map(Number);
  const [ey, em] = period.end.split('-').map(Number);
  if (sy === ey) return sy;
  // period crosses New Year: months at/after the start month belong to the start year
  return monIdx + 1 >= sm ? sy : ey;
}

function toISO(token, period) {
  const m = token.toUpperCase().replace(/\./g, '').match(/^([A-Z]{3})[A-Z]*\s?(\d{1,2})$/);
  if (!m) return null;
  const mi = MONTHS.indexOf(m[1]);
  return parseDate(`${MONTHS[mi]} ${m[2]}`, yearFor(mi, period));
}

// pages: array of arrays of line strings
export function parseTDStatement(pages, fileName = 'statement.pdf') {
  const lines = pages.flat();
  const all = lines.join('\n');
  const period = findPeriod(all);
  const dueDate = findDue(all);
  const summary = {};
  for (const line of lines) {
    for (const [key, re] of SUMMARY) {
      if (summary[key] != null || !re.test(line)) continue;
      if (TX_RE.test(line)) continue;
      const amts = line.match(/-?\$\s?-?[\d,]*\d\.\d{2}-?|-?[\d,]*\d\.\d{2}-?(?:\s?CR)?/g);
      if (amts) summary[key] = parseMoney(amts[amts.length - 1]);
    }
  }
  const txs = [];
  let inTable = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/TRANSACTION\s+DATE|ACTIVITY DESCRIPTION|DATE\s+DATE\s+DESCRIPTION/i.test(line)) inTable = true;
    const m = line.match(TX_RE);
    if (m) {
      const date = toISO(m[1], period);
      const post = m[2] ? toISO(m[2], period) : date;
      let amt = parseMoney(m[4]);
      if (date == null || amt == null) continue;
      const desc = m[3].replace(/\s{2,}/g, ' ').trim();
      if (/^(PREVIOUS|NEW) BALANCE|PAYMENT DUE|MINIMUM PAYMENT|STATEMENT DATE/i.test(desc)) continue;
      const tx = { date, postDate: post, desc, amount: amt };
      // foreign currency detail usually sits on the next line(s)
      for (let j = i + 1; j <= i + 2 && j < lines.length; j++) {
        const nl = lines[j];
        if (TX_RE.test(nl)) break;
        if (FX_RE.test(nl)) {
          const d = nl.match(FX_DETAIL), r = nl.match(RATE);
          if (d) {
            const cur = d[2] || d[3], amount = parseFloat((d[1] || d[4]).replace(/,/g, ''));
            if (cur && cur !== 'CAD') tx.fx = { amount, currency: cur, rate: r ? parseFloat(r[1]) : null };
          }
        }
      }
      txs.push(tx);
    } else if (inTable && txs.length && /^\s{0,3}[A-Z0-9#*&'./ -]{3,40}$/.test(line) && !/TOTAL|BALANCE|SUBTOTAL|PAGE \d|CONTINUED/i.test(line)) {
      // wrapped description line (no date, no amount) – ignore; keeps parser stable
    }
  }
  const parsedNet = round2(sum(txs, t => t.amount));
  const st = { id: `${period ? period.end : fileName}`, file: fileName, period, dueDate, ...summary, txCount: txs.length, parsedNet };
  st.check = reconcile(st, txs);
  return { statement: st, transactions: txs };
}

export function reconcile(st, txs) {
  if (st.prevBalance == null || st.newBalance == null) return { ok: null, reason: 'Balances not found on the statement' };
  const net = round2(sum(txs, t => t.amount));
  let diff = round2(st.prevBalance + net - st.newBalance);
  if (Math.abs(diff) <= 0.01) return { ok: true, diff: 0 };
  // interest / fees may be printed only in the summary, not as rows
  const hasInterestRow = txs.some(t => /INTEREST/i.test(t.desc));
  const hasFeeRow = txs.some(t => /\bFEE\b/i.test(t.desc));
  const extra = (hasInterestRow ? 0 : st.interest || 0) + (hasFeeRow ? 0 : st.fees || 0);
  const diff2 = round2(diff + extra);
  if (extra && Math.abs(diff2) <= 0.01) return { ok: true, diff: 0, addedFromSummary: round2(extra) };
  return { ok: false, diff, expected: round2(st.newBalance - st.prevBalance), parsed: net };
}

// Period length helper for UI
export function periodDays(st) { return st.period ? daysBetween(st.period.start, st.period.end) + 1 : null; }
