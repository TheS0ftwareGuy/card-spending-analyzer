// Short, specific facts about your spending for the overview's insight strip.
import { isSpend, own } from './analyze.js';
import { groupBy, sum, addDays, weekday, MONTH_NAMES } from './util.js';

const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const d2 = d => { const [y, m, da] = d.split('-').map(Number); return `${MONTH_NAMES[m - 1].slice(0, 3)} ${da}, ${y}`; };
const money = (v, c) => '$' + Math.abs(v).toLocaleString('en-CA', { minimumFractionDigits: c ? 2 : 0, maximumFractionDigits: c ? 2 : 0 });

export function insights(txs, a) {
  const out = [];
  if (!a.cov) return out;
  const spend = txs.filter(t => isSpend(t) && t.amount > 0);
  const byM = groupBy(spend, t => t.merchant);
  // most visited merchant
  const top = [...byM.entries()].sort((x, y) => y[1].length - x[1].length)[0];
  if (top && top[1].length >= 5) out.push({ big: `${top[1].length}×`, title: `${top[0]} visits`, body: `${money(sum(top[1], own))} in total, about ${money(sum(top[1], t => t.amount) / top[1].length, true)} a visit.`, cat: top[1][0].category });
  // biggest single purchase
  const big = [...spend].sort((x, y) => own(y) - own(x))[0];
  if (big) out.push({ big: money(own(big), true), title: 'Biggest purchase', body: `${big.merchant} on ${d2(big.date)}.`, cat: big.category });
  // priciest weekday
  const dow = a.calendar.dow.map(d => d.avg);
  const hi = dow.indexOf(Math.max(...dow)), lo = dow.indexOf(Math.min(...dow.filter(v => v > 0)));
  if (dow[hi] > 0 && lo >= 0 && dow[lo] > 0) out.push({ big: DAY[hi] + 's', title: 'Your priciest day of the week', body: `${money(dow[hi])} on average, ${(dow[hi] / dow[lo]).toFixed(1)}× a typical ${DAY[lo]}.` });
  // most expensive day
  const days = Object.entries(a.calendar.days).sort((x, y) => y[1] - x[1]);
  if (days.length) out.push({ big: money(days[0][1]), title: 'Most expensive day', body: `${d2(days[0][0])}${(() => { const l = spend.filter(t => t.date === days[0][0]).sort((x, y) => y.amount - x.amount); return l.length ? `, mostly ${l[0].merchant}` : ''; })()}.` });
  // longest streak without spending
  let best = 0, cur = 0, end = null;
  for (let d = a.cov.first; d <= a.cov.last; d = addDays(d, 1)) { if ((a.calendar.days[d] || 0) <= 0) { cur++; if (cur > best) { best = cur; end = d; } } else cur = 0; }
  if (best >= 2) out.push({ big: `${best} days`, title: 'Longest no-spend streak', body: `Ending ${d2(end)}. Every no-spend day is money kept.` });
  else out.push({ big: '0', title: 'No-spend days', body: 'Your card was used every single day. A couple of no-spend days a week adds up fast.' });
  // delivery rhythm
  const del = spend.filter(t => t.category === 'delivery');
  if (del.length >= 3) out.push({ big: `${del.length}`, title: 'Delivery orders', body: `One every ${Math.max(1, Math.round(a.cov.span / del.length))} days, averaging ${money(sum(del, t => t.amount) / del.length, true)}.`, cat: 'delivery' });
  // coffee
  const coffee = spend.filter(t => /TIM HORTON|STARBUCKS|SECOND CUP|BALZAC|COFFEE|CAFE|CAFÉ|ESPRESSO/i.test(t.desc));
  if (coffee.length >= 5) out.push({ big: money(sum(coffee, own)), title: `${coffee.length} coffee runs`, body: `About ${money(sum(coffee, own) / Math.max(a.cov.span / 30.44, 1))} a month on coffee.`, cat: 'dining' });
  // weekend share
  const wk = sum(spend.filter(t => [0, 6].includes(weekday(t.date))), own), all = sum(spend, own);
  if (all > 0) out.push({ big: `${Math.round(wk / all * 100)}%`, title: 'Spent on weekends', body: `Weekends are 2 of 7 days (29%). ${wk / all > 0.35 ? 'Yours run heavier than that.' : 'You keep weekends in check.'}` });
  // recurring floor
  const rec = a.recurring.filter(r => r.active);
  if (rec.length) out.push({ big: money(sum(rec, r => r.yearly) / 12), title: 'Spent before you buy anything', body: `${rec.length} subscriptions and bills each month.` });
  // trend
  const full = a.months.filter(m => m.full);
  if (full.length >= 6) {
    const f3 = sum(full.slice(0, 3), m => m.own) / 3, l3 = sum(full.slice(-3), m => m.own) / 3;
    const ch = (l3 - f3) / f3;
    out.push({ big: `${ch >= 0 ? '+' : '−'}${Math.abs(Math.round(ch * 100))}%`, title: 'Your recent months vs your first', body: `Last 3 full months average ${money(l3)} vs ${money(f3)} at the start.`, tone: ch > 0.1 ? 'warn' : ch < -0.05 ? 'good' : '' });
  }
  return out;
}
