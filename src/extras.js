// Exports: personal-cpi basket weights, transactions CSV, and a one-page printable summary.
import { CATEGORIES, CAT, CPI_COMPONENTS } from './categorize.js';
import { isSpend, own } from './analyze.js';
import { KEY_LABEL } from './cards.js';
import { esc, fmt, monthLabel, round2, sum } from './util.js';

export function cpiBasket(txs, cov) {
  const spend = txs.filter(isSpend);
  const byComp = {}, byCat = {};
  for (const t of spend) {
    const c = CAT[t.category]?.cpi || 'other';
    byComp[c] = (byComp[c] || 0) + own(t);
    byCat[t.category] = (byCat[t.category] || 0) + own(t);
  }
  const mapped = CPI_COMPONENTS.map(c => ({ ...c, amount: round2(byComp[c.id] || 0) }));
  const mappedTotal = sum(mapped, c => c.amount);
  const components = mapped.map(c => ({ id: c.id, statcan_component: c.name, statcan_major: c.major, amount_cad: c.amount, weight: mappedTotal ? +(c.amount / mappedTotal).toFixed(6) : 0 }));
  const categories = CATEGORIES.filter(c => byCat[c.id]).map(c => ({ id: c.id, label: c.label, cpi_component: c.cpi, amount_cad: round2(byCat[c.id]) }));
  return {
    schema: 'personal-cpi-basket/1',
    generated: new Date().toISOString(),
    period: cov ? { start: cov.first, end: cov.last, days: cov.span } : null,
    basis: 'Your own credit card spending (purchases minus refunds, excluding amounts tagged as bought for someone else). Shelter is not on the card, so weights cover card-paid spending only.',
    unmapped_cad: round2(byComp.other || 0),
    components,
    categories,
  };
}

export function cpiCSV(b) {
  const rows = [['statcan_component', 'statcan_major', 'weight', 'amount_cad'], ...b.components.map(c => [c.statcan_component, c.statcan_major, c.weight, c.amount_cad])];
  return rows.map(r => r.map(csvCell).join(',')).join('\n') + '\n';
}

function csvCell(v) { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }

export function transactionsCSV(txs) {
  const head = ['date', 'source', 'description', 'merchant', 'type', 'category', 'amount', 'own_amount', 'for_person', 'paid_back', 'foreign', 'recurring'];
  const rows = txs.map(t => [t.date, t.source, t.desc, t.merchant, t.type, CAT[t.category]?.label || t.category, t.amount.toFixed(2), isSpend(t) ? own(t).toFixed(2) : '', t.other?.person || '', t.other ? (t.paidBack ? 'yes' : 'no') : '', t.foreign ? 'yes' : '', t.recurring ? 'yes' : '']);
  return [head, ...rows].map(r => r.map(csvCell).join(',')).join('\n') + '\n';
}

// Standalone HTML report: open it, then print or save as PDF from the browser.
export function reportHTML(a, cmp, v) {
  const months = a.months;
  const max = Math.max(...months.map(m => m.own + m.others), 1);
  const bars = months.map(m => `<div class="r"><span>${esc(monthLabel(m.month))}${m.full ? '' : '*'}</span><i style="width:${(m.own / max * 100).toFixed(1)}%"></i><b>${fmt(m.own)}</b></div>`).join('');
  const cats = a.categories.slice(0, 8).map(c => `<div class="r"><span>${esc(c.label)}</span><i style="width:${(c.share * 100 / a.categories[0].share).toFixed(1)}%"></i><b>${fmt(c.perMonth)}/mo</b></div>`).join('');
  const sug = a.suggestions.slice(0, 6).map(s => `<li><strong>${esc(s.title)}.</strong> ${esc(s.body)}</li>`).join('');
  const subs = a.recurring.filter(r => r.active).slice(0, 10).map(r => `<tr><td>${esc(r.merchant)}</td><td>${esc(r.cadence)}</td><td>${fmt(r.amount, { cents: true })}</td><td>${fmt(r.yearly)}</td></tr>`).join('');
  const cards = cmp.rows.slice(0, 6).map(r => `<tr><td>${esc(r.card.name)}</td><td>${fmt(r.net)}</td><td>${fmt(r.vsTD, { sign: true })}</td><td>${esc(r.elig.label)}</td></tr>`).join('');
  const pick = v.pick;
  const headline = v.switch && pick ? `Switching to the ${pick.card.name} would earn about ${fmt(v.gain)} more a year than your TD card.` : 'Your TD Cash Back Visa is close to the best option for your spending right now.';
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Credit card summary</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#14110f;max-width:760px;margin:24px auto;padding:0 20px}h1{font-size:26px;margin:0 0 4px}h2{font-size:15px;margin:22px 0 8px;border-top:2px solid #14110f;padding-top:8px}
.big{display:flex;gap:28px;flex-wrap:wrap;margin:14px 0}.big div b{display:block;font-size:24px}.muted{color:#5b5b5b}.r{display:grid;grid-template-columns:120px 1fr 80px;gap:8px;align-items:center;margin:3px 0}.r i{display:block;height:10px;background:#1d63c4;border-radius:0 3px 3px 0}.r b{text-align:right;font-weight:600}
table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:4px 6px;border-bottom:1px solid #ddd}ul{padding-left:18px}li{margin:4px 0}@media print{body{margin:0}h2{break-after:avoid}}</style></head><body>
<h1>Where your credit card money goes</h1><div class="muted">${esc(a.cov.first)} to ${esc(a.cov.last)} · TD Cash Back Visa · made with the credit card spending analyzer</div>
<div class="big"><div><span class="muted">Average month (yours)</span><b>${fmt(a.avg)}</b></div><div><span class="muted">Bought for others</span><b>${fmt(sum(a.others, o => o.total))}</b></div><div><span class="muted">Interest &amp; fees</span><b>${fmt(a.interestFees.interest + a.interestFees.fees)}</b></div><div><span class="muted">Subscriptions a year</span><b>${fmt(sum(a.recurring.filter(r => r.active), r => r.yearly))}</b></div></div>
<h2>Card verdict</h2><p>${esc(headline)}</p>
<table><tr><th>Card</th><th>Net $/yr</th><th>vs TD</th><th>Eligibility</th></tr>${cards}</table>
<h2>Spending by month</h2>${bars}<p class="muted">* partial month</p>
<h2>Top categories</h2>${cats}
<h2>Ways to spend less</h2><ul>${sug}</ul>
<h2>Subscriptions</h2><table><tr><th>Merchant</th><th>Billed</th><th>Amount</th><th>A year</th></tr>${subs}</table>
<p class="muted">Card terms checked ${esc('2026-12-16')}; rewards are estimates from your own transactions. Points valued at ${cmp.settings.pointMode === 'travel' ? 'travel' : 'cash'} value.</p>
</body></html>`;
}

export { KEY_LABEL };
