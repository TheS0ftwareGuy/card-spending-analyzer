import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linesFromFile } from './pdf-lines.mjs';
import { parseTDStatement, itemsToLines } from '../src/parse-td-pdf.js';
import { detectCSV, parseTDRows, parseGeneric, splitCSV } from '../src/parse-csv.js';
import { parseMoney, parseDate, cleanMerchant } from '../src/util.js';
import { matchRule, cardType, chequingType, earnKeys } from '../src/categorize.js';
import { emptyState, addFile, enrich } from '../src/store.js';
import { analyze, recurring, coverage, outliers, own } from '../src/analyze.js';
import { CARD, evaluate, compareCards, eligibility, spendSet, chooseCategories } from '../src/cards.js';
import { demoData } from '../src/demo-data.js';

const fixture = new URL('./fixtures/synthetic/td-synthetic.pdf', import.meta.url).pathname;

test('money and dates', () => {
  assert.equal(parseMoney('$1,234.56'), 1234.56);
  assert.equal(parseMoney('-$512.34'), -512.34);
  assert.equal(parseMoney('$42.99-'), -42.99);
  assert.equal(parseMoney('12.00 CR'), -12);
  assert.equal(parseMoney('(7.50)'), -7.5);
  assert.equal(parseMoney('abc'), null);
  assert.equal(parseDate('11/14/2026'), '2026-11-14');
  assert.equal(parseDate('2026-11-14'), '2026-11-14');
  assert.equal(parseDate('Nov 14, 2026'), '2026-11-14');
  assert.equal(parseDate('OCT 13', 2026), '2026-10-13');
});

test('TD PDF statement parses and reconciles to the cent', async () => {
  const pages = await linesFromFile(fixture);
  const { statement: st, transactions: tx } = parseTDStatement(pages, 'td.pdf');
  assert.deepEqual(st.period, { start: '2026-10-13', end: '2026-11-12' });
  assert.equal(st.prevBalance, 512.34);
  assert.equal(st.newBalance, 1239.4);
  assert.equal(st.creditLimit, 3000);
  assert.equal(st.minPayment, 37.12);
  assert.equal(st.dueDate, '2026-12-03');
  assert.equal(tx.length, 9);
  assert.equal(st.check.ok, true);
  const openai = tx.find(t => /OPENAI/.test(t.desc));
  assert.deepEqual(openai.fx, { amount: 20, currency: 'USD', rate: 1.4105 });
  assert.equal(tx.find(t => /7Y2K0/.test(t.desc)).amount, -42.99);
  assert.equal(tx.find(t => /AMZN MKTP CA\*2K81L0/.test(t.desc)).amount, 1124.99);
});

test('statement crossing New Year gets the right years', () => {
  const pages = [['STATEMENT PERIOD: December 13, 2025 to January 12, 2026', 'PREVIOUS STATEMENT BALANCE $0.00', 'NEW BALANCE $15.00', 'DEC 20   DEC 21   TIM HORTONS #1   $5.00', 'JAN 05   JAN 06   TIM HORTONS #1   $10.00']];
  const { transactions: tx, statement } = parseTDStatement(pages);
  assert.equal(tx[0].date, '2025-12-20');
  assert.equal(tx[1].date, '2026-01-05');
  assert.equal(statement.check.ok, true);
});

test('line grouping keeps columns apart', () => {
  const lines = itemsToLines([{ str: 'OCT 13', x: 40, y: 500, w: 25 }, { str: 'TIM HORTONS', x: 160, y: 500.8, w: 50 }, { str: '$4.52', x: 540, y: 500, w: 20 }]);
  assert.equal(lines[0], 'OCT 13   TIM HORTONS   $4.52');
});

test('TD CSV: card vs chequing, signs', () => {
  const card = '11/14/2026,TIM HORTONS #2231,4.52,,812.30\n11/15/2026,PAYMENT - THANK YOU,,500.00,312.30\n';
  const d = detectCSV(card, 'accountactivity.csv');
  assert.equal(d.kind, 'td'); assert.equal(d.source, 'card');
  const tx = parseTDRows(d.rows, d.source);
  assert.equal(tx[0].amount, 4.52); assert.equal(tx[1].amount, -500); assert.equal(tx[0].balance, 812.3);
  const cq = '11/14/2026,SEND E-TFR ***R7Q,750.00,,1200.00\n11/15/2026,PAYROLL DEP,,1684.20,2884.20\n11/16/2026,TD VISA PREAUTH PYMT,500.00,,2384.20\n';
  const d2 = detectCSV(cq, 'chequing.csv');
  assert.equal(d2.source, 'chequing');
  const tx2 = parseTDRows(d2.rows, 'chequing');
  assert.equal(chequingType(tx2[0].desc, tx2[0].amount), 'etransfer-out');
  assert.equal(chequingType(tx2[1].desc, tx2[1].amount), 'income');
  assert.equal(chequingType(tx2[2].desc, tx2[2].amount), 'card-payment');
});

test('generic CSV with headers and flipped signs', () => {
  const csv = 'Date,Description,Amount\n2026-11-01,Payment Received,500.00\n2026-11-02,NETFLIX.COM,-20.99\n2026-11-03,"ZEHRS, GUELPH",-60.10\n';
  const d = detectCSV(csv);
  assert.equal(d.kind, 'generic');
  const { transactions, flipped } = parseGeneric(d.rows, d.mapping);
  assert.equal(flipped, true);
  assert.equal(transactions[1].amount, 20.99);
  assert.equal(transactions[2].desc, 'ZEHRS, GUELPH');
  assert.equal(splitCSV('a,"b ""q""",c')[0][1], 'b "q"');
});

test('categories, types and earn keys', () => {
  assert.equal(matchRule('UBER* EATS PENDING').cat, 'delivery');
  assert.equal(matchRule('UBER* TRIP').cat, 'rideshare');
  assert.equal(matchRule('COSTCO WHOLESALE W123').flags.bigbox, true);
  assert.equal(matchRule('MY CUSTOM SHOP', [{ merchant: cleanMerchant('MY CUSTOM SHOP'), cat: 'education' }]).cat, 'education');
  assert.equal(cardType('PAYMENT - THANK YOU', -100), 'payment');
  assert.equal(cardType('PURCHASE INTEREST', 3.1), 'interest');
  assert.equal(cardType('AMZN MKTP CA', -20), 'refund');
  assert.deepEqual(earnKeys({ category: 'groceries', flags: { sobeys: true } }), ['grocery', 'sobeys']);
  assert.deepEqual(earnKeys({ category: 'groceries', flags: { bigbox: true } }), []);
  assert.deepEqual(earnKeys({ category: 'streaming', flags: {}, recurring: true }), ['streaming', 'recurring']);
});

const tx = (date, desc, amount, extra = {}) => ({ id: `${date}${desc}${amount}${Math.random()}`, source: 'card', date, desc, amount, type: amount > 0 ? 'purchase' : 'refund', merchant: cleanMerchant(desc), ...matchRuleCat(desc), ...extra });
function matchRuleCat(desc) { const r = matchRule(desc); return { category: r.cat, flags: r.flags }; }

test('rewards engine: hand-worked cases', () => {
  const year = [];
  for (let m = 1; m <= 12; m++) year.push(tx(`2026-${String(m).padStart(2, '0')}-05`, 'ZEHRS #554', 500));
  // TD Cash Back Visa: 1% on groceries, capped at $5,000/year, then 0.5%
  const td = evaluate(CARD['td-cbv'], year, 365.25);
  assert.equal(td.rewards, 5000 * 0.01 + 1000 * 0.005);
  // one month: $500 groceries on TD = $5 (scaled to a year = x12 at 30.44 days... use 1-year span)
  const one = evaluate(CARD['td-cbv'], [tx('2026-01-05', 'ZEHRS #554', 500)], 365.25);
  assert.equal(one.rewards, 5);
  // Cobalt: 5x on groceries stops at $2,500/month
  const big = [tx('2026-01-05', 'ZEHRS #554', 3000)];
  const co = evaluate(CARD['cobalt'], big, 365.25, { amexShare: 0 });
  assert.equal(co.rewards, 2500 * 0.05 + 500 * 0.01);
  assert.equal(co.fee, 191.88);
  // BMO: 3% only on the first $500 of groceries per month
  const bmo = evaluate(CARD['bmo-cb'], [tx('2026-01-05', 'ZEHRS #554', 800)], 365.25);
  assert.equal(bmo.rewards, 500 * 0.03 + 300 * 0.005);
  // Wealthsimple: no cash back and no FX fee on a foreign purchase
  const f = [tx('2026-01-05', 'SHAKE SHACK NEW YORK NY', 102.5, { foreign: true })];
  const ws = evaluate(CARD['ws-plus'], f, 365.25, { wsWaiver: true });
  assert.equal(ws.rewards, 0); assert.equal(ws.fx, 0); assert.equal(ws.fee, 0);
  const tdf = evaluate(CARD['td-cbv'], f, 365.25);
  assert.equal(tdf.fx, 2.5); // 2.5% of the $100 before TD's fee
  // Amex share: 10% of spend falls back to the TD card
  const co2 = evaluate(CARD['simplycash'], [tx('2026-01-05', 'BEST BUY #1', 1000)], 365.25, { amexShare: 0.1 });
  assert.equal(co2.rewards, 900 * 0.0125 + 100 * 0.005);
});

test('Tangerine picks the categories that cover the most spend', () => {
  const list = [tx('2026-01-05', 'ZEHRS #1', 400), tx('2026-01-06', 'OSMOWS RESTAURANT', 300), tx('2026-01-07', 'PETRO-CANADA 1', 50), tx('2026-01-08', 'CINEPLEX #1', 20)];
  assert.deepEqual(chooseCategories(CARD['tangerine'], list, { tangerineSavings: false }), ['grocery', 'dining']);
});

test('eligibility: income, card-spend route and unknowns', () => {
  assert.equal(eligibility(CARD['cobalt']).ok, true);
  assert.equal(eligibility(CARD['td-cbvi']).ok, null);
  assert.equal(eligibility(CARD['td-cbvi'], { income: 30000 }).ok, false);
  assert.equal(eligibility(CARD['td-cbvi'], { income: 65000 }).ok, true);
  assert.equal(eligibility(CARD['ws-plus'], {}, 26000).ok, true);
});

test('demo year: statements reconcile, analysis finds what was planted', () => {
  const d = demoData();
  assert.ok(d.statements.every(s => s.check.ok));
  const st = emptyState();
  st.personRules = d.personRules;
  addFile(st, { name: 'c.csv', kind: 'demo', source: 'card', transactions: d.card });
  addFile(st, { name: 'q.csv', kind: 'demo', source: 'chequing', transactions: d.chequing });
  st.statements = d.statements;
  const txs = enrich(st);
  const a = analyze(txs, st.statements, st);
  assert.ok(a.recurring.some(r => r.merchant === 'Netflix' && r.increase && r.increase.to === 20.99));
  assert.ok(a.dups.some(x => x.merchant === 'Pita Pit'));
  assert.ok(a.outliers.some(o => o.tx.merchant === 'Best Buy'));
  assert.ok(a.review.some(r => r.merchant === 'Quickcharge Kiosk'));
  assert.equal(a.interestFees.interestMonths.length, 2);
  assert.ok(a.others[0].person === 'Dad' && a.others[0].total > 500);
  assert.ok(a.matches.length >= 5);
  // purchases for Dad are left out of own spending but still earn on the card
  const hd = txs.find(t => t.merchant === 'Home Depot');
  assert.equal(own(hd), 0);
  assert.ok(spendSet(txs).some(t => t.merchant === 'Home Depot'));
  const cmp = compareCards(txs, a.cov.span, st.settings);
  assert.equal(cmp.rows.find(r => r.card.id === 'td-cbv').vsTD, 0);
  assert.ok(cmp.combos.length > 50);
});

test('importing the same month as PDF and CSV does not double count', () => {
  const st = emptyState();
  addFile(st, { name: 'a.pdf', kind: 'pdf', source: 'card', transactions: [{ date: '2026-11-02', desc: 'TIM HORTONS #2231 GUELPH ON', amount: 4.52 }, { date: '2026-11-02', desc: 'TIM HORTONS #2231 GUELPH ON', amount: 4.52 }] });
  const r = addFile(st, { name: 'a.csv', kind: 'csv', source: 'card', transactions: [{ date: '2026-11-03', desc: 'TIM HORTONS #2231', amount: 4.52 }, { date: '2026-11-02', desc: 'TIM HORTONS #2231', amount: 4.52 }, { date: '2026-11-04', desc: 'ZEHRS', amount: 20 }] });
  assert.equal(r.dup, 2); assert.equal(r.added, 1); assert.equal(st.raw.length, 3);
  const again = addFile(st, { name: 'a.csv', kind: 'csv', source: 'card', transactions: [{ date: '2026-11-03', desc: 'TIM HORTONS #2231', amount: 4.52 }, { date: '2026-11-02', desc: 'TIM HORTONS #2231', amount: 4.52 }, { date: '2026-11-04', desc: 'ZEHRS', amount: 20 }] });
  assert.equal(again.skipped, true);
});

import { compare as benchCompare, budgetsFrom, BENCHMARKS, target } from '../src/benchmarks.js';
import { normalize, contrast } from '../src/theme.js';

test('benchmarks: values from the sources, region differences, budgets', () => {
  const g = BENCHMARKS.find(b => b.id === 'groceries');
  assert.equal(target(g, 'guelph'), 420);   // 1187.49 × 432.83/1224.88
  assert.equal(target(g, 'gta'), 439);      // 1242 × 0.353
  assert.equal(g.typical, 356);             // 4595 × 7974/8579 ÷ 12
  assert.equal(BENCHMARKS.find(b => b.id === 'eatout').typical, 181);
  assert.equal(target(BENCHMARKS.find(b => b.id === 'transit'), 'gta'), 155.1);
  const c = benchCompare({ groceries: 300, dining: 250, delivery: 150 }, 'guelph');
  const eat = c.rows.find(r => r.id === 'eatout');
  assert.equal(eat.yours, 400); assert.equal(eat.over, true); assert.equal(Math.round(c.overMonthly), 219);
  const bud = budgetsFrom({ groceries: 300, dining: 300, delivery: 100 }, 'guelph');
  assert.equal(bud.groceries, 420); assert.equal(bud.dining + bud.delivery, 180);
});

test('themes stay readable', () => {
  const mid = normalize({ bg: '#808080', accent: '#ff0000' });
  assert.notEqual(mid.bg, '#808080');         // mid-grey background is nudged dark or light
  for (const t of [{ bg: '#ffffff', accent: '#ffff00' }, { bg: '#000000', accent: '#000044' }]) {
    const n = normalize(t);
    assert.ok(contrast(n.accent, n.bg) >= 3, `${t.accent} on ${t.bg}`);
  }
});
