// Spending analysis over enriched transactions.
import { CAT, CATEGORIES } from './categorize.js';
import { monthKey, monthRange, daysInMonth, daysBetween, median, mad, groupBy, round2, sum, weekday, addDays, toDate } from './util.js';

export const isSpend = t => t.source === 'card' && (t.type === 'purchase' || t.type === 'refund');
export const otherShare = t => (t.other && t.other.share) || 0;
export const own = t => t.amount * (1 - otherShare(t));
export const forOthers = t => t.amount * otherShare(t);

export function coverage(txs) {
  const card = txs.filter(t => t.source === 'card');
  if (!card.length) return null;
  const dates = card.map(t => t.date).sort();
  const first = dates[0], last = dates[dates.length - 1];
  const months = monthRange(monthKey(first), monthKey(last));
  const info = months.map(m => {
    const dim = daysInMonth(m);
    const start = m === monthKey(first) ? +first.slice(8) : 1;
    const end = m === monthKey(last) ? +last.slice(8) : dim;
    return { month: m, days: end - start + 1, dim, full: end - start + 1 >= dim - 3 };
  });
  const span = daysBetween(first, last) + 1;
  return { first, last, months, info, span, years: span / 365.25 };
}

export function monthly(txs, cov) {
  if (!cov) return [];
  const spend = txs.filter(isSpend);
  const by = groupBy(spend, t => monthKey(t.date));
  return cov.info.map(({ month, full, days, dim }) => {
    const list = by.get(month) || [];
    const byCat = {};
    for (const t of list) byCat[t.category] = (byCat[t.category] || 0) + own(t);
    return {
      month, full, days, dim,
      own: round2(sum(list, own)),
      others: round2(sum(list, forOthers)),
      total: round2(sum(list, t => t.amount)),
      refunds: round2(-sum(list.filter(t => t.amount < 0), t => t.amount)),
      count: list.filter(t => t.amount > 0).length,
      byCat,
    };
  });
}

// Average per month, using only full months when there are any.
export function avgMonthly(months, f = m => m.own) {
  const full = months.filter(m => m.full);
  const use = full.length ? full : months;
  if (!use.length) return 0;
  if (full.length) return sum(use, f) / use.length;
  // only partial months: scale by days covered
  const days = sum(use, m => m.days);
  return days ? sum(use, f) / days * 30.44 : 0;
}

export function categoryTotals(txs, cov) {
  const spend = txs.filter(isSpend);
  const total = sum(spend, own);
  const by = groupBy(spend, t => t.category);
  const months = cov ? cov.span / 30.44 : 1;
  return [...by.entries()].map(([id, list]) => ({
    id, label: CAT[id]?.label || id,
    total: round2(sum(list, own)),
    count: list.filter(t => t.amount > 0).length,
    share: total ? sum(list, own) / total : 0,
    perMonth: sum(list, own) / Math.max(months, 1),
  })).filter(c => c.total > 0.005).sort((a, b) => b.total - a.total);
}

export function merchantTotals(txs) {
  const spend = txs.filter(isSpend);
  const by = groupBy(spend, t => t.merchant);
  return [...by.entries()].map(([merchant, list]) => {
    const pos = list.filter(t => t.amount > 0);
    return {
      merchant, category: list[0].category,
      total: round2(sum(list, own)), count: pos.length,
      avg: pos.length ? sum(pos, t => t.amount) / pos.length : 0,
      first: list[0].date, last: list[list.length - 1].date,
    };
  }).filter(m => m.total > 0.005);
}

export function smallPurchases(txs, cov, limit = 15) {
  const list = txs.filter(t => isSpend(t) && t.amount > 0 && t.amount < limit && t.category !== 'transit');
  const total = sum(list, own);
  const months = cov ? Math.max(cov.span / 30.44, 1) : 1;
  return { count: list.length, total: round2(total), perMonth: total / months, limit };
}

// Charges far above what's normal for their category (median + MAD, robust to one big month).
export function outliers(txs) {
  const spend = txs.filter(t => isSpend(t) && t.amount > 0);
  const out = [];
  for (const [cat, list] of groupBy(spend, t => t.category)) {
    if (list.length < 4) {
      for (const t of list) if (t.amount >= 250 && cat !== 'bills') out.push({ tx: t, typical: null, reason: 'Large one-off charge' });
      continue;
    }
    const amts = list.map(t => t.amount);
    const md = median(amts), dev = mad(amts) * 1.4826 || md * 0.25;
    const limit = Math.max(md + 3.5 * dev, md * 2.5, 30);
    for (const t of list) if (t.amount > limit) out.push({ tx: t, typical: md, times: t.amount / md, reason: `${(t.amount / md).toFixed(1)}× your typical ${CAT[cat]?.label.toLowerCase() || cat} charge` });
  }
  return out.sort((a, b) => b.tx.amount - a.tx.amount);
}

export function spikeMonths(months) {
  const full = months.filter(m => m.full);
  if (full.length < 3) return [];
  const md = median(full.map(m => m.own));
  const cats = Object.keys(Object.assign({}, ...full.map(m => m.byCat)));
  const catMed = Object.fromEntries(cats.map(c => [c, median(full.map(m => m.byCat[c] || 0))]));
  return full.filter(m => m.own > md * 1.25 && m.own - md > 100).map(m => {
    const drivers = cats.map(c => ({ id: c, extra: (m.byCat[c] || 0) - catMed[c] })).filter(d => d.extra > 20).sort((a, b) => b.extra - a.extra).slice(0, 2);
    return { month: m.month, own: m.own, typical: md, extra: m.own - md, drivers };
  }).sort((a, b) => b.extra - a.extra);
}

export function newMerchants(txs, cov) {
  if (!cov || cov.months.length < 3) return [];
  const spend = txs.filter(t => isSpend(t) && t.amount > 0);
  const firstSeen = new Map();
  for (const t of spend) if (!firstSeen.has(t.merchant) || t.date < firstSeen.get(t.merchant).date) firstSeen.set(t.merchant, t);
  const cutoff = addDays(cov.last, -35);
  return [...firstSeen.values()].filter(t => t.date >= cutoff).map(t => {
    const all = spend.filter(x => x.merchant === t.merchant);
    return { merchant: t.merchant, first: t.date, count: all.length, total: round2(sum(all, x => x.amount)), category: t.category };
  }).sort((a, b) => b.total - a.total);
}

export function duplicates(txs) {
  const spend = txs.filter(t => isSpend(t) && t.amount >= 5 && t.category !== 'transit');
  const refunds = txs.filter(t => t.source === 'card' && t.type === 'refund');
  const out = [];
  for (const [, list] of groupBy(spend, t => `${t.merchant}|${t.amount.toFixed(2)}`)) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.date.localeCompare(b.date));
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i];
      if (daysBetween(a.date, b.date) <= 2) {
        const refunded = refunds.some(r => r.merchant === a.merchant && Math.abs(r.amount + a.amount) < 0.01 && daysBetween(a.date, r.date) >= 0 && daysBetween(a.date, r.date) <= 45);
        if (!refunded) out.push({ a, b, amount: a.amount, merchant: a.merchant });
      }
    }
  }
  return out;
}

const CADENCES = [
  { id: 'weekly', days: 7, lo: 5, hi: 9, min: 4 },
  { id: 'every 2 weeks', days: 14, lo: 12, hi: 16, min: 3 },
  { id: 'monthly', days: 30.44, lo: 25, hi: 36, min: 2 },
  { id: 'every 3 months', days: 91, lo: 80, hi: 100, min: 2 },
  { id: 'yearly', days: 365, lo: 340, hi: 390, min: 2 },
];
const SUB_CATS = new Set(['streaming', 'subscriptions', 'bills', 'fitness']);

export function recurring(txs, cov) {
  const spend = txs.filter(t => t.source === 'card' && t.type === 'purchase' && t.amount > 0);
  const end = cov ? cov.last : null;
  const out = [];
  for (const [merchant, list] of groupBy(spend, t => t.merchant)) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.date.localeCompare(b.date));
    // collapse same-day duplicates
    const pts = list.filter((t, i) => i === 0 || t.date !== list[i - 1].date);
    if (pts.length < 2) continue;
    const gaps = pts.slice(1).map((t, i) => daysBetween(pts[i].date, t.date));
    const g = median(gaps);
    const cad = CADENCES.find(c => g >= c.lo && g <= c.hi);
    if (!cad || pts.length < cad.min) continue;
    const regular = gaps.filter(x => x >= cad.lo * 0.8 && x <= cad.hi * 1.2).length / gaps.length;
    if (regular < 0.7) continue;
    const amts = pts.map(t => t.amount);
    const mdAmt = median(amts);
    const steady = amts.filter(a => Math.abs(a - mdAmt) / mdAmt <= 0.25).length / amts.length;
    const subCat = SUB_CATS.has(list[0].category) || list[0].flags?.recurring;
    if (!subCat && (steady < 0.8 || pts.length < Math.max(cad.min, 3))) continue;
    if (!subCat && ['groceries', 'dining', 'delivery', 'gas', 'transit', 'rideshare'].includes(list[0].category)) continue;
    const lastAmt = amts[amts.length - 1];
    // latest price change: walk back to the last charge at a different price
    let k = amts.length - 1;
    while (k > 0 && Math.abs(amts[k - 1] - lastAmt) < 0.01) k--;
    const before = k > 0 ? amts[k - 1] : null;
    const increase = before != null && lastAmt > before * 1.02 && lastAmt - before >= 0.5 && (subCat || steady >= 0.8) ? { from: before, to: lastAmt, since: pts[k].date } : null;
    const last = pts[pts.length - 1].date;
    const since = end ? daysBetween(last, end) : 0;
    const active = since <= cad.days * 1.6 + 3;
    out.push({
      merchant, category: list[0].category, cadence: cad.id, cadenceDays: cad.days,
      count: pts.length, amount: lastAmt, typical: mdAmt,
      yearly: round2(lastAmt * 365 / cad.days), first: pts[0].date, last, active, increase,
      ids: list.map(t => t.id),
    });
  }
  return out.sort((a, b) => (b.active - a.active) || b.yearly - a.yearly);
}

export function forecast(months, recur) {
  const full = months.filter(m => m.full);
  if (!full.length) return null;
  const last3 = full.slice(-3);
  const next = sum(last3, m => m.own) / last3.length;
  const sd = Math.sqrt(sum(last3, m => (m.own - next) ** 2) / last3.length);
  const latest = months[months.length - 1];
  const [y, mo] = latest.month.split('-').map(Number);
  const ytd = sum(months.filter(m => m.month.startsWith(String(y))), m => m.own);
  // rest of the latest month (if partial) + the months left in the year, at the recent pace
  const restOfLatest = latest.full ? 0 : next * (1 - latest.days / latest.dim);
  const yearEnd = ytd + restOfLatest + (12 - mo) * next;
  // simple trend: slope of last up-to-6 full months
  const tr = full.slice(-6);
  let slope = 0;
  if (tr.length >= 3) {
    const n = tr.length, xm = (n - 1) / 2, ym = sum(tr, m => m.own) / n;
    let num = 0, den = 0;
    tr.forEach((m, i) => { num += (i - xm) * (m.own - ym); den += (i - xm) ** 2; });
    slope = den ? num / den : 0;
  }
  const recurringMonthly = sum((recur || []).filter(r => r.active), r => r.yearly / 12);
  const nextMonthKey = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
  return { next: round2(next), low: round2(Math.max(0, next - sd)), high: round2(next + sd), year: y, ytd: round2(ytd), yearEnd: round2(yearEnd), runRate: round2(next * 12), slope: round2(slope), recurringMonthly: round2(recurringMonthly), nextMonthKey };
}

// Terms: default university terms; labels editable in settings.
export function defaultTerms(cov) {
  if (!cov) return [];
  const out = [];
  const [fy] = cov.first.split('-').map(Number);
  const [ly] = cov.last.split('-').map(Number);
  for (let y = fy; y <= ly; y++) {
    out.push({ id: `${y}-W`, label: `Winter ${y}`, start: `${y}-01`, end: `${y}-04`, kind: 'school' });
    out.push({ id: `${y}-S`, label: `Summer ${y}`, start: `${y}-05`, end: `${y}-08`, kind: 'summer' });
    out.push({ id: `${y}-F`, label: `Fall ${y}`, start: `${y}-09`, end: `${y}-12`, kind: 'school' });
  }
  return out.filter(t => t.end >= cov.months[0] && t.start <= cov.months[cov.months.length - 1]);
}

export function termCompare(months, terms) {
  return terms.map(t => {
    const ms = months.filter(m => m.month >= t.start && m.month <= t.end);
    if (!ms.length) return null;
    const avg = avgMonthly(ms);
    const cats = {};
    const full = ms.filter(m => m.full).length ? ms.filter(m => m.full) : ms;
    for (const m of full) for (const [c, v] of Object.entries(m.byCat)) cats[c] = (cats[c] || 0) + v / full.length;
    return { ...t, months: ms.length, fullMonths: ms.filter(m => m.full).length, avg: round2(avg), cats };
  }).filter(Boolean);
}

export function calendar(txs) {
  const spend = txs.filter(t => isSpend(t));
  const days = {};
  for (const t of spend) days[t.date] = (days[t.date] || 0) + own(t);
  const dow = Array.from({ length: 7 }, () => ({ total: 0, byCat: {} }));
  const dayCount = Array(7).fill(0);
  const dates = Object.keys(days).sort();
  if (dates.length) {
    for (let d = dates[0]; d <= dates[dates.length - 1]; d = addDays(d, 1)) dayCount[weekday(d)]++;
  }
  for (const t of spend) {
    const w = weekday(t.date);
    dow[w].total += own(t);
    dow[w].byCat[t.category] = (dow[w].byCat[t.category] || 0) + own(t);
  }
  return { days, dow: dow.map((d, i) => ({ day: i, avg: dayCount[i] ? d.total / dayCount[i] : 0, byCat: Object.fromEntries(Object.entries(d.byCat).map(([k, v]) => [k, dayCount[i] ? v / dayCount[i] : 0])), n: dayCount[i] })) };
}

// "Did you make this?": merchants worth a second look.
export function reviewList(txs, reviewed = {}) {
  const spend = txs.filter(t => isSpend(t) && t.amount > 0);
  const byM = groupBy(spend, t => t.merchant);
  const out = [];
  for (const [merchant, list] of byM) {
    if (reviewed[merchant]) continue;
    const t = list[list.length - 1];
    const reasons = [];
    if (list.length === 1 && (t.unknown || t.category === 'other')) reasons.push('Seen once, not a merchant I recognize');
    if (list.some(x => x.amount <= 2 && x.category !== 'transit' && x.category !== 'dining')) reasons.push('Tiny charge — sometimes a card test');
    if (list.some(x => x.foreign) && t.unknown) reasons.push('Foreign charge');
    if (reasons.length) out.push({ merchant, count: list.length, total: round2(sum(list, x => x.amount)), last: t.date, desc: t.desc, reasons, category: t.category });
  }
  return out.sort((a, b) => b.total - a.total).slice(0, 40);
}

export function interestFees(txs) {
  const card = txs.filter(t => t.source === 'card');
  const interest = sum(card.filter(t => t.type === 'interest' || t.type === 'interest-adj'), t => t.amount);
  const fees = sum(card.filter(t => t.type === 'fee' || t.type === 'fee-rebate'), t => t.amount);
  const cashAdv = sum(card.filter(t => t.type === 'cashadv'), t => t.amount);
  const months = groupBy(card.filter(t => t.type === 'interest'), t => monthKey(t.date));
  return { interest: round2(interest), fees: round2(fees), cashAdv: round2(cashAdv), interestMonths: [...months.keys()].sort() };
}

export const FX_RATE = 0.025;
export function fxSummary(txs) {
  const list = txs.filter(t => isSpend(t) && t.foreign && t.amount > 0);
  const total = sum(list, t => t.amount);
  return { count: list.length, total: round2(total), fees: round2(total * FX_RATE / (1 + FX_RATE)), list };
}

// Credit health from PDF statements (best) or the CSV balance column (fallback).
export function creditHealth(statements, txs) {
  const sts = [...statements].filter(s => s.period).sort((a, b) => a.period.end.localeCompare(b.period.end));
  const rows = sts.map((s, i) => {
    const next = sts[i + 1];
    const util = s.creditLimit ? s.newBalance / s.creditLimit : null;
    let paid = null, status = 'unknown';
    if (next && next.payments != null) {
      paid = Math.abs(next.payments);
      if (s.newBalance <= 0.01) status = 'nothing due';
      else if (paid >= s.newBalance - 0.01) status = 'paid in full';
      else if (s.minPayment != null && paid <= s.minPayment * 1.05 + 1) status = 'minimum only';
      else status = 'partly paid';
    } else {
      // look at card payments after the statement end in transactions
      const after = txs.filter(t => t.source === 'card' && t.type === 'payment' && t.date > s.period.end && (!s.dueDate || t.date <= addDays(s.dueDate, 3)));
      if (after.length) {
        paid = -sum(after, t => t.amount);
        status = paid >= s.newBalance - 0.01 ? 'paid in full' : s.minPayment != null && paid <= s.minPayment * 1.05 + 1 ? 'minimum only' : 'partly paid';
      } else if (s.newBalance <= 0.01) status = 'nothing due';
    }
    return { id: s.id, end: s.period.end, due: s.dueDate, balance: s.newBalance, limit: s.creditLimit, util, min: s.minPayment, paid, status, interest: s.interest || 0 };
  });
  if (rows.length) return { source: 'statements', rows };
  // CSV fallback: month-end balance from the balance column
  const card = txs.filter(t => t.source === 'card' && t.balance != null).sort((a, b) => a.date.localeCompare(b.date));
  if (!card.length) return { source: 'none', rows: [] };
  const byM = groupBy(card, t => monthKey(t.date));
  const out = [...byM.entries()].map(([m, list]) => {
    const pays = -sum(txs.filter(t => t.source === 'card' && t.type === 'payment' && monthKey(t.date) === m), t => t.amount);
    return { id: m, end: list[list.length - 1].date, balance: list[list.length - 1].balance, peak: Math.max(...list.map(t => t.balance)), paid: round2(pays), status: 'from CSV' };
  });
  return { source: 'csv', rows: out };
}

// Chequing: debit spending, card payments, income, e-transfers.
export function chequingSummary(txs, cov) {
  const cq = txs.filter(t => t.source === 'chequing');
  if (!cq.length) return null;
  const months = monthRange(monthKey(cq.map(t => t.date).sort()[0]), monthKey(cq.map(t => t.date).sort().slice(-1)[0]));
  const by = groupBy(cq, t => monthKey(t.date));
  const rows = months.map(m => {
    const l = by.get(m) || [];
    const s = type => round2(sum(l.filter(t => t.type === type), t => t.amount));
    return { month: m, debit: round2(s('purchase') + s('cash')), cardPayments: s('card-payment'), income: -s('income'), etIn: -s('etransfer-in'), etOut: s('etransfer-out'), fees: s('fee') };
  });
  return { months: rows, etransfersIn: cq.filter(t => t.type === 'etransfer-in') };
}

// Spending that moved from debit to card vs real increases.
export function shiftCheck(cardMonths, cheq) {
  if (!cheq) return null;
  const map = Object.fromEntries(cheq.months.map(m => [m.month, m]));
  const both = cardMonths.filter(m => m.full && map[m.month]).map(m => ({ month: m.month, card: m.own, debit: map[m.month].debit, total: m.own + map[m.month].debit }));
  if (both.length < 3) return { rows: both, verdict: null };
  const half = Math.floor(both.length / 2);
  const a = both.slice(0, half), b = both.slice(half);
  const avg = (arr, k) => sum(arr, x => x[k]) / arr.length;
  const dCard = avg(b, 'card') - avg(a, 'card'), dDebit = avg(b, 'debit') - avg(a, 'debit'), dTotal = avg(b, 'total') - avg(a, 'total');
  let verdict;
  if (dCard > 50 && dDebit < -dCard * 0.5 && Math.abs(dTotal) < dCard * 0.6) verdict = 'shifted';
  else if (dTotal > 50) verdict = 'increased';
  else if (dTotal < -50) verdict = 'decreased';
  else verdict = 'flat';
  return { rows: both, dCard: round2(dCard), dDebit: round2(dDebit), dTotal: round2(dTotal), verdict };
}

// Match e-transfers in to purchases bought for someone else.
export function matchReimbursements(txs, cheq) {
  if (!cheq) return [];
  const owed = txs.filter(t => isSpend(t) && t.other && !t.paidBack && t.amount > 0);
  const used = new Set();
  const out = [];
  for (const et of cheq.etransfersIn) {
    const amt = -et.amount;
    let best = null;
    for (const t of owed) {
      if (used.has(t.id)) continue;
      const due = t.amount * t.other.share;
      const d = daysBetween(t.date, et.date);
      if (d < -2 || d > 45) continue;
      if (Math.abs(due - amt) <= Math.max(1, due * 0.02)) { if (!best || d < best.d) best = { t, d }; }
    }
    if (best) { used.add(best.t.id); out.push({ etransfer: et, tx: best.t, amount: amt }); }
  }
  return out;
}

export function forOthersSummary(txs) {
  const list = txs.filter(t => isSpend(t) && t.other);
  const people = groupBy(list, t => t.other.person || 'Someone');
  return [...people.entries()].map(([person, l]) => {
    const total = sum(l, forOthers);
    const owed = sum(l.filter(t => !t.paidBack), forOthers);
    const byMonth = {};
    for (const t of l) byMonth[monthKey(t.date)] = (byMonth[monthKey(t.date)] || 0) + forOthers(t);
    return { person, total: round2(total), owed: round2(owed), count: l.length, byMonth };
  }).sort((a, b) => b.total - a.total);
}

export function budgetStatus(months, budgets) {
  const ids = Object.keys(budgets || {}).filter(k => budgets[k] > 0);
  if (!ids.length) return null;
  const rows = months.map(m => {
    const cats = ids.map(id => ({ id, spent: round2(m.byCat[id] || 0), budget: budgets[id] }));
    return { month: m.month, full: m.full, days: m.days, dim: m.dim, cats };
  });
  const latest = rows[rows.length - 1];
  const pace = latest ? latest.cats.map(c => ({ ...c, expected: c.budget * (latest.full ? 1 : latest.days / latest.dim), projected: latest.full ? c.spent : c.spent / Math.max(latest.days, 1) * latest.dim })) : [];
  return { ids, rows, latest, pace };
}

// Plain-language ways to spend less, ranked by yearly savings.
export function suggestions(a) {
  const out = [];
  const yr = 12;
  const cat = id => a.categories.find(c => c.id === id);
  if (a.interestFees.interest > 0) {
    const perYear = a.interestFees.interest / Math.max(a.cov.years, 1 / 12);
    out.push({ id: 'interest', tone: 'warn', savings: perYear, title: `You paid ${fmtS(a.interestFees.interest)} in interest`, body: `Interest showed up in ${a.interestFees.interestMonths.length} month${a.interestFees.interestMonths.length === 1 ? '' : 's'}. Paying the full statement balance by the due date every month stops it completely — at 21.99% it costs more than any card earns back.` });
  }
  if (a.interestFees.fees > 0) out.push({ id: 'fees', tone: 'warn', savings: a.interestFees.fees / Math.max(a.cov.years, 1 / 12), title: `${fmtS(a.interestFees.fees)} in card fees`, body: 'Late, over-limit or cash-advance fees. Autopay for at least the minimum and a balance alert below your limit prevent most of them.' });
  const del = cat('delivery');
  if (del && del.perMonth > 40) out.push({ id: 'delivery', savings: del.perMonth * yr / 2, title: `Delivery averages ${fmtS(del.perMonth)} a month`, body: `${del.count} orders so far. Delivery apps add fees and menu markups, so halving it saves about ${fmtS(del.perMonth * yr / 2)} a year — more if those meals become groceries.`, cat: 'delivery' });
  const din = cat('dining');
  if (din && din.perMonth > 120) out.push({ id: 'dining', savings: din.perMonth * yr * 0.25, title: `Restaurants & coffee: ${fmtS(din.perMonth)} a month`, body: `That's ${din.count} visits. Cutting a quarter of it saves about ${fmtS(din.perMonth * yr * 0.25)} a year.`, cat: 'dining' });
  const activeSubs = a.recurring.filter(r => r.active && ['streaming', 'subscriptions'].includes(r.category));
  if (activeSubs.length) {
    const yearly = sum(activeSubs, r => r.yearly);
    const video = activeSubs.filter(r => /NETFLIX|DISNEY|CRAVE|PRIME|APPLE ?TV|PARAMOUNT|HBO|YOUTUBE|DAZN|CRUNCHY/i.test(r.merchant));
    out.push({ id: 'subs', savings: video.length >= 2 ? Math.min(...video.map(v => v.yearly)) : yearly * 0.2, title: `${activeSubs.length} streaming and app subscriptions cost ${fmtS(yearly)} a year`, body: video.length >= 2 ? `You pay for ${video.length} video services (${video.map(v => v.merchant).join(', ')}). Rotating them — one at a time — saves at least ${fmtS(Math.min(...video.map(v => v.yearly)))} a year.` : 'Check the Subscriptions tab for any you no longer use; cancelling one in five saves about ' + fmtS(yearly * 0.2) + ' a year.' });
  }
  const inc = a.recurring.filter(r => r.active && r.increase);
  if (inc.length) out.push({ id: 'increases', savings: sum(inc, r => (r.increase.to - r.increase.from) * 365 / r.cadenceDays), title: `${inc.length} subscription${inc.length > 1 ? 's' : ''} went up in price`, body: inc.map(r => `${r.merchant}: ${fmtS(r.increase.from, true)} → ${fmtS(r.increase.to, true)}`).join(' · ') });
  if (a.small.perMonth > 60) out.push({ id: 'small', savings: a.small.perMonth * yr * 0.3, title: `Purchases under $${a.small.limit} add up to ${fmtS(a.small.perMonth)} a month`, body: `${a.small.count} small charges. Small buys are easy to miss; trimming a third saves about ${fmtS(a.small.perMonth * yr * 0.3)} a year.` });
  if (a.fx.fees > 5) out.push({ id: 'fx', savings: a.fx.fees / Math.max(a.cov.years, 1 / 12), title: `About ${fmtS(a.fx.fees)} lost to foreign exchange fees`, body: `${fmtS(a.fx.total)} in foreign-currency purchases at TD's 2.5% fee. A card with no FX fee (Wealthsimple, for example) avoids it — see the Cards tab.` });
  if (a.spikes.length) {
    const s = a.spikes[0];
    out.push({ id: 'spike', savings: 0, title: `${monthName(s.month)} ran ${fmtS(s.extra)} over your usual month`, body: s.drivers.length ? `Mostly ${s.drivers.map(d => CAT[d.id]?.label.toLowerCase()).join(' and ')}. One-off months are normal; if this repeats, it's worth a budget for that category.` : 'One-off months are normal; worth checking the Review tab.' });
  }
  if (a.dups.length) out.push({ id: 'dups', tone: 'warn', once: true, savings: sum(a.dups, d => d.amount), title: `${a.dups.length} possible double charge${a.dups.length > 1 ? 's' : ''}`, body: a.dups.slice(0, 3).map(d => `${d.merchant} ${fmtS(d.amount, true)} ${d.a.date === d.b.date ? `twice on ${dayName(d.a.date)}` : `on ${dayName(d.a.date)} and ${dayName(d.b.date)}`}`).join(' · ') + '. If you only bought once, call TD to dispute it.' });
  return out.sort((x, y) => (y.tone === 'warn') - (x.tone === 'warn') || y.savings - x.savings);
}

function dayName(d) { const [y, mo, da] = d.split('-').map(Number); return new Date(Date.UTC(y, mo - 1, da)).toLocaleString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }); }
function fmtS(v, cents = false) { return '$' + Math.abs(v).toLocaleString('en-CA', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 }); }
function monthName(k) { const [y, m] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-CA', { month: 'long', timeZone: 'UTC' }) + ' ' + y; }

export function analyze(txs, statements, settings = {}) {
  const cov = coverage(txs);
  const months = monthly(txs, cov);
  const categories = categoryTotals(txs, cov);
  const recur = recurring(txs, cov);
  const a = {
    cov, months, categories,
    avg: avgMonthly(months),
    avgTotal: avgMonthly(months, m => m.total),
    merchants: merchantTotals(txs),
    small: smallPurchases(txs, cov),
    outliers: outliers(txs),
    spikes: spikeMonths(months),
    newMerchants: newMerchants(txs, cov),
    dups: duplicates(txs),
    recurring: recur,
    forecast: forecast(months, recur),
    calendar: calendar(txs),
    review: reviewList(txs, settings.reviewed),
    interestFees: interestFees(txs),
    fx: fxSummary(txs),
    credit: creditHealth(statements, txs),
    others: forOthersSummary(txs),
  };
  a.terms = termCompare(months, settings.terms && settings.terms.length ? settings.terms : defaultTerms(cov));
  a.cheq = chequingSummary(txs, cov);
  a.shift = shiftCheck(months, a.cheq);
  a.matches = matchReimbursements(txs, a.cheq);
  a.budget = budgetStatus(months, settings.budgets);
  a.suggestions = cov ? suggestions(a) : [];
  return a;
}

export { CATEGORIES };
