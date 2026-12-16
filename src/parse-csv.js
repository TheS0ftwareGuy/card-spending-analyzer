// CSV readers: TD EasyWeb exports (credit card and chequing, no header row) and any other CSV with headers.
import { parseMoney, parseDate } from './util.js';

export function splitCSV(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  const s = String(text).replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(x => x.trim() !== '')) rows.push(row.map(x => x.trim()));
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some(x => x.trim() !== '')) rows.push(row.map(x => x.trim()));
  return rows;
}

const CHEQUING_HINT = /E-?TRANSFER|E-?TFR|ETFR|\bATM\b|\bABM\b|PAYROLL|DIRECT DEP|TFR-TO|TFR-FR|MONTHLY ACCOUNT FEE|\bPOS\b|\bIDP\b|INTERAC|VISA DEBIT|TD VISA|SEND E|CHQ|CHEQUE|OVERDRAFT/i;
const CARD_HINT = /PAYMENT - THANK YOU|PAYMENT THANK YOU|PAYMENT RECEIVED|CASH BACK|PURCHASE INTEREST|ANNUAL FEE/i;

// TD format: date, description, debit, credit, balance (balance optional)
function isTDRow(r) {
  return r.length >= 4 && parseDate(r[0]) && (r[2] === '' || parseMoney(r[2]) != null) && (r[3] === '' || parseMoney(r[3]) != null) && (r[2] !== '' || r[3] !== '');
}

export function detectCSV(text, fileName = '') {
  const rows = splitCSV(text);
  if (!rows.length) return { kind: 'empty', rows };
  const tdRows = rows.filter(isTDRow);
  if (tdRows.length >= Math.max(1, rows.length * 0.8)) {
    const descs = tdRows.map(r => r[1]).join('\n');
    const cheq = (descs.match(new RegExp(CHEQUING_HINT.source, 'gi')) || []).length;
    const card = (descs.match(new RegExp(CARD_HINT.source, 'gi')) || []).length;
    const nameHint = /cheq|chq|chequing|checking|everyday|unlimited|savings/i.test(fileName) ? 'chequing' : /visa|card|credit|mc|master/i.test(fileName) ? 'card' : null;
    const source = nameHint || (cheq > card ? 'chequing' : 'card');
    return { kind: 'td', source, rows: tdRows };
  }
  return { kind: 'generic', rows, mapping: guessMapping(rows[0]) };
}

export function parseTDRows(rows, source) {
  return rows.map(r => {
    const debit = parseMoney(r[2]) || 0, credit = parseMoney(r[3]) || 0;
    const balance = r[4] != null && r[4] !== '' ? parseMoney(r[4]) : null;
    // card: debit = charge (+), credit = payment/refund (-). chequing: debit = money out (+), credit = money in (-)
    return { date: parseDate(r[0]), desc: r[1], amount: Math.round((debit - credit) * 100) / 100, balance, source };
  }).filter(t => t.date && t.amount !== 0);
}

const H = {
  date: /^(transaction ?date|trans\.? ?date|date|posted ?date|posting ?date|date of transaction)$/i,
  desc: /^(description|merchant|payee|name|details|memo|transaction|narrative|activity description|merchant name)$/i,
  amount: /^(amount|amount \(cad\)|cad amount|transaction amount|net amount)$/i,
  debit: /^(debit|debits|withdrawal|withdrawals|charges?|money out|purchases?)$/i,
  credit: /^(credit|credits|deposit|deposits|payments?|money in)$/i,
  category: /^(category|type)$/i,
};
export function guessMapping(header) {
  const m = {};
  header.forEach((h, i) => { for (const k of Object.keys(H)) if (m[k] == null && H[k].test(h.trim())) m[k] = i; });
  return m;
}

export function parseGeneric(rows, mapping, { flip = null, source = 'card' } = {}) {
  const body = rows.slice(1);
  const out = [];
  for (const r of body) {
    const date = parseDate(r[mapping.date]);
    if (!date) continue;
    let amount;
    if (mapping.amount != null) amount = parseMoney(r[mapping.amount]);
    else amount = (parseMoney(r[mapping.debit]) || 0) - (parseMoney(r[mapping.credit]) || 0);
    if (amount == null || amount === 0) continue;
    out.push({ date, desc: r[mapping.desc] ?? '', amount, source });
  }
  // Sign convention: make charges positive. Payments, if present, should be negative.
  let doFlip = flip;
  if (doFlip == null && mapping.amount != null) {
    const pays = out.filter(t => /PAYMENT|THANK YOU|PAIEMENT/i.test(t.desc));
    if (pays.length) doFlip = pays.filter(t => t.amount > 0).length > pays.length / 2;
    else doFlip = out.filter(t => t.amount < 0).length > out.length / 2;
  }
  if (doFlip) out.forEach(t => { t.amount = -t.amount; });
  return { transactions: out, flipped: !!doFlip };
}
