// Canadian credit cards (terms checked 2026-12-16) and the rewards engine that replays your spending on each.
import { earnKeys } from './categorize.js';
import { isSpend, own } from './analyze.js';
import { monthKey, round2, sum, daysBetween } from './util.js';

export const CHECKED = '2026-12-16';

// Rates: % back for cash cards, points per $1 for points cards. Caps are spend limits.
export const CARDS = [
  {
    id: 'td-cbv', name: 'TD Cash Back Visa', issuer: 'TD', network: 'visa', kind: 'cash', current: true,
    fee: { annual: 0 }, fx: 0.025,
    rates: { base: 0.5, grocery: 1, gas: 1, transit: 1, recurring: 1, streaming: 1, egames: 1 },
    caps: [
      { keys: ['grocery'], limit: 5000, per: 'year' }, { keys: ['gas'], limit: 5000, per: 'year' },
      { keys: ['transit'], limit: 5000, per: 'year' }, { keys: ['recurring', 'streaming', 'egames'], limit: 5000, per: 'year' },
    ],
    eligibility: { text: 'No income requirement' },
    summary: '1% on groceries, gas, transit, recurring bills and streaming (first $5,000 a year each), 0.5% on everything else.',
    source: 'https://www.td.com/ca/en/personal-banking/products/credit-cards/cash-back/cash-back-visa-card',
    fxNote: 'TD does not list the FX fee on the card page; 2.5% is TD’s standard rate.',
  },
  {
    id: 'td-cbvi', name: 'TD Cash Back Visa Infinite', issuer: 'TD', network: 'visa', kind: 'cash',
    fee: { annual: 139, firstYearWaived: true }, fx: 0.025,
    rates: { base: 1, grocery: 3, gas: 3, transit: 3, recurring: 3, streaming: 3, egames: 3 },
    caps: [
      { keys: ['grocery'], limit: 15000, per: 'year' }, { keys: ['gas'], limit: 15000, per: 'year' },
      { keys: ['transit'], limit: 15000, per: 'year' }, { keys: ['recurring', 'streaming', 'egames'], limit: 15000, per: 'year' },
    ],
    eligibility: { personal: 60000, household: 100000, text: '$60,000 personal or $100,000 household income' },
    welcome: { type: 'pct', pct: 10, months: 3, capSpend: 3500, replaces: true, text: '10% back on the first $3,500 in 3 months, first-year fee rebated' },
    summary: '3% on groceries, gas, transit, recurring bills and streaming (first $15,000 a year each), 1% on everything else.',
    source: 'https://www.td.com/ca/en/personal-banking/products/credit-cards/cash-back/cash-back-visa-infinite-card',
  },
  {
    id: 'ws-plus', name: 'Wealthsimple Visa Infinite+', issuer: 'Wealthsimple', network: 'visa', kind: 'cash',
    fee: { annual: 240, waiver: 'ws', waiverText: 'Waived with $4,000+/month direct deposit or $100,000 held at Wealthsimple' }, fx: 0, foreignRate: 0,
    rates: { base: 2 }, caps: [],
    eligibility: { personal: 80000, household: 150000, cardSpend: 25000, assets: 300000, text: '$80,000 personal or $150,000 household income, or $25,000+ a year in card spending, or $300,000 in savings' },
    welcome: { type: 'pct', pct: 3, days: 35, capSpend: 10000, text: 'Extra 3% on up to $10,000 in the first 35 days (new clients)' },
    summary: '2% back on every CAD purchase, no foreign exchange fee (foreign purchases earn no cash back).',
    source: 'https://help.wealthsimple.com/hc/en-ca/articles/31614256039835',
  },
  {
    id: 'ws-1', name: 'Wealthsimple Visa Infinite 1%', issuer: 'Wealthsimple', network: 'visa', kind: 'cash',
    fee: { annual: 0 }, fx: 0, foreignRate: 0,
    rates: { base: 1 }, caps: [],
    eligibility: { personal: 60000, household: 100000, cardSpend: 15000, assets: 250000, invite: true, text: 'Invitation only (beta); $60,000 personal or $100,000 household income, or $15,000+ a year in card spending' },
    summary: '1% back on every CAD purchase, no fee, no foreign exchange fee.',
    source: 'https://help.wealthsimple.com/hc/en-ca/articles/31614256039835',
  },
  {
    id: 'cobalt', name: 'American Express Cobalt', issuer: 'American Express', network: 'amex', kind: 'points', pointsName: 'Membership Rewards',
    fee: { annual: 191.88, monthly: 15.99 }, fx: 0.025, foreignRate: 1,
    pointValue: 1, travelValue: 2,
    rates: { base: 1, grocery: 5, dining: 5, delivery: 5, streaming: 3, gas: 2, transit: 2, rideshare: 2 },
    caps: [{ keys: ['grocery', 'dining', 'delivery'], limit: 2500, per: 'month' }],
    eligibility: { text: 'No income requirement (credit check)' },
    welcome: { type: 'monthlyPoints', points: 1250, minSpend: 750, months: 12, text: '1,250 points each month you spend $750, for the first 12 months' },
    summary: '5x on groceries, restaurants and delivery (up to $2,500/month), 3x streaming, 2x gas, transit and rideshare, 1x everything else.',
    source: 'https://www.americanexpress.com/ca/en/benefits/cobalt-card/',
  },
  {
    id: 'simplycash', name: 'Amex SimplyCash', issuer: 'American Express', network: 'amex', kind: 'cash',
    fee: { annual: 0 }, fx: 0.025,
    rates: { base: 1.25, grocery: 2, gas: 2 },
    caps: [{ keys: ['grocery'], limit: 15000, per: 'year' }],
    eligibility: { text: 'No income requirement (credit check)' },
    summary: '2% on gas and groceries (grocery bonus up to $300 cash back a year), 1.25% on everything else.',
    source: 'https://www.americanexpress.com/en-ca/benefits/simplycash-card/',
  },
  {
    id: 'simplycash-pref', name: 'Amex SimplyCash Preferred', issuer: 'American Express', network: 'amex', kind: 'cash',
    fee: { annual: 119.88, monthly: 9.99 }, fx: 0.025,
    rates: { base: 2, grocery: 4, gas: 4 },
    caps: [{ keys: ['grocery'], limit: 30000, per: 'year' }],
    eligibility: { text: 'No income requirement (credit check)' },
    welcome: { type: 'pct', pct: 10, months: 3, capSpend: 2000, text: 'Extra 10% on the first $2,000 in 3 months' },
    summary: '4% on gas and groceries (grocery bonus up to $1,200 a year), 2% on everything else.',
    source: 'https://americanexpress.com/ca/en/compare-cash-back-credit-cards',
  },
  {
    id: 'scotia-amex', name: 'Scotiabank American Express', issuer: 'Scotiabank', network: 'amex', kind: 'points', pointsName: 'Scene+',
    fee: { annual: 0 }, fx: 0.025, pointValue: 1, travelValue: 1,
    rates: { base: 1, sobeys: 3, grocery: 2, dining: 2, delivery: 2, entertainment: 2, gas: 2, transit: 2, rideshare: 2, streaming: 2 },
    caps: [{ keys: ['sobeys', 'grocery', 'dining', 'delivery', 'entertainment', 'gas', 'transit', 'rideshare', 'streaming'], limit: 4167, per: 'month' }],
    eligibility: { personal: 12000, text: '$12,000 personal income' },
    welcome: { type: 'tiers', months: 3, tiers: [{ spend: 250, points: 2500 }, { spend: 1000, points: 2500 }], text: '2,500 points after $250 and 2,500 more after $1,000 in 3 months' },
    summary: '3x at Sobeys-family stores, 2x other groceries, restaurants, delivery, entertainment, gas, transit and streaming, 1x everything else.',
    source: 'https://www.ratehub.ca/credit-cards/card-details/scotiabank-american-express',
  },
  {
    id: 'simplii', name: 'Simplii Cash Back Visa', issuer: 'Simplii', network: 'visa', kind: 'cash',
    fee: { annual: 0 }, fx: 0.025,
    rates: { base: 0.5, dining: 4, grocery: 1.5, gas: 1.5, drugstore: 1.5, recurring: 1.5 },
    caps: [{ keys: ['dining'], limit: 5000, per: 'year' }, { keys: ['grocery', 'gas', 'drugstore', 'recurring'], limit: 15000, per: 'year' }],
    eligibility: { household: 15000, text: '$15,000 household income' },
    welcome: { type: 'pct', pct: 4, months: 3, capSpend: 2000, keys: ['dining'], text: 'Double cash back at restaurants for 3 months (up to $80 extra)' },
    summary: '4% at restaurants, bars and coffee shops (first $5,000 a year), 1.5% on gas, groceries, drugstores and pre-authorized payments (first $15,000), 0.5% else. Paid once a year.',
    source: 'https://www.simplii.com/en/credit-cards/cash-back-visa.html',
    fxNote: 'Simplii doesn’t list its FX fee on the card page; 2.5% assumed.',
  },
  {
    id: 'tangerine', name: 'Tangerine Money-Back', issuer: 'Tangerine', network: 'mc', kind: 'cash',
    fee: { annual: 0 }, fx: 0.025,
    rates: { base: 0.5 }, caps: [],
    choose: { rate: 2, n: 2, n3: 'tangerineSavings', options: ['grocery', 'dining', 'gas', 'entertainment', 'home', 'hotel', 'drugstore', 'recurring', 'transit', 'fitness', 'egames', 'foreign'] },
    eligibility: { text: 'No published income requirement' },
    welcome: { type: 'pct', pct: 10, months: 2, capSpend: 1000, text: 'Extra 10% for the first 2 months (up to $100)' },
    summary: '2% in 2 categories you pick (3 if cash back goes to a Tangerine savings account), 0.5% on everything else. Picks below are the best for your spending.',
    source: 'https://www.tangerine.ca/en/personal/spend/credit-cards/benefits-features',
  },
  {
    id: 'bmo-cb', name: 'BMO CashBack Mastercard', issuer: 'BMO', network: 'mc', kind: 'cash',
    fee: { annual: 0 }, fx: 0.025,
    rates: { base: 0.5, grocery: 3, recurring: 1 },
    caps: [{ keys: ['grocery'], limit: 500, per: 'month' }, { keys: ['recurring'], limit: 500, per: 'month' }],
    eligibility: { text: 'No income requirement (student version available)' },
    welcome: { type: 'bmo', pct: 5, months: 3, caps: { grocery: 500, recurring: 500, other: 1500 }, max: 125, text: '5% for the first 3 months (up to $125)' },
    summary: '3% on groceries and 1% on recurring bills (first $500 a statement each), 0.5% on everything else.',
    source: 'https://www.bmo.com/en-ca/main/personal/credit-cards/student-bmo-cashback-mastercard/',
  },
  {
    id: 'cibc-div', name: 'CIBC Dividend Visa for Students', issuer: 'CIBC', network: 'visa', kind: 'cash',
    fee: { annual: 0 }, fx: 0.025,
    rates: { base: 0.5, grocery: 2, gas: 1, transit: 1, rideshare: 1, dining: 1, delivery: 1, recurring: 1 },
    caps: [],
    eligibility: { student: true, text: 'Students; no minimum income' },
    welcome: { type: 'pct', pct: 10, months: 4, capSpend: 1000, flat: 25, text: '$25 after the first purchase plus 10% on the first $1,000 in 4 months' },
    summary: '2% on groceries, 1% on gas, transportation, dining and recurring payments, 0.5% else.',
    source: 'https://www.cibc.com/en/personal-banking/credit-cards/all-credit-cards/dividend-visa-for-students.html',
  },
  {
    id: 'rbc-ionplus', name: 'RBC ION+ Visa', issuer: 'RBC', network: 'visa', kind: 'points', pointsName: 'Avion',
    fee: { annual: 48, monthly: 4, waiver: 'rbc-student', waiverText: 'Rebated for students with an RBC Advantage Banking account for students' }, fx: 0.025,
    pointValue: 0.714, travelValue: 1,
    rates: { base: 1, grocery: 3, dining: 3, delivery: 3, gas: 3, transit: 3, rideshare: 3, streaming: 3, egames: 3, subscriptions: 3 },
    caps: [],
    eligibility: { text: 'No published income requirement' },
    welcome: { type: 'flatPoints', points: 14000, text: '14,000 Avion points on approval (apply by Jan 12, 2027)' },
    summary: '3x on groceries, dining, delivery, gas, transit, rideshare, streaming, gaming and digital subscriptions, 1x else. Points ≈ 0.71¢ as gift cards, 1¢ as WestJet dollars.',
    source: 'https://www.rbcroyalbank.com/credit-cards/rbc-ion-plus-visa.html',
  },
  {
    id: 'pc-mc', name: 'PC Mastercard', issuer: 'PC Financial', network: 'mc', kind: 'points', pointsName: 'PC Optimum',
    fee: { annual: 0 }, fx: 0.025, pointValue: 0.1, travelValue: 0.1,
    rates: { base: 10, loblaw: 10, shoppers: 25, esso: 20 },
    caps: [],
    eligibility: { text: 'No income requirement' },
    welcome: { type: 'flatPoints', points: 20000, text: '20,000 PC Optimum points' },
    summary: '10 points per $1 everywhere (1%), 25 at Shoppers Drug Mart (2.5%), about 2% at Esso/Mobil (30 points a litre). Accepted at Costco.',
    source: 'https://www.nerdwallet.com/ca/p/reviews/credit-cards/pc-financial-credit-card-review',
    fxNote: 'Esso/Mobil is 30 points per litre; shown as about 2% at $1.50/L.',
  },
];
export const CARD = Object.fromEntries(CARDS.map(c => [c.id, c]));

const DEFAULTS = { pointMode: 'cash', amexShare: 0.1, wsWaiver: false, rbcStudent: false, tangerineSavings: true, income: null, household: null, includeOthers: true };

function pointCents(card, s) { return card.kind === 'points' ? (s.pointMode === 'travel' ? card.travelValue : card.pointValue) : 1; }

// Choose Tangerine's 2–3 categories greedily by the spend they cover.
export function chooseCategories(card, txs, s) {
  const n = card.choose.n3 && s[card.choose.n3] ? 3 : card.choose.n;
  const keysOf = txs.map(t => ({ t, keys: new Set(earnKeys(t)) }));
  const chosen = [];
  for (let k = 0; k < n; k++) {
    let best = null, bestV = 0;
    for (const opt of card.choose.options) {
      if (chosen.includes(opt)) continue;
      const v = sum(keysOf.filter(x => x.t.amount > 0 && x.keys.has(opt) && !chosen.some(c => x.keys.has(c))), x => x.t.amount);
      if (v > bestV) { bestV = v; best = opt; }
    }
    if (best) chosen.push(best);
  }
  return chosen;
}

function ratesFor(card, txs, s) {
  if (!card.choose) return { rates: card.rates, chosen: null };
  const chosen = chooseCategories(card, txs, s);
  const rates = { ...card.rates };
  for (const c of chosen) rates[c] = card.choose.rate;
  return { rates, chosen };
}

function periodKey(per, date) { return per === 'year' ? date.slice(0, 4) : monthKey(date); }

// Earn on one card for a list of transactions (chronological). Returns $ value.
function earnOn(card, rates, txs, s, fractionOf = () => 1) {
  const pc = pointCents(card, s);
  const used = {};
  let value = 0;
  const byKey = {};
  for (const t of txs) {
    const amt = t.amount * fractionOf(t);
    if (!amt) continue;
    const keys = earnKeys(t);
    let rate = rates.base, win = 'base';
    if (t.foreign && card.foreignRate != null) { rate = card.foreignRate; win = 'foreign'; }
    else for (const k of keys) if (rates[k] != null && rates[k] > rate) { rate = rates[k]; win = k; }
    let earned;
    if (amt > 0) {
      const cap = (card.caps || []).find(c => c.keys.includes(win));
      if (cap) {
        const pk = `${cap.keys[0]}|${periodKey(cap.per, t.date)}`;
        const room = Math.max(0, cap.limit - (used[pk] || 0));
        const inCap = Math.min(room, amt);
        used[pk] = (used[pk] || 0) + amt;
        earned = (inCap * rate + (amt - inCap) * (cap.after ?? rates.base)) / 100 * pc;
      } else earned = amt * rate / 100 * pc;
    } else earned = amt * rate / 100 * pc; // refunds claw back
    value += earned;
    byKey[win] = (byKey[win] || 0) + earned;
  }
  return { value, byKey };
}

function fxCost(card, txs, fractionOf = () => 1) {
  // statement amounts already include TD's 2.5%; strip it, then apply this card's FX fee
  const base = sum(txs.filter(t => t.foreign && t.amount > 0), t => t.amount * fractionOf(t)) / 1.025;
  return base * card.fx;
}

function feeFor(card, s) {
  if (card.fee.waiver === 'ws' && s.wsWaiver) return 0;
  if (card.fee.waiver === 'rbc-student' && s.rbcStudent) return 0;
  return card.fee.annual;
}

export function spendSet(txs, s = {}) {
  // Charges for other people still earn rewards on your card, so they count here.
  return txs.filter(isSpend).map(t => (s.includeOthers === false ? { ...t, amount: own(t) } : t)).sort((a, b) => a.date.localeCompare(b.date));
}

export function evaluate(card, txs, span, settings = {}, fallback = CARD['td-cbv']) {
  const s = { ...DEFAULTS, ...settings };
  const yearF = 365.25 / Math.max(span, 1);
  const { rates, chosen } = ratesFor(card, txs, s);
  let rewards, fx, byKey;
  if (card.network === 'amex' && s.amexShare > 0 && fallback && fallback.network !== 'amex') {
    const a = earnOn(card, rates, txs, s, () => 1 - s.amexShare);
    const fr = ratesFor(fallback, txs, s).rates;
    const b = earnOn(fallback, fr, txs, s, () => s.amexShare);
    rewards = a.value + b.value; byKey = a.byKey;
    fx = fxCost(card, txs, () => 1 - s.amexShare) + fxCost(fallback, txs, () => s.amexShare);
  } else {
    const a = earnOn(card, rates, txs, s);
    rewards = a.value; byKey = a.byKey;
    fx = fxCost(card, txs);
  }
  const fee = feeFor(card, s);
  const r = { id: card.id, rewards: round2(rewards * yearF), fx: round2(fx * yearF), fee: round2(fee), chosen };
  r.net = round2(r.rewards - r.fx - r.fee);
  r.byKey = Object.fromEntries(Object.entries(byKey).map(([k, v]) => [k, round2(v * yearF)]));
  r.effective = 0;
  return r;
}

// Welcome bonus value, estimated from your average month.
export function welcomeValue(card, txs, span, settings = {}) {
  const s = { ...DEFAULTS, ...settings };
  const w = card.welcome;
  if (!w) return 0;
  const perDay = sum(txs.filter(t => t.amount > 0), t => t.amount) / Math.max(span, 1);
  const monthSpend = perDay * 30.44;
  const pc = pointCents(card, s);
  const keySpendPerMonth = keys => sum(txs.filter(t => t.amount > 0 && earnKeys(t).some(k => keys.includes(k))), t => t.amount) / Math.max(span, 1) * 30.44;
  let v = 0;
  if (w.type === 'pct') {
    const periodSpend = w.days ? perDay * w.days : (w.keys ? keySpendPerMonth(w.keys) : monthSpend) * w.months;
    const eligible = Math.min(periodSpend, w.capSpend);
    if (w.replaces) {
      // the bonus rate replaces the normal rates on that spend: count only the difference
      const annual = sum(txs.filter(t => t.amount > 0), t => t.amount) * 365.25 / Math.max(span, 1);
      const eff = annual ? evaluate(card, txs, span, s).rewards / annual : 0;
      v = Math.max(0, eligible * (w.pct / 100 - eff));
    } else v = eligible * w.pct / 100;
    if (w.flat) v += w.flat;
  } else if (w.type === 'monthlyPoints') {
    // share of your months that would reach the minimum spend
    const byM = {};
    for (const t of txs) byM[monthKey(t.date)] = (byM[monthKey(t.date)] || 0) + t.amount;
    const vals = Object.values(byM);
    const hit = vals.length ? vals.filter(x => x >= w.minSpend).length / vals.length : 0;
    v = hit * w.months * w.points * pc / 100;
  } else if (w.type === 'tiers') {
    const spend = monthSpend * w.months;
    v = sum(w.tiers.filter(tr => spend >= tr.spend), tr => tr.points) * pc / 100;
  } else if (w.type === 'flatPoints') {
    v = w.points * pc / 100;
  } else if (w.type === 'bmo') {
    const g = keySpendPerMonth(['grocery']) * w.months, r = keySpendPerMonth(['recurring']) * w.months;
    const o = monthSpend * w.months - g - r;
    const bonus = Math.min(g, w.caps.grocery) * (w.pct - 3) + Math.min(r, w.caps.recurring) * (w.pct - 1) + Math.min(Math.max(o, 0), w.caps.other) * (w.pct - 0.5);
    v = Math.min(bonus / 100, w.max);
  }
  if (card.fee.firstYearWaived) v += feeFor(card, s);
  return round2(v);
}

export function eligibility(card, settings = {}, annualSpend = 0) {
  const s = { ...DEFAULTS, ...settings };
  const e = card.eligibility || {};
  const invite = e.invite ? ' · invitation only' : '';
  if (!e.personal && !e.household) return { ok: true, label: e.invite ? 'Invitation only' : 'You can apply', note: e.text };
  if (e.cardSpend && annualSpend >= e.cardSpend) return { ok: true, via: 'spend', label: 'Qualifies on your card spending' + invite, note: e.text };
  const low = (e.personal || e.household) <= 15000;
  const need = e.personal ? `$${(e.personal / 1000).toFixed(0)}k+ income` : `$${(e.household / 1000).toFixed(0)}k+ household income`;
  if (low) return { ok: true, label: `Needs ${need}`, note: e.text };
  const hasInc = s.income != null || s.household != null;
  if (hasInc && ((e.personal && s.income >= e.personal) || (e.household && s.household >= e.household))) return { ok: true, label: 'You qualify on income' + invite, note: e.text };
  return { ok: hasInc ? false : null, label: `May not qualify yet · needs ${need}`, note: e.text };
}

export function compareCards(txs, span, settings = {}) {
  const s = { ...DEFAULTS, ...settings };
  const set = spendSet(txs, s);
  const annualSpend = sum(set.filter(t => t.amount > 0), t => t.amount) * 365.25 / Math.max(span, 1);
  const base = evaluate(CARD['td-cbv'], set, span, s);
  const rows = CARDS.map(c => {
    const r = evaluate(c, set, span, s);
    const el = eligibility(c, s, annualSpend);
    const welcome = welcomeValue(c, set, span, s);
    return { card: c, ...r, vsTD: round2(r.net - base.net), welcome, firstYear: round2(r.net + welcome), elig: el };
  }).sort((a, b) => b.net - a.net);
  return { rows, base, annualSpend: round2(annualSpend), combos: bestCombos(set, span, s), settings: s };
}

// Best two-card wallet: each purchase goes to whichever card pays more on it.
export function bestCombos(set, span, s) {
  const pc = c => pointCents(c, s);
  const prepared = CARDS.map(c => ({ c, rates: ratesFor(c, set, s).rates }));
  const rateOf = (p, t) => {
    let r = p.rates.base;
    if (t.foreign && p.c.foreignRate != null) r = p.c.foreignRate;
    else for (const k of earnKeys(t)) if (p.rates[k] != null && p.rates[k] > r) r = p.rates[k];
    return r * pc(p.c) - (t.foreign ? p.c.fx * 100 / 1.025 : 0);
  };
  const results = [];
  for (let i = 0; i < prepared.length; i++) for (let j = i + 1; j < prepared.length; j++) {
    const A = prepared[i], B = prepared[j];
    if (A.c.network === 'amex' && B.c.network === 'amex') continue;
    const toA = [], toB = [];
    for (const t of set) (rateOf(A, t) >= rateOf(B, t) ? toA : toB).push(t);
    // refunds follow their purchase's card (approximation: same rule)
    const evA = evaluate(A.c, toA, span, s, B.c.network !== 'amex' ? B.c : CARD['td-cbv']);
    const evB = evaluate(B.c, toB, span, s, A.c.network !== 'amex' ? A.c : CARD['td-cbv']);
    const net = round2(evA.net + evB.net);
    results.push({ a: A.c.id, b: B.c.id, net, aNet: evA.net, bNet: evB.net, aSpend: round2(sum(toA, t => t.amount)), bSpend: round2(sum(toB, t => t.amount)), aKeys: topKeys(toA), bKeys: topKeys(toB) });
  }
  return results.sort((x, y) => y.net - x.net);
}

function topKeys(list) {
  const m = {};
  for (const t of list) { const k = earnKeys(t).find(x => x !== 'recurring') || (t.recurring || t.flags?.recurring ? 'recurring' : 'base'); m[k] = (m[k] || 0) + t.amount; }
  return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k]) => k);
}

export const KEY_LABEL = {
  base: 'everything else', grocery: 'groceries', sobeys: 'Sobeys-family groceries', loblaw: 'Loblaw groceries', dining: 'restaurants & coffee',
  delivery: 'food delivery', gas: 'gas', esso: 'Esso/Mobil gas', transit: 'transit & parking', rideshare: 'rideshare', streaming: 'streaming',
  egames: 'gaming', subscriptions: 'digital subscriptions', recurring: 'recurring bills', drugstore: 'drugstores', shoppers: 'Shoppers Drug Mart',
  entertainment: 'entertainment', travel: 'travel', hotel: 'hotels', fitness: 'fitness', home: 'home & furniture', foreign: 'foreign currency',
};

export function verdict(cmp, threshold = 25) {
  const best = cmp.rows.find(r => r.card.id !== 'td-cbv');
  const bestNow = cmp.rows.find(r => r.card.id !== 'td-cbv' && r.elig.ok === true && !r.card.eligibility?.invite);
  const combo = cmp.combos[0];
  const comboNow = cmp.combos.find(c => [c.a, c.b].every(id => { const row = cmp.rows.find(r => r.card.id === id); return row.elig.ok === true && !row.card.eligibility?.invite; }));
  const pick = bestNow || best;
  const gain = pick ? pick.vsTD : 0;
  return { best, bestNow, combo, comboNow, switch: gain >= threshold, gain: round2(gain), pick };
}

// Where to fact-check each card before applying: the issuer's own page first, then independent reviews.
export const CARD_LINKS = {
  'td-cbv': { official: 'https://www.td.com/ca/en/personal-banking/products/credit-cards/cash-back/cash-back-visa-card', reviews: [['Ratehub', 'https://www.ratehub.ca/credit-cards/card-details/td-cash-back-visa-card']] },
  'td-cbvi': { official: 'https://www.td.com/ca/en/personal-banking/products/credit-cards/cash-back/cash-back-visa-infinite-card', reviews: [['NerdWallet', 'https://www.nerdwallet.com/ca/p/reviews/credit-cards/td-cash-back-visa-infinite-review'], ['Ratehub', 'https://www.ratehub.ca/credit-cards/card-details/td-cash-back-visa-infinite']] },
  'ws-plus': { official: 'https://www.wealthsimple.com/en-ca/wealthsimple-visa-infinite-card', terms: 'https://help.wealthsimple.com/hc/en-ca/articles/31614256039835', reviews: [['NerdWallet', 'https://www.nerdwallet.com/ca/p/article/credit-cards/wealthsimple-visa-infinite-credit-card'], ['Ratehub', 'https://www.ratehub.ca/credit-cards/card-details/wealthsimple-visa-infinite-credit-card']] },
  'ws-1': { official: 'https://www.wealthsimple.com/en-ca/wealthsimple-credit-card', terms: 'https://help.wealthsimple.com/hc/en-ca/articles/31614256039835', reviews: [['Milesopedia', 'https://milesopedia.com/en/avis/cartes-credit/carte-wealthsimple-visa-infinite/']] },
  'cobalt': { official: 'https://www.americanexpress.com/ca/en/credit-cards/cobalt-card/', terms: 'https://www.americanexpress.com/ca/en/benefits/cobalt-card/', reviews: [['NerdWallet', 'https://nerdwallet.com/ca/p/reviews/credit-cards/american-express-cobalt-card-canada-review'], ['Ratehub', 'https://www.ratehub.ca/blog/is-amex-cobalt-worth-it/'], ['Milesopedia', 'https://milesopedia.com/en/credit-card/american-express-cobalt-card']] },
  'simplycash': { official: 'https://www.americanexpress.com/en-ca/credit-cards/simply-cash/', terms: 'https://www.americanexpress.com/en-ca/benefits/simplycash-card/', reviews: [['MoneySense', 'https://www.moneysense.ca/spend/credit-cards/simplycash-from-american-express-review/'], ['Milesopedia', 'https://milesopedia.com/en/credit-card/simplycash-from-american-express']] },
  'simplycash-pref': { official: 'https://americanexpress.com/en-ca/credit-cards/simply-cash-preferred', reviews: [['NerdWallet', 'https://www.nerdwallet.com/ca/p/reviews/credit-cards/american-express-simplycash-preferred-card-review'], ['Ratehub', 'https://www.ratehub.ca/credit-cards/card-details/the-new-simply-cash-preferred-card-from-american-express']] },
  'scotia-amex': { official: 'https://www.scotiabank.com/ca/en/personal/credit-cards/american-express/no-fee-amex-card.html', reviews: [['NerdWallet', 'https://www.nerdwallet.com/ca/p/reviews/credit-cards/scotiabank-american-express-card-review'], ['Ratehub', 'https://www.ratehub.ca/credit-cards/card-details/scotiabank-american-express']] },
  'simplii': { official: 'https://www.simplii.com/en/credit-cards/cash-back-visa.html', reviews: [['NerdWallet', 'https://www.nerdwallet.com/ca/p/reviews/credit-cards/simplii-financial-credit-card-review'], ['Milesopedia', 'https://milesopedia.com/en/credit-card/simplii-financial-cash-back-visa-card']] },
  'tangerine': { official: 'https://www.tangerine.ca/en/personal/spend/credit-cards', terms: 'https://www.tangerine.ca/en/personal/spend/credit-cards/benefits-features', reviews: [['NerdWallet', 'https://www.nerdwallet.com/ca/p/reviews/credit-cards/tangerine-money-back-credit-card-review'], ['Ratehub', 'https://www.ratehub.ca/credit-cards/card-details/tangerine-money-back-credit-card']] },
  'bmo-cb': { official: 'https://www.bmo.com/en-ca/main/personal/credit-cards/student-bmo-cashback-mastercard/', reviews: [['Ratehub', 'https://www.ratehub.ca/credit-cards/card-details/bmo-cashback-mastercard-student'], ['MoneySense', 'https://www.moneysense.ca/spend/bmo-cashback-mastercard-review/']] },
  'cibc-div': { official: 'https://www.cibc.com/en/personal-banking/credit-cards/all-credit-cards/dividend-visa-for-students.html', reviews: [['Ratehub', 'https://www.ratehub.ca/credit-cards/card/cibc-dividend-visa-card-student'], ['Milesopedia', 'https://milesopedia.com/en/credit-card/cibc-dividend-visa-card-for-students']] },
  'rbc-ionplus': { official: 'https://www.rbcroyalbank.com/credit-cards/rbc-ion-plus-visa.html', reviews: [['Ratehub', 'https://www.ratehub.ca/blog/credit-card-review-rbc-ion-plus/'], ['Finder', 'https://www.finder.com/ca/credit-cards/rbc/rbc-ion-plus-visa-review']] },
  'pc-mc': { official: 'https://www.pcfinancial.ca/en/credit-cards', reviews: [['NerdWallet', 'https://www.nerdwallet.com/ca/p/reviews/credit-cards/pc-financial-credit-card-review']] },
};

export const FACT_CHECK = {
  tools: [
    ['FCAC Credit Card Comparison Tool (Government of Canada)', 'https://itools-ioutils.fcac-acfc.gc.ca/CCCT-OCCC/SearchFilter-eng.aspx'],
    ['FCAC: choosing a credit card', 'https://www.canada.ca/en/financial-consumer-agency/services/financial-toolkit/credit/credit-3/6.html'],
    ['FCAC: credit cards — fees, interest and your rights', 'https://www.canada.ca/en/financial-consumer-agency/services/credit-cards.html'],
  ],
  checklist: [
    'Earn rates and the caps on each bonus category',
    'Annual or monthly fee, and any waiver conditions',
    'Foreign transaction fee',
    'Income and credit requirements',
    'Welcome offer: amount, minimum spend, and the deadline to apply',
    'Purchase and cash-advance interest rates',
    'Where the card is accepted (Amex isn’t everywhere; Costco takes only Mastercard)',
  ],
};
