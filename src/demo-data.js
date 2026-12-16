// Realistic sample data (a student's year on a TD Cash Back Visa) for demo mode. Seeded, so it's stable.
import { rng, addDays, round2, sum, daysBetween } from './util.js';
import { reconcile } from './parse-td-pdf.js';

export function demoData(endDate = '2026-12-12') {
  const r = rng(20261216);
  const pick = arr => arr[Math.floor(r() * arr.length)];
  const between = (a, b) => round2(a + r() * (b - a));
  const start = addDays(endDate, -364);
  const card = [], cheq = [];
  const add = (date, desc, amount, extra = {}) => card.push({ date, desc, amount: round2(amount), ...extra });
  const exam = d => /-(04|12)-/.test(d) && +d.slice(8) <= 20;
  const coop = d => d >= '2026-05-01' && d <= '2026-08-31';

  for (let d = start; d <= endDate; d = addDays(d, 1)) {
    const dow = new Date(d + 'T00:00:00Z').getUTCDay();
    const day = +d.slice(8);
    // groceries ~ weekly
    if (dow === 6 && r() < 0.85) add(d, pick(['ZEHRS #554 GUELPH ON', 'NO FRILLS #3150 GUELPH ON', 'FOOD BASICS #686 GUELPH ON', 'ZEHRS #554 GUELPH ON']), between(32, 96));
    if (dow === 3 && r() < 0.25) add(d, 'SOBEYS #710 GUELPH ON', between(14, 40));
    // coffee
    if (dow >= 1 && dow <= 5 && r() < (coop(d) ? 0.75 : 0.5)) add(d, 'TIM HORTONS #2231 GUELPH ON', between(2.2, 7.4));
    if (r() < 0.12) add(d, 'STARBUCKS 04512 GUELPH ON', between(5.8, 8.9));
    // restaurants
    if (r() < (coop(d) ? 0.32 : 0.22)) add(d, pick(["OSMOW'S GUELPH ON", 'SQ *BLUE DOOR CAFE GUELPH ON', "MCDONALD'S #40012 GUELPH ON", 'PITA PIT #22 GUELPH ON', 'BARBURRITO 1061 GUELPH ON', 'BUBBLE TEA HOUSE GUELPH ON']), between(9, 31));
    // delivery: more in exam weeks
    if (r() < (exam(d) ? 0.45 : 0.16)) add(d, pick(['UBER* EATS PENDING TORONTO ON', 'DOORDASH*PIZZA NOVA TORONTO ON', 'SKIPTHEDISHES WINNIPEG MB']), between(22, 48));
    // rideshare & transit
    if (r() < 0.07) add(d, 'UBER* TRIP TORONTO ON', between(9, 26));
    if (r() < 0.06) add(d, 'PRESTO MOBL TORONTO ON', between(3.35, 11.2));
    // shopping
    if (r() < 0.09) add(d, 'AMZN MKTP CA*2K81L0 WWW.AMAZON.CAON', between(13, 85));
    if (r() < 0.05) add(d, 'SHOPPERS DRUG MART #1105 GUELPH ON', between(8, 42));
    if (r() < 0.04) add(d, 'LCBO/RAO #217 GUELPH ON', between(18, 44));
    if (r() < 0.025) add(d, 'WINNERS #213 GUELPH ON', between(25, 70));
    if (r() < 0.02) add(d, 'STEAMGAMES.COM 4259522985 WA', between(12, 70));
    if (r() < 0.02) add(d, 'CINEPLEX #7174 GUELPH ON', between(15, 26));
    // monthly subscriptions
    if (day === 3) add(d, 'NETFLIX.COM 866-579-7172 ON', d >= '2026-06-01' ? 20.99 : 18.99);
    if (day === 7) add(d, 'SPOTIFY P2C8F1A2B3 STOCKHOLM', 6.99);
    if (day === 9) add(d, 'DISNEYPLUS TORONTO ON', 14.99);
    if (day === 14 && d >= '2026-08-01') add(d, 'CRAVE TORONTO ON', 9.99);
    if (day === 18) add(d, 'OPENAI *CHATGPT SUBSCR SAN FRANCISCO CA', 28.21, { fx: { amount: 20.0, currency: 'USD', rate: 1.4105 } });
    if (day === 21) add(d, 'APPLE.COM/BILL 866-712-7753 ON', 3.99);
    if (day === 22) add(d, 'FIDO MOBILE ********1234 MONTREAL QC', 45.2);
    if ((daysBetween(start, d) % 14) === 5) add(d, 'GOODLIFE CLUBS LONDON ON', 24.99);
    // for Dad: hardware runs
    if (day === 11 && r() < 0.8) add(d, 'HOME DEPOT #7082 GUELPH ON', between(48, 210));
  }
  // one-offs
  add('2026-01-08', 'UOFG CO-OP BOOKSTORE GUELPH ON', 142.37);
  add('2026-09-06', 'UOFG CO-OP BOOKSTORE GUELPH ON', 168.9);
  add('2026-04-22', 'PORTER AIRLINES TORONTO ON', 289.45);
  add('2026-08-14', 'SHAKE SHACK NEW YORK NY', 31.62, { fx: { amount: 22.4, currency: 'USD', rate: 1.4116 } });
  add('2026-08-15', 'MOMA STORE NEW YORK NY', 58.1, { fx: { amount: 41.15, currency: 'USD', rate: 1.4119 } });
  add('2026-10-02', 'TICKETMASTER CA TORONTO ON', 164.5);
  add('2026-11-19', 'BEST BUY #937 GUELPH ON', 349.99);
  add('2026-11-24', 'AMZN MKTP CA*7Y2K0 WWW.AMAZON.CAON', -42.99);
  add('2026-07-09', 'SQ *QUICKCHARGE KIOSK TORONTO ON', 1.0);
  add('2026-10-15', 'PITA PIT #22 GUELPH ON', 13.45);
  add('2026-10-15', 'PITA PIT #22 GUELPH ON', 13.45);
  card.sort((a, b) => a.date.localeCompare(b.date));

  // statements: periods end on the 12th; pay in full except in two months
  const statements = [];
  const rows = [];
  let prev = 182.4, prevSt = null;
  for (let i = 0; i < 12; i++) {
    const pEnd = monthEnd12(start, i + 1);
    const pStart = i === 0 ? start : addDays(statements[i - 1].period.end, 1);
    const inP = card.filter(t => t.date >= pStart && t.date <= pEnd);
    const extra = [];
    if (prevSt) {
      const payDate = addDays(prevSt.period.end, 20);
      const partial = ['2026-04-12', '2026-05-12'].includes(prevSt.period.end);
      const pay = partial ? round2(Math.max(prevSt.minPayment, prevSt.newBalance * 0.4)) : prevSt.newBalance;
      extra.push({ date: payDate, desc: 'PAYMENT - THANK YOU', amount: -pay });
      if (partial) extra.push({ date: pEnd, desc: 'PURCHASE INTEREST', amount: round2((prevSt.newBalance - pay) * 0.2199 / 12 + prevSt.newBalance * 0.2199 / 365 * 20) });
    } else extra.push({ date: addDays(pStart, 8), desc: 'PAYMENT - THANK YOU', amount: -182.4 });
    if (i === 8) extra.push({ date: addDays(pStart, 3), desc: 'CASH BACK DOLLARS REDEMPTION', amount: -25 });
    const all = [...inP, ...extra].sort((a, b) => a.date.localeCompare(b.date));
    const net = round2(sum(all, t => t.amount));
    const newBalance = round2(prev + net);
    const st = {
      id: pEnd, file: `demo-statement-${pEnd}.pdf`, period: { start: pStart, end: pEnd }, dueDate: addDays(pEnd, 21),
      prevBalance: prev, payments: round2(-sum(all.filter(t => t.amount < 0), t => t.amount)), purchases: round2(sum(all.filter(t => t.amount > 0 && !/INTEREST/.test(t.desc)), t => t.amount)),
      interest: round2(sum(all.filter(t => /INTEREST/.test(t.desc)), t => t.amount)), fees: 0, newBalance, creditLimit: 3000, minPayment: round2(Math.max(10, newBalance * 0.03)),
    };
    st.check = reconcile(st, all);
    statements.push(st); prevSt = st; prev = newBalance;
    rows.push(...extra);
  }
  const cardAll = [...card, ...rows].sort((a, b) => a.date.localeCompare(b.date)).filter(t => t.date <= endDate);

  // chequing: card payments, rent, co-op pay, OSAP, Dad's e-transfers, debit buys
  const payments = rows.filter(t => t.desc.startsWith('PAYMENT'));
  for (const p of payments) cheq.push({ date: p.date, desc: 'TD VISA PREAUTH PYMT', amount: -p.amount });
  for (let d = start; d <= endDate; d = addDays(d, 1)) {
    const day = +d.slice(8);
    if (day === 1) cheq.push({ date: d, desc: 'SEND E-TFR ***R7Q LANDLORD', amount: 750 });
    if (coop(d) && new Date(d + 'T00:00:00Z').getUTCDay() === 5 && (daysBetween('2026-05-01', d) % 14) < 7) cheq.push({ date: d, desc: 'PAYROLL DEP CO-OP EMPLOYER', amount: -1684.2 });
    if (r() < 0.06) cheq.push({ date: d, desc: pick(['IDP PURCHASE - 4521 FARM BOY', 'IDP PURCHASE - 7734 TIM HORTONS', 'IDP PURCHASE - 1185 GUELPH TRANSIT', 'IDP PURCHASE - 2210 BULK BARN']), amount: between(4, 38) });
  }
  cheq.push({ date: '2026-01-06', desc: 'NSLSC OSAP DISBURSEMENT', amount: -3120 });
  cheq.push({ date: '2026-09-03', desc: 'NSLSC OSAP DISBURSEMENT', amount: -3120 });
  // Dad pays back most hardware runs a few days later
  const hd = card.filter(t => /HOME DEPOT/.test(t.desc));
  hd.forEach((t, i) => { if (i % 4 !== 3) cheq.push({ date: addDays(t.date, 3 + (i % 5)), desc: 'E-TRANSFER ***K7D AUTODEPOSIT', amount: -t.amount }); });
  cheq.sort((a, b) => a.date.localeCompare(b.date));
  let bal = 2450;
  for (const t of cheq) { bal = round2(bal - t.amount); t.balance = bal; }

  return {
    card: cardAll.map(t => ({ ...t, source: 'card' })),
    chequing: cheq.filter(t => t.date <= endDate).map(t => ({ ...t, source: 'chequing' })),
    statements,
    personRules: [{ merchant: 'Home Depot', person: 'Dad', share: 1 }],
  };
}

function monthEnd12(start, n) {
  const [y, m] = start.split('-').map(Number);
  let mm = m + n, yy = y;
  while (mm > 12) { mm -= 12; yy++; }
  // period n ends on the 12th of the month after its start
  const d = new Date(Date.UTC(yy, mm - 1, 12));
  return d.toISOString().slice(0, 10);
}
