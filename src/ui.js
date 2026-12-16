// Page controller: state, rendering, charts and events. Everything runs in this browser.
import { esc, fmt, pct, monthLabel, round2, sum, groupBy, monthKey, todayLocal, toDate, addDays, weekday, MONTH_NAMES } from './util.js';
import { CATEGORIES, CAT } from './categorize.js';
import { pdfToLines, parseTDStatement } from './parse-td-pdf.js';
import { detectCSV, parseTDRows, parseGeneric } from './parse-csv.js';
import { emptyState, addFile, removeFile, enrich, save, load, loadBackup, forget, prefsExport, prefsImport, saveTheme, loadTheme } from './store.js';
import { analyze, isSpend, own, defaultTerms } from './analyze.js';
import { CARDS, CARD, compareCards, verdict, KEY_LABEL, CHECKED, CARD_LINKS, FACT_CHECK } from './cards.js';
import { REGIONS, BENCH_SOURCES, compare as benchCompare, budgetsFrom } from './benchmarks.js';
import { PRESETS, DEFAULT_THEME, applyTheme } from './theme.js';
import { insights } from './insights.js';
import { cpiBasket, cpiCSV, transactionsCSV, reportHTML } from './extras.js';
import { demoData } from './demo-data.js';

{
const $ = s => document.querySelector(s);
const view = () => $('#view');
const TABS = [['overview', 'Overview'], ['spending', 'Spending'], ['review', 'Review'], ['subscriptions', 'Subscriptions'], ['save', 'Save'], ['cards', 'Cards'], ['credit', 'Credit'], ['data', 'Data']];
let PAL = applyTheme(loadTheme() || DEFAULT_THEME); // charts take their colours from the theme

let S = null, TX = [], A = null, CMP = null, V = null, DL = null, storageOK = true;
const ui = { tab: 'overview', tx: { q: '', cat: '', month: '', src: 'card', page: 0 }, merchSort: 'total', catPick: null, dowCat: 'all', whatif: {}, editing: null, forgetArm: false, pending: null, month: null, themeOpen: false, animated: {} };

const m = (v, o) => `<span class="m">${fmt(v, o)}</span>`;
const mn = (v, o) => `<span class="m" data-count="${v}" data-o="${o && o.cents ? 'c' : ''}">${fmt(v, o)}</span>`; // counts up on first show
const mc = v => m(v, { cents: true });
const catLabel = id => CAT[id]?.label || id;
const lower = s => s.charAt(0).toLowerCase() + s.slice(1);

// ---------------------------------------------------------------- boot
function start(hot) {
  const saved = load();
  if (saved === null) { try { localStorage.setItem('cc-analyzer.probe', '1'); localStorage.removeItem('cc-analyzer.probe'); } catch { storageOK = false; } }
  if (hot && hot.S) S = hot.S;
  else if (saved && saved.raw && saved.raw.length) S = saved;
  else { S = saved || emptyState(); loadDemo(); }
  PAL = applyTheme(loadTheme() || S.settings.theme || DEFAULT_THEME);
  if (hot && hot.ui) Object.assign(ui, hot.ui, { editing: null, forgetArm: false });
  ui.tab = tabFromHash();
  window.claude?.hot?.snapshot?.(() => ({ ui: { tab: ui.tab, tx: ui.tx, merchSort: ui.merchSort, dowCat: ui.dowCat, whatif: ui.whatif, month: ui.month }, S: storageOK ? null : S }));
  refresh();
  window.claude?.use?.('downloads').then(d => { DL = d; if (ui.tab === 'data') render(); }).catch(() => {});
}

function loadDemo() {
  const d = demoData();
  const keep = S.settings;
  Object.assign(S, emptyState(), { settings: keep, demo: true, personRules: d.personRules });
  addFile(S, { name: 'Sample card statements', kind: 'demo', source: 'card', transactions: d.card });
  addFile(S, { name: 'Sample chequing CSV', kind: 'demo', source: 'chequing', transactions: d.chequing });
  for (const st of d.statements) S.statements.push({ ...st, fileId: S.files[0].id });
  S.files[0].check = { ok: true, demo: true };
  S.budgets = { delivery: 120, dining: 180, shopping: 200 };
}

// Leaving sample mode: start from whatever was saved before (rules, budgets, settings), never from scratch.
function leaveDemo() {
  const saved = load();
  const keep = S.settings;
  S = saved ? { ...saved, settings: { ...saved.settings, theme: keep.theme ?? saved.settings.theme } } : { ...emptyState(), settings: keep };
  S.demo = false;
}

function refresh() {
  try {
    TX = enrich(S);
    A = analyze(TX, S.statements, S);
    CMP = A.cov ? compareCards(TX, A.cov.span, S.settings) : null;
    V = CMP ? verdict(CMP) : null;
  } catch (err) {
    console.error(err);
    view().innerHTML = `<section class="band s1"><div class="wrap"><h1>Something went wrong reading your data</h1><p class="lead">Your saved statements are untouched in this browser. Reload the page; if this keeps happening, export your rules on the Data tab and tell whoever maintains this page: ${esc(err.message || String(err))}</p></div></section>`;
    return;
  }
  if (!save(S)) storageOK = false;
  render();
}

function tabFromHash() { const h = location.hash.slice(1); return TABS.some(t => t[0] === h) ? h : 'overview'; }
addEventListener('hashchange', () => { ui.tab = tabFromHash(); render(); scrollTo(0, 0); });

// ---------------------------------------------------------------- shell
function render() {
  $('#tabs').innerHTML = TABS.map(([id, l]) => `<a href="#${id}" ${ui.tab === id ? 'aria-current="page"' : ''}>${l}</a>`).join('');
  const mine = S.demo ? load() : null;
  $('#demoBar').innerHTML = S.demo ? `<div class="demo"><span><b>Sample data.</b> A made-up student year on a TD Cash Back Visa. ${mine && mine.raw.length ? 'Your own statements are still saved.' : 'Drop your own statements anywhere to replace it.'}</span>${mine && mine.raw.length ? '<button class="btn sm" data-act="mine-back">Back to my data</button>' : '<button class="btn sm" data-act="add">Add my statements</button>'}</div>` : '';
  renderThemePanel();
  const R = { overview: rOverview, spending: rSpending, review: rReview, subscriptions: rSubs, save: rSave, cards: rCards, credit: rCredit, data: rData }[ui.tab];
  view().innerHTML = A.cov || ui.tab === 'data' ? R() : rEmpty();
  drawCharts();
  if (ui.tab === 'overview') countUp();
}

function renderThemePanel() {
  const el = $('#themePanel');
  if (!el) return;
  el.hidden = !ui.themeOpen;
  $('#themeBtn')?.setAttribute('aria-expanded', String(!!ui.themeOpen));
  if (!ui.themeOpen) { el.innerHTML = ''; return; }
  const cur = S.settings.theme || loadTheme() || DEFAULT_THEME;
  el.innerHTML = `<div class="wrap"><div class="save" style="align-items:center"><h3 style="margin:0">Page colours</h3><button class="btn sm" data-act="theme-close">Done</button></div>
    <div class="swatches">${PRESETS.map(p => `<button class="sw ${p.bg === cur.bg && p.accent === cur.accent ? 'on' : ''}" data-act="preset" data-id="${p.id}" aria-label="${esc(p.name)}" style="background:${p.bg}"><i style="background:${p.accent}"></i><span style="color:${p.bg === '#ffffff' || p.bg.startsWith('#f') || p.bg.startsWith('#e') ? '#14171c' : '#fff'}">${esc(p.name)}</span></button>`).join('')}</div>
    <div class="controls"><label class="ck">Background <input type="color" id="thBg" value="${esc(cur.bg)}" data-act="theme-pick"></label><label class="ck">Accent <input type="color" id="thAcc" value="${esc(cur.accent)}" data-act="theme-pick"></label><button class="btn sm" data-act="theme-reset">Reset to Deep sea</button></div>
    <p class="muted" style="margin:0">${PAL.adjusted ? 'Adjusted a little so text and charts stay readable. ' : ''}Saved in this browser. Charts switch to light or dark colours to match.</p></div>`;
}
function setTheme(t, persist = true) {
  PAL = applyTheme(t);
  const norm = { bg: PAL.bg, accent: PAL.accent };
  if (persist) { S.settings.theme = norm; saveTheme(norm); save(S); }
  drawCharts();
}

function rEmpty() {
  return `<section class="band s1"><div class="wrap"><h1>Drop your TD statements to start</h1>
  <p class="lead">PDF eStatements or EasyWeb CSV exports, as many months as you have. Files are read in this browser; nothing is uploaded.</p>
  ${dropZone()}</div></section>`;
}

function dropZone() {
  return `<div class="drop" id="dropZone"><h2>Drop PDF or CSV files here</h2><p class="muted" style="margin-inline:auto">TD credit card PDFs, EasyWeb CSVs for your card and chequing, or any bank CSV with a date, description and amount.</p>
  <div class="controls" style="justify-content:center"><button class="btn pri" data-act="add">Choose files</button>${S.demo ? '' : '<button class="btn" data-act="demo">Try the sample data</button>'}</div></div>`;
}

// ---------------------------------------------------------------- overview
function rOverview() {
  const cats = A.categories, top = cats.slice(0, 2);
  const share = sum(top, c => c.share);
  const fullN = A.months.filter(mm => mm.full).length;
  const othersTot = sum(A.others, o => o.total);
  const subsYear = sum(A.recurring.filter(r => r.active), r => r.yearly);
  const head = top.length >= 2 ? `You spend about ${m(A.avg)} a month on your card. ${esc(top[0].label)} and ${esc(lower(top[1].label))} are ${pct(share)} of it.` : `You spend about ${m(A.avg)} a month on your card.`;
  const sug = A.suggestions.slice(0, 3);
  const ins = insights(TX, A);
  const reg = S.settings.region || 'guelph';
  return `<section class="band s1"><div class="wrap">
    <h1 style="max-width:22ch">${head}</h1>
    <p class="lead">${fullN} full month${fullN === 1 ? '' : 's'} of statements, ${esc(fmtDate(A.cov.first))} to ${esc(fmtDate(A.cov.last))}. ${othersTot > 0 ? `This counts only your own spending; ${m(othersTot)} went to things you bought for others.` : ''}</p>
    <div class="hero" style="margin-top:20px">
      <div id="monthPanel">${monthPanel()}</div>
      <div><div class="legend"><span><i style="background:var(--own)"></i>Your spending</span>${othersTot > 0 ? '<span><i style="background:var(--oth)"></i>Bought for others</span>' : ''}<span><i style="border:1.5px dashed var(--sky);width:12px;height:10px"></i>Forecast</span><span class="dim">Tap a month to open it</span></div><div class="chart" id="cMonths" style="height:300px"></div></div>
    </div></div></section>
  ${ins.length ? `<section class="band s2" style="padding-block:28px"><div class="wrap">
    <div class="save" style="align-items:center"><h2 style="margin:0">Things you might not have noticed</h2><span class="controls" style="margin:0"><button class="btn sm" data-act="strip" data-d="-1" aria-label="Previous">‹</button><button class="btn sm" data-act="strip" data-d="1" aria-label="Next">›</button></span></div>
    <div class="strip" id="strip" tabindex="0" aria-label="Insights">${ins.map(i => `<article class="ins ${i.tone || ''}"><b class="m">${esc(i.big)}</b><h3>${esc(i.title)}</h3><p>${esc(i.body)}</p></article>`).join('')}</div>
  </div></section>` : ''}
  <section class="band s3"><div class="wrap">
    <div class="save" style="align-items:flex-end;gap:12px"><div><h2 style="margin:0">${benchHeadline(reg)}</h2><p class="muted" style="margin:.4em 0 0">Your average month against what a typical adult living alone spends${reg === 'ontario' ? ' in Ontario' : ` (Ontario figures, ${esc(REGIONS[reg].short)} grocery and transit costs)`}.</p></div>
      <label class="controls" style="margin:0">Compare with <select data-act="setting" data-key="region" aria-label="Region">${Object.entries(REGIONS).map(([k, r]) => `<option value="${k}" ${reg === k ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}</select></label></div>
    <div class="rows bench" style="margin-top:16px">${benchRows(reg)}</div>
    <p class="muted" style="margin-top:12px">Grocery line = cost of a basic healthy diet; transit line = the monthly fare cap; the rest = typical spending. <a href="#save">Turn these into budgets</a> · <a href="#benchmarks" data-act="benchsrc">How these are worked out</a></p>
    ${ui.benchOpen ? benchSources() : ''}
  </div></section>
  <section class="band s2"><div class="wrap figs">
    ${figure('Interest & fees paid', A.interestFees.interest + A.interestFees.fees, '#credit', 'See credit', A.interestFees.interest + A.interestFees.fees > 0)}
    ${figure('Subscriptions & bills a year', subsYear, '#subscriptions', `${A.recurring.filter(r => r.active).length} active`)}
    ${figure('Bought for others', othersTot, '#data', othersTot ? `${m(sum(A.others, o => o.owed))} not marked paid back` : 'Tag purchases in Data')}
    ${figure(V && V.switch ? `More a year with ${V.pick.card.name}` : 'Best card vs your TD card', V ? V.gain : 0, '#cards', 'Compare cards')}
  </div></section>
  <section class="band s3"><div class="wrap grid2">
    <div><h2>Ways to spend less</h2><ul class="list">${sug.map(sugItem).join('') || '<li><p>Nothing stands out. Nice.</p></li>'}</ul><p style="margin-top:12px"><a href="#save">All suggestions and budgets</a></p></div>
    <div><h2>Where it goes</h2><div class="rows">${catRows(cats.slice(0, 7), true)}</div><p style="margin-top:12px"><a href="#spending">Spending by category and merchant</a></p></div>
  </div></section>`;
}

function avgByCat() { return Object.fromEntries(A.categories.map(c => [c.id, c.perMonth])); }
function benchHeadline(reg) {
  const b = benchCompare(avgByCat(), reg);
  const where = REGIONS[reg].short;
  if (!b.overCount) return `You're at or under typical spending in ${esc(where)}`;
  return `About ${m(b.overMonthly)} a month over typical in ${b.overCount} categor${b.overCount === 1 ? 'y' : 'ies'} — ${m(b.overMonthly * 12)} a year`;
}
function benchRows(reg) {
  const b = benchCompare(avgByCat(), reg);
  return b.rows.map(r => {
    const max = Math.max(r.yours, r.target) * 1.15 || 1;
    const w = r.yours / max * 100, tx = r.target / max * 100;
    const kind = r.healthy ? 'healthy diet' : r.cap ? 'fare cap' : 'typical';
    const diff = r.over ? `<span class="warn">+${m(r.diff)}</span>` : r.diff < -5 ? `<span class="good">${m(-r.diff)} under</span>` : '<span class="dim">on par</span>';
    return `<div class="row brow" title="${esc(r.note || '')}"><span>${esc(r.label)}<div class="badge">${kind} ${m(r.target)}/mo · ${esc(r.year)}</div></span>
      <span class="btrack"><span class="bar" style="display:block;width:${w.toFixed(1)}%;background:${r.over ? 'var(--pink)' : 'var(--own)'}"></span><span class="bmark" style="left:${tx.toFixed(1)}%"></span></span>
      <span class="val">${m(r.yours)}<span class="dim">/mo</span><div class="badge">${diff}</div></span></div>`;
  }).join('');
}
function benchSources() {
  return `<div id="benchmarks" style="margin-top:16px;padding:16px 20px;border:1px solid var(--line);border-radius:14px"><h3>How these are worked out</h3>
  <p>Typical spending is Statistics Canada's latest survey of what one-person households spend (2023, revised September 2026), scaled to Ontario using Ontario's average household spending in each category. The grocery line is the cost of a basic healthy diet from local public health price checks (Guelph May 2025, Toronto 2026), worked out for one person from the family-of-four basket the way Ontario health units do (about 35%). Eating out uses Restaurants Canada's 2025 per-person figure. Transit uses each city's 2026 monthly fare cap.</p>
  <p class="muted">Prices have risen since 2023 — grocery prices alone are up about a third since 2020 — so treat the 2023 lines as a floor. These compare your card only; anything you pay by debit or cash isn't counted unless you add your chequing CSV.</p>
  <ul>${BENCH_SOURCES.map(x => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.name)}</a></li>`).join('')}</ul></div>`;
}

function monthPanel() {
  const f = A.forecast;
  if (!ui.month) {
    const lastFull = [...A.months].reverse().find(mm => mm.full);
    const delta = lastFull ? lastFull.own - A.avg : 0;
    return `<div class="big">${mn(A.avg)}</div><div class="muted">your average month${lastFull ? ` · ${esc(monthLabel(lastFull.month, true))} was ${m(Math.abs(delta))} ${delta >= 0 ? 'above' : 'below'} it` : ''}</div>
      ${f ? `<p style="margin-top:16px">Next month at your recent pace: <b>${m(f.next)}</b> <span class="muted">(likely ${m(f.low)}–${m(f.high)})</span>. ${esc(String(f.year))} ends near <b>${m(f.yearEnd)}</b>.</p>` : ''}
      <button class="btn sm" data-act="month" data-k="${lastFull ? lastFull.month : A.months[A.months.length - 1].month}">Open ${esc(monthLabel(lastFull ? lastFull.month : A.months[A.months.length - 1].month, true))}</button>`;
  }
  const i = A.months.findIndex(x => x.month === ui.month), mo = A.months[i];
  if (!mo) { ui.month = null; return monthPanel(); }
  const delta = mo.own - A.avg;
  const cats = Object.entries(mo.byCat).filter(([, v]) => v > 0.5).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const max = cats.length ? cats[0][1] : 1;
  const list = TX.filter(t => isSpend(t) && t.amount > 0 && monthKey(t.date) === mo.month);
  const bigT = [...list].sort((a, b) => own(b) - own(a))[0];
  const merch = [...groupBy(list, t => t.merchant).entries()].map(([k, l]) => [k, sum(l, own)]).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return `<div class="controls" style="margin:0 0 8px"><button class="btn sm" data-act="mstep" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Previous month">‹</button><b style="font-size:18px">${esc(monthLabel(mo.month, true))}${mo.full ? '' : ' (partial)'}</b><button class="btn sm" data-act="mstep" data-d="1" ${i === A.months.length - 1 ? 'disabled' : ''} aria-label="Next month">›</button><button class="btn sm" data-act="month" data-k="">All months</button></div>
    <div class="big">${m(mo.own)}</div><div class="muted">${m(Math.abs(delta))} ${delta >= 0 ? 'above' : 'below'} your average · ${mo.count} purchases${mo.others ? ` · ${m(mo.others)} for others` : ''}</div>
    <div class="rows" style="margin-top:12px">${cats.map(([id, v]) => `<div class="row"><span>${esc(catLabel(id))}</span><span><span class="bar" style="display:block;width:${(v / max * 100).toFixed(1)}%"></span></span><span class="val">${m(v)}</span></div>`).join('')}</div>
    <p style="margin-top:12px">${merch.length ? `Top: ${merch.map(([k, v]) => `${esc(k)} ${m(v)}`).join(' · ')}.` : ''}${bigT ? ` Biggest: ${esc(bigT.merchant)} ${mc(own(bigT))} on ${esc(fmtDate(bigT.date))}.` : ''}</p>`;
}

// numbers count up the first time the overview shows (skipped when motion is reduced)
function countUp() {
  if (ui.animated.count || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  ui.animated.count = true;
  view().querySelectorAll('[data-count]').forEach(el => {
    const to = +el.dataset.count, cents = el.dataset.o === 'c', t0 = performance.now(), dur = 900;
    const step = now => { const k = Math.min(1, (now - t0) / dur), e = 1 - (1 - k) ** 3; el.textContent = fmt(to * e, { cents }); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}

function figure(label, v, href, link, warn) {
  return `<div class="fig"><span>${esc(label)}</span><b class="${warn ? 'warn' : ''}">${m(v)}</b><a href="${href}">${link}</a></div>`;
}
function sugItem(s) {
  return `<li><div class="save"><h3 class="${s.tone === 'warn' ? 'warn' : ''}">${esc(s.title)}</h3>${s.savings > 1 ? `<span class="amt">${m(s.savings)}<span class="muted" style="font-size:14px"> ${s.once ? 'once' : '/ yr'}</span></span>` : ''}</div><p>${esc(s.body)}</p></li>`;
}
function catRows(list, clickable) {
  const max = Math.max(...list.map(c => c.perMonth), 1);
  return list.map(c => {
    const inner = `<span>${esc(c.label)}</span><span><span class="bar" style="display:block;width:${(c.perMonth / max * 100).toFixed(1)}%"></span></span><span class="val">${m(c.perMonth)}<span class="dim"> /mo</span></span>`;
    return clickable ? `<button class="row" data-act="catpick" data-id="${c.id}" aria-pressed="${ui.catPick === c.id}">${inner}</button>` : `<div class="row">${inner}</div>`;
  }).join('');
}
function fmtDate(d) { const [y, mo, da] = d.split('-').map(Number); return `${MONTH_NAMES[mo - 1].slice(0, 3)} ${da}, ${y}`; }

// ---------------------------------------------------------------- spending
function rSpending() {
  const c0 = A.categories[0];
  const merch = [...A.merchants].sort((a, b) => ui.merchSort === 'visits' ? b.count - a.count : b.total - a.total).filter(x => !ui.catPick || x.category === ui.catPick).slice(0, 14);
  const terms = A.terms;
  return `<section class="band s1"><div class="wrap">
    <h1>${esc(c0.label)} is your biggest category at ${m(c0.perMonth)} a month</h1>
    <p class="lead">Each bar is a month of your own spending, split into your top categories.</p>
    <div class="legend" id="catLegend"></div><div class="chart" id="cCats" style="height:300px"></div></div></section>
  <section class="band s2"><div class="wrap grid2">
    <div><h2>Categories</h2><p class="muted">Average per month. Pick one to see its merchants.</p><div class="rows">${catRows(A.categories, true)}</div>
      <p style="margin-top:16px">Purchases under $${A.small.limit}: ${A.small.count} of them, ${m(A.small.perMonth)} a month.</p></div>
    <div><h2>${ui.catPick ? esc(catLabel(ui.catPick)) + ' merchants' : 'Top merchants'}</h2>
      <div class="controls"><button class="btn sm ${ui.merchSort === 'total' ? 'on' : ''}" data-act="msort" data-v="total">By total</button><button class="btn sm ${ui.merchSort === 'visits' ? 'on' : ''}" data-act="msort" data-v="visits">By visits</button>${ui.catPick ? '<button class="btn sm" data-act="catpick" data-id="">All categories</button>' : ''}</div>
      <table class="stack"><thead><tr><th>Merchant</th><th class="n">Visits</th><th class="n">Average</th><th class="n">Total</th></tr></thead><tbody>
      ${merch.map(x => `<tr><td><a href="#data" data-act="showm" data-m="${esc(x.merchant)}">${esc(x.merchant)}</a><div class="badge">${esc(catLabel(x.category))}</div></td><td class="n">${x.count}</td><td class="n">${mc(x.avg)}</td><td class="n">${m(x.total)}</td></tr>`).join('')}
      </tbody></table></div>
  </div></section>
  <section class="band s3"><div class="wrap">
    <h2>When you spend</h2><p class="muted">Each square is a day; brighter means more.</p>
    <div class="chart" id="cHeat" style="height:170px"></div>
    <div class="grid2" style="margin-top:28px">
      <div><h3>Average by day of week</h3><div class="controls"><label for="dowCat" class="muted">Category</label><select id="dowCat" data-act="dowcat"><option value="all">All spending</option>${A.categories.map(c => `<option value="${c.id}" ${ui.dowCat === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select></div><div class="rows" id="dowRows">${dowRows()}</div></div>
      <div><h3>By term</h3><p class="muted">Average month in each term. Rename terms or mark co-op terms in Data.</p><div class="rows">${termRows(terms)}</div></div>
    </div></div></section>`;
}

function dowRows() {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const vals = A.calendar.dow.map(d => ui.dowCat === 'all' ? d.avg : (d.byCat[ui.dowCat] || 0));
  const max = Math.max(...vals, 0.01);
  const order = [1, 2, 3, 4, 5, 6, 0];
  return order.map(i => `<div class="row"><span>${names[i]}</span><span><span class="bar" style="display:block;width:${(vals[i] / max * 100).toFixed(1)}%"></span></span><span class="val">${mc(vals[i])}</span></div>`).join('');
}
function termRows(terms) {
  if (!terms.length) return '<p class="muted">Not enough months yet.</p>';
  const max = Math.max(...terms.map(t => t.avg), 1);
  return terms.map(t => `<div class="row"><span>${esc(t.label)}${t.kind === 'coop' ? ' <span class="chip s">co-op</span>' : ''}${t.fullMonths < 4 ? ' <span class="dim">(partial)</span>' : ''}</span><span><span class="bar" style="display:block;width:${(t.avg / max * 100).toFixed(1)}%;background:${t.kind === 'coop' ? 'var(--oth)' : 'var(--own)'}"></span></span><span class="val">${m(t.avg)}</span></div>`).join('');
}

// ---------------------------------------------------------------- review
function rReview() {
  const n = A.review.length + A.outliers.length + A.dups.length;
  return `<section class="band s1"><div class="wrap">
    <h1>${n ? `${n} charge${n === 1 ? '' : 's'} worth a second look` : 'Nothing unusual on your card'}</h1>
    <p class="lead">Unfamiliar merchants, unusually large charges and possible double charges. Mark the ones you recognize and they won't come back.</p>
    <div class="grid2"><div><h2>Did you make this?</h2><ul class="list">${A.review.map(r => `<li><div class="save"><h3>${esc(r.merchant)}</h3><span class="amt">${mc(r.total)}</span></div><p>${esc(r.reasons.join(' · '))} · ${r.count} charge${r.count > 1 ? 's' : ''}, last ${esc(fmtDate(r.last))}</p><p class="dim" style="font-size:14px">${esc(r.desc)}</p><div class="controls" style="margin:8px 0 0"><button class="btn sm" data-act="mine" data-m="${esc(r.merchant)}">Yes, that was me</button><a class="btn sm" href="#data" data-act="showm" data-m="${esc(r.merchant)}">See it</a></div></li>`).join('') || '<li><p>Every merchant looks familiar.</p></li>'}</ul></div>
    <div><h2>Possible double charges</h2><ul class="list">${A.dups.map(d => `<li><div class="save"><h3 class="warn">${esc(d.merchant)}</h3><span class="amt">${mc(d.amount)}</span></div><p>Charged on ${esc(fmtDate(d.a.date))} and ${esc(fmtDate(d.b.date))} with no refund. If you only bought once, call TD to dispute it.</p></li>`).join('') || '<li><p>None found.</p></li>'}</ul></div></div>
  </div></section>
  <section class="band s2"><div class="wrap"><h2>Unusually large charges</h2><p class="muted">Compared with your typical charge in the same category.</p>
    <table class="stack"><thead><tr><th>Date</th><th>Merchant</th><th>Why</th><th class="n">Amount</th></tr></thead><tbody>
    ${A.outliers.slice(0, 20).map(o => `<tr><td>${esc(fmtDate(o.tx.date))}</td><td>${esc(o.tx.merchant)}<div class="badge">${esc(catLabel(o.tx.category))}</div></td><td>${esc(o.reason)}${o.typical ? ` <span class="dim">(typical ${mc(o.typical)})</span>` : ''}</td><td class="n">${mc(o.tx.amount)}</td></tr>`).join('') || '<tr><td colspan="4">None.</td></tr>'}
    </tbody></table></div></section>
  <section class="band s3"><div class="wrap grid2">
    <div><h2>Expensive months</h2><ul class="list">${A.spikes.map(s => `<li><div class="save"><h3>${esc(monthLabel(s.month, true))}</h3><span class="amt">${m(s.extra, { sign: true })}</span></div><p>${m(s.own)} against a typical ${m(s.typical)}${s.drivers.length ? `, mostly ${s.drivers.map(d => `${esc(lower(catLabel(d.id)))} (+${m(d.extra)})`).join(' and ')}` : ''}.</p></li>`).join('') || '<li><p>No month ran more than 25% over your usual.</p></li>'}</ul></div>
    <div><h2>New merchants this month</h2><ul class="list">${A.newMerchants.slice(0, 10).map(x => `<li><div class="save"><h3>${esc(x.merchant)}</h3><span class="amt">${mc(x.total)}</span></div><p>First seen ${esc(fmtDate(x.first))} · ${esc(catLabel(x.category))} · ${x.count} charge${x.count > 1 ? 's' : ''}</p></li>`).join('') || '<li><p>None in the last month.</p></li>'}</ul></div>
  </div></section>`;
}

// ---------------------------------------------------------------- subscriptions
function rSubs() {
  const act = A.recurring.filter(r => r.active), stopped = A.recurring.filter(r => !r.active);
  const yearly = sum(act, r => r.yearly);
  const row = r => `<tr><td>${esc(r.merchant)}<div class="badge">${esc(catLabel(r.category))}</div></td><td>${esc(r.cadence)}</td><td class="n">${mc(r.amount)}</td><td class="n">${m(r.yearly)}</td><td>${esc(fmtDate(r.last))}</td><td>${r.increase ? `<span class="chip p">Up from ${mc(r.increase.from)}</span>` : ''}${r.active ? '' : '<span class="chip">Stopped</span>'}</td></tr>`;
  const head = '<thead><tr><th>Merchant</th><th>Billed</th><th class="n">Amount</th><th class="n">A year</th><th>Last charge</th><th></th></tr></thead>';
  return `<section class="band s1"><div class="wrap">
    <h1>${act.length} subscriptions and bills cost ${m(yearly)} a year</h1>
    <p class="lead">Charges that repeat on a schedule. That's ${m(yearly / 12)} a month before you buy anything.</p>
    <div class="chart" id="cSubs" style="height:${Math.max(120, act.length * 34 + 20)}px"></div>
  </div></section>
  <section class="band s2"><div class="wrap"><h2>All recurring charges</h2><table class="stack">${head}<tbody>${act.map(row).join('')}</tbody></table>
  ${stopped.length ? `<h3 style="margin-top:28px">Stopped</h3><p class="muted">These used to repeat but haven't been charged lately.</p><table class="stack">${head}<tbody>${stopped.map(row).join('')}</tbody></table>` : ''}</div></section>`;
}

// ---------------------------------------------------------------- save (suggestions, what-if, budgets)
function rSave() {
  const total = sum(A.suggestions.filter(s => s.id !== 'spike'), s => s.savings);
  const cats = A.categories.filter(c => c.id !== 'other').slice(0, 8);
  const b = A.budget;
  return `<section class="band s1"><div class="wrap">
    <h1>You could keep about ${m(total)} a year</h1><p class="lead">Ranked by how much each change is worth. Estimates use your own averages.</p>
    <ul class="list">${A.suggestions.map(sugItem).join('')}</ul></div></section>
  <section class="band s2"><div class="wrap"><h2>What if you cut back?</h2><p class="muted">Drag to see what trimming a category is worth in a year.</p>
    <div class="k" id="whatif">${cats.map(c => `<div><label for="wi-${c.id}" style="display:flex;justify-content:space-between;gap:8px"><span>${esc(c.label)}</span><span><span id="wv-${c.id}">${ui.whatif[c.id] || 0}%</span> · ${m(c.perMonth)}/mo</span></label><input type="range" id="wi-${c.id}" min="0" max="100" step="5" value="${ui.whatif[c.id] || 0}" data-act="whatif" data-id="${c.id}" data-pm="${c.perMonth}"></div>`).join('')}</div>
    <p style="font-size:22px;margin-top:20px">Saved in a year: <b id="wiTotal">${m(whatifTotal())}</b></p></div></section>
  <section class="band s3"><div class="wrap"><h2>Monthly budgets</h2><p class="muted">Set a monthly target for any category. Blank means no budget. The suggestion in grey is your average.</p>
    <div class="controls"><button class="btn" data-act="bench-budgets">Use ${esc(REGIONS[S.settings.region || 'guelph'].short)} benchmarks as budgets</button><button class="btn" data-act="clear-budgets">Clear budgets</button><span class="dim">Benchmarks: healthy-diet groceries, typical spending for the rest (see Overview).</span></div>
    <div class="k">${CATEGORIES.filter(c => A.categories.some(x => x.id === c.id)).map(c => { const avg = A.categories.find(x => x.id === c.id).perMonth; return `<label style="display:flex;justify-content:space-between;align-items:center;gap:10px">${esc(c.label)}<input type="number" min="0" step="10" inputmode="decimal" id="bud-${c.id}" style="width:7em" placeholder="${Math.round(avg)}" value="${S.budgets[c.id] ?? ''}" data-act="budget" data-id="${c.id}"></label>`; }).join('')}</div>
    ${b ? budgetView(b) : ''}</div></section>`;
}
function whatifTotal() { return sum(A.categories, c => c.perMonth * 12 * (ui.whatif[c.id] || 0) / 100); }
function budgetView(b) {
  const L = b.latest;
  const pace = b.pace.map(p => { const ratio = p.budget ? p.projected / p.budget : 0; return `<div><div style="display:flex;justify-content:space-between;gap:8px"><span>${esc(catLabel(p.id))}</span><span>${m(p.spent)} of ${m(p.budget)}</span></div><div class="meter"><i class="${ratio > 1 ? 'over' : ''}" style="width:${Math.min(100, p.spent / p.budget * 100).toFixed(1)}%"></i></div><small class="${ratio > 1 ? 'warn' : ''}">${L.full ? (p.spent > p.budget ? `Over by ${m(p.spent - p.budget)}` : `${m(p.budget - p.spent)} left`) : `On pace for ${m(p.projected)}`}</small></div>`; }).join('');
  const hist = b.rows.slice(-12);
  return `<h3 style="margin-top:28px">${esc(monthLabel(L.month, true))}${L.full ? '' : ' so far'}</h3><div class="k">${pace}</div>
  <h3 style="margin-top:28px">Past months</h3><div class="scroll"><table><thead><tr><th>Category</th>${hist.map(r => `<th class="n">${esc(monthLabel(r.month))}</th>`).join('')}</tr></thead><tbody>
  ${b.ids.map(id => `<tr><td>${esc(catLabel(id))}</td>${hist.map(r => { const c = r.cats.find(x => x.id === id); const over = c.spent > c.budget; return `<td class="n ${over ? 'warn' : ''}">${m(c.spent)}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div><p class="muted">Pink means over budget that month.</p>`;
}

// ---------------------------------------------------------------- cards
function rCards() {
  const s = S.settings, p = V.pick, base = CMP.base;
  const head = V.switch ? `Switch to the ${esc(p.card.name)}: about ${m(V.gain)} more a year` : `Keep your TD card for now — nothing you can get beats it by more than $25 a year`;
  const rows = CMP.rows;
  const maxAbs = Math.max(...rows.map(r => Math.abs(r.vsTD)), 1);
  const combo = V.comboNow || V.combo;
  const keyList = ks => { const o = ks.filter(k => k !== 'base').map(k => KEY_LABEL[k] || k); if (ks.includes('base')) o.push('everything else'); return o.length > 1 ? o.slice(0, -1).join(', ') + ' and ' + o[o.length - 1] : o.join(''); };
  const comboTxt = c => `<b>${esc(CARD[c.a].name)}</b> for ${esc(keyList(c.aKeys))}; <b>${esc(CARD[c.b].name)}</b> for ${esc(keyList(c.bKeys))}`;
  return `<section class="band s1"><div class="wrap">
    <h1 style="max-width:26ch">${head}</h1>
    <p class="lead">Every card below replays your ${A.cov.span < 45 ? 'last month' : `last ${Math.round(A.cov.span / 30.44)} months`} of charges (${m(CMP.annualSpend)} a year, purchases for others included since they earn rewards too). Net = rewards − fees − foreign exchange fees. Your TD card earns ${m(base.rewards)} a year.${A.cov.span < 90 ? ' With under three months of data these are rough; add more statements to firm them up.' : ''}${V.best && V.best !== V.bestNow && V.best.vsTD > (V.bestNow?.vsTD ?? -1e9) ? ` If your income grows, the ${esc(V.best.card.name)} would be worth ${m(V.best.vsTD)} more a year.` : ''}</p>
    <div class="rows" style="margin-top:20px">${rows.map(r => `<div class="row crow"><span>${esc(r.card.name)}${r.card.current ? ' <span class="chip s">yours</span>' : ''}<div class="badge ${r.elig.ok === true ? '' : 'warn'}">${esc(r.elig.label)}</div>${cardLinks(r.card.id)}</span><span class="bars" style="display:grid;grid-template-columns:1fr 1fr;align-items:center">${divBar(r.vsTD, maxAbs)}</span><span class="val">${m(r.vsTD, { sign: true })}<div class="badge">${m(r.net)} net</div></span></div>`).join('')}</div>
  </div></section>
  <section class="band s2"><div class="wrap grid2">
    <div><h2>Best two-card wallet</h2>${combo ? `<p>${comboTxt(combo)}: <b>${m(combo.net)}</b> a year, ${m(combo.net - base.net, { sign: true })} over your TD card alone.</p>${V.combo && V.comboNow && V.combo !== V.comboNow ? `<p class="muted">With any card, including ones that need more income: ${comboTxt(V.combo)}, ${m(V.combo.net)} a year.</p>` : ''}` : '<p>Not enough data yet.</p>'}
      <p class="muted">Two no-fee cards often beat one card with a fee. Each purchase goes to whichever card pays more on it.</p></div>
    <div><h2>First year, with welcome bonuses</h2><table class="stack"><thead><tr><th>Card</th><th class="n">Bonus</th><th class="n">Year one</th></tr></thead><tbody>
      ${[...rows].filter(r => r.welcome > 0).sort((a, b) => b.firstYear - a.firstYear).slice(0, 8).map(r => `<tr><td>${esc(r.card.name)}${r.elig.ok === true ? '' : ' <span class="badge warn">needs more income</span>'}<div class="badge">${esc(r.card.welcome.text)}</div></td><td class="n">${m(r.welcome)}</td><td class="n">${m(r.firstYear)}</td></tr>`).join('')}</tbody></table>
      <p class="muted">Bonuses are estimated from your average month and change often; check the issuer page before applying.</p></div>
  </div></section>
  <section class="band s3"><div class="wrap grid2">
    <div><h2>Fact-check before you apply</h2><p>Rates, fees and welcome offers change often. Before applying, open the card's official page (linked on every card above) and confirm:</p>
      <ul class="checks">${FACT_CHECK.checklist.map(c => `<li>${esc(c)}</li>`).join('')}</ul></div>
    <div><h2>Independent tools</h2><p>The Government of Canada's comparison tool lists fees, rates and rewards for most Canadian cards, and doesn't promote any of them.</p>
      <ul class="list">${FACT_CHECK.tools.map(([n, u]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)} ↗</a></li>`).join('')}</ul>
      <p class="muted" style="margin-top:12px">Terms on this page were checked ${esc(fmtDate(CHECKED))}. Review sites may earn a referral fee; the issuer's page is the one that counts.</p></div>
  </div></section>
  <section class="band s2"><div class="wrap"><h2>Assumptions</h2>
    <div class="k">
      <label class="ck"><input type="checkbox" data-act="setting" data-key="pointMode" data-on="travel" data-off="cash" ${s.pointMode === 'travel' ? 'checked' : ''}> Value points at travel rates (Amex 2¢, Avion 1¢)</label>
      <label class="ck"><input type="checkbox" data-act="setting" data-key="wsWaiver" ${s.wsWaiver ? 'checked' : ''}> I'd direct-deposit $4,000+/month to Wealthsimple (fee waived)</label>
      <label class="ck"><input type="checkbox" data-act="setting" data-key="rbcStudent" ${s.rbcStudent ? 'checked' : ''}> I have an RBC student account (ION+ fee rebated)</label>
      <label class="ck"><input type="checkbox" data-act="setting" data-key="tangerineSavings" ${s.tangerineSavings ? 'checked' : ''}> Tangerine cash back to a Tangerine savings account (3rd category)</label>
      <label><span>Share of spending where Amex isn't accepted: <b id="amexV">${Math.round(s.amexShare * 100)}%</b></span><input type="range" min="0" max="50" step="5" value="${Math.round(s.amexShare * 100)}" data-act="setting" data-key="amexShare" data-scale="0.01"></label>
      <label style="display:flex;justify-content:space-between;align-items:center;gap:10px">Personal income, optional<input type="number" min="0" step="1000" inputmode="numeric" id="incomeIn" style="width:10em" placeholder="e.g. 45000" value="${s.income ?? ''}" data-act="setting" data-key="income" data-num="1"></label>
    </div><p class="muted">Income stays in this browser and only decides the eligibility badges. Amex purchases that can't go on Amex are counted on your TD card.</p>
    <h2 style="margin-top:32px">Card details</h2>
    ${rows.map(r => cardDetail(r)).join('')}
    <p class="muted" style="margin-top:16px">Terms checked ${esc(CHECKED)} from issuer pages and reviews linked on each card. Rates change; verify before applying.</p>
  </div></section>`;
}
function cardLinks(id) {
  const L = CARD_LINKS[id];
  if (!L) return '';
  const items = [[`Official page`, L.official], ...(L.terms ? [['Terms', L.terms]] : []), ...L.reviews];
  return `<div class="links">${items.map(([n, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)}${n === 'Official page' ? ' ↗' : ''}</a>`).join('<span aria-hidden="true"> · </span>')}</div>`;
}
function divBar(v, max) {
  const w = Math.abs(v) / max * 100;
  return v >= 0 ? `<span></span><span style="border-left:1px solid var(--axis);height:14px;display:flex;align-items:center"><span style="display:block;height:10px;width:${w.toFixed(1)}%;background:var(--own);border-radius:0 4px 4px 0"></span></span>`
    : `<span style="height:14px;display:flex;align-items:center;justify-content:flex-end"><span style="display:block;height:10px;width:${w.toFixed(1)}%;background:var(--neg);border-radius:4px 0 0 4px"></span></span><span style="border-left:1px solid var(--axis);height:14px"></span>`;
}
function cardDetail(r) {
  const c = r.card;
  const by = Object.entries(r.byKey).filter(([, v]) => Math.abs(v) >= 0.5).sort((a, b) => b[1] - a[1]);
  return `<details style="border-bottom:1px solid var(--line)"><summary><span style="flex:1">${esc(c.name)}</span><span class="val">${m(r.net)} net</span></summary>
    <div style="padding:0 0 16px"><p>${esc(c.summary)}</p>
    <p class="muted">Fee ${c.fee.annual ? `${m(c.fee.annual, { cents: true })}/yr${c.fee.monthly ? ` (${m(c.fee.monthly, { cents: true })}/month)` : ''}${c.fee.firstYearWaived ? ', first year rebated' : ''}${c.fee.waiverText ? `. ${esc(c.fee.waiverText)}` : ''}` : '$0'} · FX fee ${pct(c.fx, 1)} · ${esc(c.eligibility.text)}${c.chosen || r.chosen ? ` · Picked categories: ${esc((r.chosen || []).map(k => KEY_LABEL[k]).join(', '))}` : ''}</p>
    <p>Rewards ${m(r.rewards)} − fee ${m(r.fee)} − FX ${m(r.fx)} = <b>${m(r.net)}</b> a year.${by.length ? ` Biggest earners: ${by.slice(0, 4).map(([k, v]) => `${esc(KEY_LABEL[k] || k)} ${m(v)}`).join(', ')}.` : ''}</p>
    ${c.fxNote ? `<p class="muted">${esc(c.fxNote)}</p>` : ''}${c.welcome ? `<p>Welcome offer we used: ${esc(c.welcome.text)}.</p>` : ''}<p>Where these numbers came from: <a href="${esc(c.source)}" target="_blank" rel="noopener">source</a> · ${cardLinks(c.id).replace('<div class="links">', '<span class="links">').replace(/<\/div>$/, '</span>')}</p></div></details>`;
}

// ---------------------------------------------------------------- credit
function rCredit() {
  const ch = A.credit, rows = ch.rows;
  const iF = A.interestFees;
  if (ch.source === 'none') return `<section class="band s1"><div class="wrap"><h1>Add PDF statements to see credit health</h1><p class="lead">Balances, limits, minimum payments and due dates are printed on the PDF statements. The CSV export doesn't include them.</p></div></section>`;
  if (ch.source === 'csv') {
    return `<section class="band s1"><div class="wrap"><h1>Your balance month by month</h1><p class="lead">From the CSV balance column. Add PDF statements for utilization, minimum payments and due dates.</p>
    <table class="stack"><thead><tr><th>Month</th><th class="n">Month-end balance</th><th class="n">Highest</th><th class="n">Paid</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(monthLabel(r.id, true))}</td><td class="n">${mc(r.balance)}</td><td class="n">${mc(r.peak)}</td><td class="n">${mc(r.paid)}</td></tr>`).join('')}</tbody></table></div></section>`;
  }
  const done = rows.filter(r => ['paid in full', 'partly paid', 'minimum only', 'nothing due'].includes(r.status));
  const full = done.filter(r => r.status === 'paid in full' || r.status === 'nothing due').length;
  const avgU = rows.filter(r => r.util != null);
  const u = avgU.length ? sum(avgU, r => r.util) / avgU.length : null;
  const last = A.cov.last;
  return `<section class="band s1"><div class="wrap">
    <h1>${full === done.length ? `You paid every statement in full` : `You paid ${full} of ${done.length} statements in full`}${iF.interest > 0 ? `; interest cost ${m(iF.interest)}` : ''}</h1>
    <p class="lead">Paying the full statement balance by the due date means no interest. Keeping the statement balance under 30% of your limit${u != null ? ` (you average ${pct(u)})` : ''} helps your credit score, which matters when you apply for a better card.</p>
    <div class="rows">${rows.map(r => { const w = r.util != null ? Math.min(r.util, 1) * 100 : 0; const pend = r.status === 'unknown' && r.due && r.due >= last; return `<div class="row urow"><span>${esc(fmtDate(r.end))}<div class="badge">${m(r.balance)}${r.limit ? ` of ${m(r.limit)}` : ''}</div></span><span class="bars" style="position:relative;height:14px"><span style="display:block;height:10px;margin-top:2px;width:${w.toFixed(1)}%;background:${r.util > 0.3 ? 'var(--pink)' : 'var(--own)'};border-radius:0 4px 4px 0"></span><span style="position:absolute;left:30%;top:-4px;bottom:-4px;border-left:2px dashed #fff"></span></span><span class="val">${r.util != null ? pct(r.util) : '—'} <span class="chip ${r.status === 'paid in full' ? 'g' : r.status === 'unknown' ? '' : 'p'}">${esc(pend ? `due ${fmtDate(r.due)}` : r.status)}</span></span></div>`; }).join('')}</div>
    <p class="muted" style="margin-top:8px">Dashed line: 30% of your limit.</p></div></section>
  <section class="band s2"><div class="wrap grid2">
    <div><h2>Interest and fees</h2><p>Interest ${m(iF.interest, { cents: true })} · fees ${m(iF.fees, { cents: true })}${iF.cashAdv ? ` · cash advances ${mc(iF.cashAdv)} (these charge interest from day one)` : ''}.</p>${iF.interest > 0 ? `<p>Interest showed up in ${esc(iF.interestMonths.map(k => monthLabel(k, true)).join(' and '))}, right after statements that weren't paid in full.</p>` : '<p>No interest. Keep paying the full balance.</p>'}</div>
    <div><h2>Upcoming</h2>${(() => { const r = rows[rows.length - 1]; return r ? `<p>Latest statement ${esc(fmtDate(r.end))}: ${mc(r.balance)}, minimum ${mc(r.min || 0)}, due ${esc(r.due ? fmtDate(r.due) : '—')}. Pay ${mc(r.balance)} to avoid interest.</p>` : ''; })()}</div>
  </div></section>`;
}

// ---------------------------------------------------------------- data
function rData() {
  const files = S.files;
  const months = A.cov ? A.cov.months : [];
  return `<section class="band s1"><div class="wrap">
    <h1>Your files and transactions</h1><p class="lead">${storageOK && S.settings.remember ? 'Parsed transactions are kept in this browser so you don\'t have to drop files again. ' : ''}Nothing leaves this device.</p>
    ${dropZone()}
    ${ui.pending ? mappingForm() : ''}
    <table class="stack" style="margin-top:20px"><thead><tr><th>File</th><th>Account</th><th class="n">Rows</th><th>Check</th><th></th></tr></thead><tbody>
    ${files.map(f => `<tr><td>${esc(f.name)}${f.period ? `<div class="badge">${esc(fmtDate(f.period.start))} – ${esc(fmtDate(f.period.end))}</div>` : ''}</td><td>${f.source === 'card' ? 'Credit card' : 'Chequing'}</td><td class="n">${f.added}${f.dup ? `<div class="badge">${f.dup} already imported</div>` : ''}</td><td>${fileCheck(f)}</td><td>${f.kind === 'demo' ? '' : `<button class="btn sm" data-act="rmfile" data-id="${f.id}">Remove</button>`}</td></tr>`).join('')}
    </tbody></table></div></section>
  <section class="band s2"><div class="wrap"><h2>Transactions</h2>
    <div class="controls">
      <input type="search" id="txq" placeholder="Search" value="${esc(ui.tx.q)}" data-act="txf" data-k="q" aria-label="Search transactions">
      <select id="txcat" data-act="txf" data-k="cat" aria-label="Category"><option value="">All categories</option>${CATEGORIES.map(c => `<option value="${c.id}" ${ui.tx.cat === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}<option value="__other" ${ui.tx.cat === '__other' ? 'selected' : ''}>Bought for others</option></select>
      <select id="txmonth" data-act="txf" data-k="month" aria-label="Month"><option value="">All months</option>${months.map(k => `<option value="${k}" ${ui.tx.month === k ? 'selected' : ''}>${esc(monthLabel(k, true))}</option>`).join('')}</select>
      <select id="txsrc" data-act="txf" data-k="src" aria-label="Account"><option value="card" ${ui.tx.src === 'card' ? 'selected' : ''}>Credit card</option><option value="chequing" ${ui.tx.src === 'chequing' ? 'selected' : ''}>Chequing</option><option value="" ${ui.tx.src === '' ? 'selected' : ''}>Both</option></select>
    </div><div id="txBody">${txTable()}</div></div></section>
  <section class="band s3"><div class="wrap grid2">
    <div><h2>Bought for others</h2>${A.others.length ? `<table class="stack"><thead><tr><th>Person</th><th class="n">Total</th><th class="n">Not paid back</th></tr></thead><tbody>${A.others.map(o => `<tr><td>${esc(o.person)}</td><td class="n">${m(o.total)}</td><td class="n">${m(o.owed)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Use "For someone" on any transaction above. These are left out of your own spending and budgets, but still count toward card rewards.</p>'}
      ${A.matches.length ? `<h3 style="margin-top:20px">E-transfers that look like paybacks</h3><ul class="list">${A.matches.slice(0, 12).map(x => `<li><div class="save"><span>${esc(fmtDate(x.etransfer.date))}: ${mc(x.amount)} in</span><button class="btn sm" data-act="paid" data-id="${x.tx.id}" data-v="1">Mark paid back</button></div><p>Matches ${esc(x.tx.merchant)} on ${esc(fmtDate(x.tx.date))} for ${esc(x.tx.other.person)}</p></li>`).join('')}</ul>` : ''}</div>
    <div><h2>Card and debit together</h2>${A.shift ? shiftView() : '<p class="muted">Add your TD chequing CSV to see debit spending next to the card, and to match e-transfers to things you bought for others.</p>'}</div>
  </div></section>
  <section class="band s2"><div class="wrap grid2">
    <div><h2>Your rules</h2>
      ${S.userRules.length ? `<ul class="list">${S.userRules.map((r, i) => `<li><div class="save"><span>${esc(r.merchant || r.text)} → ${esc(catLabel(r.cat))}</span><button class="btn sm" data-act="delrule" data-i="${i}">Delete</button></div></li>`).join('')}</ul>` : '<p class="muted">When you change a category with "every time", the rule shows up here.</p>'}
      ${S.personRules.length ? `<h3 style="margin-top:16px">Always bought for someone</h3><ul class="list">${S.personRules.map((r, i) => `<li><div class="save"><span>${esc(r.merchant)} → ${esc(r.person)} (${pct(r.share ?? 1)})</span><button class="btn sm" data-act="delprule" data-i="${i}">Delete</button></div></li>`).join('')}</ul>` : ''}
      <h3 style="margin-top:24px">Terms</h3><p class="muted">Label your terms so spending can be compared, e.g. mark a co-op term.</p>
      ${termsEditor()}
    </div>
    <div><h2>Export</h2>${exportsView()}
      <h2 style="margin-top:28px">Privacy</h2>
      <label class="ck"><input type="checkbox" data-act="setting" data-key="remember" ${S.settings.remember ? 'checked' : ''}> Remember my transactions in this browser</label>
      ${storageOK ? '' : '<p class="warn">This browser blocks storage here, so data lasts until the page closes.</p>'}
      ${(() => { const bk = loadBackup(); return bk && bk.raw.length && bk.raw.length !== S.raw.length && !S.demo ? `<p>An earlier save from this browser has ${bk.raw.length} transactions (now: ${S.raw.length}). <button class="btn sm" data-act="restore">Restore it</button></p>` : ''; })()}
      <button class="btn" data-act="forget" style="margin-top:8px">${ui.forgetArm ? 'Click again to erase everything' : 'Forget everything'}</button></div>
  </div></section>`;
}

function fileCheck(f) {
  if (f.kind === 'demo') return '<span class="chip">Sample</span>';
  if (f.kind === 'pdf') {
    if (!f.check || f.check.ok == null) return '<span class="chip">Totals not found</span>';
    return f.check.ok ? '<span class="chip g">Matches statement to the cent</span>' : `<span class="chip p">Off by ${mc(Math.abs(f.check.diff))}</span>`;
  }
  return `<span class="chip">${esc(f.note || 'CSV')}</span>`;
}

function mappingForm() {
  const p = ui.pending, h = p.rows[0];
  const sel = (k, label) => `<label>${label}<select id="map-${k}" data-mk="${k}"><option value="">—</option>${h.map((c, i) => `<option value="${i}" ${p.mapping[k] === i ? 'selected' : ''}>${esc(c || `Column ${i + 1}`)}</option>`).join('')}</select></label>`;
  return `<div style="margin-top:20px;padding:20px;border:1px solid var(--line);border-radius:14px"><h3>Which columns are which in ${esc(p.name)}?</h3>
    <div class="controls">${sel('date', 'Date ')}${sel('desc', 'Description ')}${sel('amount', 'Amount ')}${sel('debit', 'or Debit ')}${sel('credit', 'and Credit ')}
    <label>Account <select id="map-src"><option value="card">Credit card</option><option value="chequing">Chequing</option></select></label></div>
    <div class="controls"><button class="btn pri" data-act="mapok">Import</button><button class="btn" data-act="mapcancel">Cancel</button></div></div>`;
}

function txList() {
  const q = ui.tx.q.trim().toLowerCase();
  return TX.filter(t => (!ui.tx.src || t.source === ui.tx.src) && (!ui.tx.month || monthKey(t.date) === ui.tx.month)
    && (!ui.tx.cat || (ui.tx.cat === '__other' ? !!t.other : t.category === ui.tx.cat && (t.type === 'purchase' || t.type === 'refund')))
    && (!q || t.desc.toLowerCase().includes(q) || t.merchant.toLowerCase().includes(q))).reverse();
}
function txTable() {
  const list = txList(), per = 40, pages = Math.max(1, Math.ceil(list.length / per));
  ui.tx.page = Math.min(ui.tx.page, pages - 1);
  const shown = list.slice(ui.tx.page * per, ui.tx.page * per + per);
  const total = sum(list.filter(t => isSpend(t)), own);
  return `<p class="muted">${list.length} transactions${ui.tx.src !== 'chequing' ? ` · your own spending ${m(total)}` : ''}</p>
  <table class="stack"><thead><tr><th>Date</th><th>Merchant</th><th>Category</th><th class="n">Amount</th><th></th></tr></thead><tbody>
  ${shown.map(txRow).join('')}</tbody></table>
  <div class="pager"><button class="btn sm" data-act="page" data-d="-1" ${ui.tx.page === 0 ? 'disabled' : ''}>Newer</button><span class="muted">Page ${ui.tx.page + 1} of ${pages}</span><button class="btn sm" data-act="page" data-d="1" ${ui.tx.page >= pages - 1 ? 'disabled' : ''}>Older</button></div>`;
}
const TYPE_LABEL = { payment: 'Payment', reward: 'Cash back redeemed', interest: 'Interest', 'interest-adj': 'Interest adjustment', fee: 'Fee', 'fee-rebate': 'Fee rebate', cashadv: 'Cash advance', 'card-payment': 'Card payment', 'etransfer-in': 'E-transfer in', 'etransfer-out': 'E-transfer out', transfer: 'Transfer', income: 'Income', cash: 'Cash withdrawal', deposit: 'Deposit' };
function txRow(t) {
  const spend = t.type === 'purchase' || t.type === 'refund';
  const cat = spend ? `<select aria-label="Category" data-act="setcat" data-id="${t.id}">${CATEGORIES.map(c => `<option value="${c.id}" ${t.category === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select>` : `<span class="muted">${esc(TYPE_LABEL[t.type] || t.type)}</span>`;
  const tags = [t.foreign ? '<span class="chip s">foreign</span>' : '', t.recurring ? '<span class="chip">recurring</span>' : '', t.other ? `<span class="chip ${t.paidBack ? 'g' : 'p'}">for ${esc(t.other.person)}${t.other.share < 1 ? ` · ${pct(t.other.share)}` : ''}${t.paidBack ? ' · paid back' : ''}</span>` : '', t.synthetic ? '<span class="chip">from summary</span>' : ''].join(' ');
  const editing = ui.editing === t.id;
  return `<tr><td>${esc(fmtDate(t.date))}</td><td>${esc(t.merchant)} ${tags}<div class="badge" title="${esc(t.desc)}">${esc(t.desc)}</div>${editing ? otherEditor(t) : ''}</td><td>${cat}${spend && S.overrides[t.id]?.cat && !S.userRules.some(r => r.merchant === t.merchant) ? `<div><button class="btn sm" style="min-height:30px;margin-top:4px" data-act="rulecat" data-m="${esc(t.merchant)}" data-cat="${t.category}" title="Use this category for every ${esc(t.merchant)} charge">Every time</button></div>` : ''}</td><td class="n">${mc(t.amount)}${t.other ? `<div class="badge">yours ${mc(own(t))}</div>` : ''}</td>
  <td>${spend ? `<button class="btn sm" data-act="edit" data-id="${t.id}">${t.other ? 'Edit' : 'For someone'}</button>` : ''} ${spend ? `<button class="btn sm" data-act="foreign" data-id="${t.id}" aria-pressed="${!!t.foreign}" title="Mark as a foreign-currency purchase">FX</button>` : ''}</td></tr>`;
}
function otherEditor(t) {
  const o = t.other || { person: lastPerson(), share: 1 };
  return `<div style="margin-top:8px;padding:12px;border:1px solid var(--line);border-radius:10px;display:grid;gap:8px">
    <label>Who was it for? <input type="text" id="op-${t.id}" value="${esc(o.person)}" placeholder="Dad" style="width:10em"></label>
    <label>Their share <select id="os-${t.id}"><option value="1" ${o.share === 1 ? 'selected' : ''}>All of it</option><option value="0.5" ${o.share === 0.5 ? 'selected' : ''}>Half</option><option value="custom" ${o.share !== 1 && o.share !== 0.5 ? 'selected' : ''}>Amount…</option></select> <input type="number" id="oa-${t.id}" min="0" step="0.01" placeholder="$" style="width:7em" value="${o.share !== 1 && o.share !== 0.5 ? (t.amount * o.share).toFixed(2) : ''}" aria-label="Their amount"></label>
    <label class="ck"><input type="checkbox" id="opb-${t.id}" ${t.paidBack ? 'checked' : ''}> Paid back</label>
    <label class="ck"><input type="checkbox" id="oal-${t.id}"> Always for them at ${esc(t.merchant)}</label>
    <div class="controls" style="margin:0"><button class="btn sm pri" data-act="saveother" data-id="${t.id}">Save</button>${t.other ? `<button class="btn sm" data-act="clearother" data-id="${t.id}">Not for anyone</button>` : ''}<button class="btn sm" data-act="edit" data-id="">Cancel</button></div></div>`;
}
function lastPerson() { const p = [...TX].reverse().find(t => t.other); return p ? p.other.person : ''; }

function shiftView() {
  const sh = A.shift;
  const msg = { shifted: `Your card went up ${m(sh.dCard)} a month while debit dropped ${m(-sh.dDebit)}, so total spending barely moved: you're putting more on the card, not spending more.`, increased: `Card plus debit went up ${m(sh.dTotal)} a month between the first and second half of your data: that's real extra spending.`, decreased: `Card plus debit went down ${m(-sh.dTotal)} a month in the second half. Nice.`, flat: 'Card plus debit stayed about the same between the first and second half of your data.' }[sh.verdict] || 'Need three full months of both accounts to compare.';
  return `<p>${msg}</p><div class="scroll"><table><thead><tr><th>Month</th><th class="n">Card</th><th class="n">Debit</th><th class="n">Total</th></tr></thead><tbody>${sh.rows.slice(-8).map(r => `<tr><td>${esc(monthLabel(r.month))}</td><td class="n">${m(r.card)}</td><td class="n">${m(r.debit)}</td><td class="n">${m(r.total)}</td></tr>`).join('')}</tbody></table></div>`;
}

function termsEditor() {
  const terms = S.terms.length ? S.terms : defaultTerms(A.cov);
  if (!terms.length) return '';
  return terms.map((t, i) => `<div class="controls" style="margin:6px 0"><input type="text" value="${esc(t.label)}" aria-label="Term name" data-act="term" data-i="${i}" data-f="label" style="width:11em"><select aria-label="Term type" data-act="term" data-i="${i}" data-f="kind"><option value="school" ${t.kind === 'school' ? 'selected' : ''}>School</option><option value="coop" ${t.kind === 'coop' ? 'selected' : ''}>Co-op</option><option value="summer" ${t.kind === 'summer' ? 'selected' : ''}>Off / summer</option></select><span class="dim">${esc(monthLabel(t.start))}–${esc(monthLabel(t.end))}</span></div>`).join('');
}

function exportsView() {
  const items = [['exp-report', 'One-page summary (.html — open it, then print or save as PDF)'], ['exp-cpi-json', 'personal-cpi basket weights (.json)'], ['exp-cpi-csv', 'personal-cpi basket weights (.csv)'], ['exp-tx', 'All transactions (.csv)'], ['exp-rules', 'Your rules, tags and budgets (.json)']];
  const web = !window.claude;
  return `<p class="muted">${DL ? 'Each one asks before saving a file.' : web ? 'Each one downloads a file to this computer.' : 'Downloads aren\'t available in this view, so these copy the file\'s contents instead.'}</p>
  <div style="display:grid;gap:8px">${web ? '<button class="btn" style="justify-content:flex-start" data-act="print">Print the one-page summary</button>' : ''}${items.map(([a, l]) => `<button class="btn" style="justify-content:flex-start;text-align:left;height:auto;padding:8px 16px" data-act="${a}">${esc(l)}</button>`).join('')}
  <label class="btn" style="justify-content:flex-start">Load a rules file<input type="file" accept=".json,application/json" data-act="imp-rules" hidden></label></div>`;
}

// ---------------------------------------------------------------- charts
const tip = $('#tip');
function showTip(e, html) { tip.innerHTML = html; tip.style.display = 'block'; const x = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8); const y = Math.max(8, e.clientY - tip.offsetHeight - 12); tip.style.left = x + 'px'; tip.style.top = y + 'px'; }
function hideTip() { tip.style.display = 'none'; }
let chartObs = null;
function drawCharts() {
  if (chartObs) chartObs.disconnect();
  const draws = [['#cMonths', drawMonths], ['#cCats', drawCats], ['#cHeat', drawHeat], ['#cSubs', drawSubs]].filter(([s]) => document.querySelector(s));
  if (!draws.length) return;
  const run = () => { for (const [s, f] of draws) { const el = document.querySelector(s); if (el && el.clientWidth) f(el); } };
  chartObs = new ResizeObserver(run);
  for (const [s] of draws) chartObs.observe(document.querySelector(s));
}
function niceMax(v) { const p = 10 ** Math.floor(Math.log10(Math.max(v, 1))); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
function tickFmt(v) { return v >= 10000 ? '$' + (v / 1000).toFixed(0) + 'K' : '$' + v.toLocaleString('en-CA'); }
function bindHits(el) {
  el.querySelectorAll('[data-tip]').forEach(h => {
    h.addEventListener('mousemove', e => showTip(e, h.dataset.tip));
    h.addEventListener('mouseleave', hideTip);
    h.addEventListener('focus', () => { const r = h.getBoundingClientRect(); showTip({ clientX: r.left + r.width / 2, clientY: r.top }, h.dataset.tip); });
    h.addEventListener('blur', hideTip);
  });
}
function axisY(W, H, top, bottom, left, max) {
  const ticks = 4;
  let s = '';
  for (let i = 0; i <= ticks; i++) {
    const v = max / ticks * i, y = H - bottom - (H - top - bottom) * i / ticks;
    s += `<line x1="${left}" x2="${W}" y1="${y}" y2="${y}" stroke="${i ? 'var(--grid)' : 'var(--axis)'}" stroke-width="1"/><text x="${left - 8}" y="${y + 4}" text-anchor="end" font-size="12" fill="var(--ink2)" class="m">${tickFmt(v)}</text>`;
  }
  return s;
}
function drawMonths(el) {
  const W = el.clientWidth, H = el.clientHeight, top = 16, bottom = 28, left = 52;
  const ms = A.months, f = A.forecast;
  const n = ms.length + (f ? 1 : 0);
  const max = niceMax(Math.max(...ms.map(x => x.own + x.others), f ? f.high : 0, A.avg) * 1.05);
  const slot = (W - left) / n, bw = Math.min(24, slot * 0.62);
  const y = v => H - bottom - (H - top - bottom) * v / max;
  let s = axisY(W, H, top, bottom, left, max);
  const step = Math.ceil(n / Math.max(1, Math.floor((W - left) / 56)));
  const anim = !ui.animated.months && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  ms.forEach((x, i) => {
    const cx = left + slot * i + slot / 2, x0 = cx - bw / 2;
    const y1 = y(x.own), y2 = y(x.own + x.others);
    const op = (x.full ? 1 : .55) * (ui.month && ui.month !== x.month ? .35 : 1);
    const g = anim ? ` class="grow" style="animation-delay:${i * 35}ms"` : '';
    if (x.own > 0) s += `<path d="${roundTop(x0, y1, bw, H - bottom - y1, x.others > 0 ? 0 : 4)}" fill="var(--own)" opacity="${op}"${g}/>`;
    if (x.others > 0) s += `<path d="${roundTop(x0, y2, bw, Math.max(0, y1 - y2 - 2), 4)}" fill="var(--oth)" opacity="${op}"${g}/>`;
    if (ui.month === x.month) s += `<rect x="${x0 - 4}" y="${top}" width="${bw + 8}" height="${H - top - bottom}" rx="6" fill="none" stroke="var(--sky)" stroke-width="1.5"/>`;
    if (i % step === 0) s += `<text x="${cx}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--ink2)">${esc(axisMonth(x.month, i))}</text>`;
    const topCat = Object.entries(x.byCat).sort((a, b) => b[1] - a[1])[0];
    s += `<rect x="${left + slot * i}" y="${top}" width="${slot}" height="${H - top - bottom}" fill="transparent" tabindex="0" style="cursor:pointer" data-act="month" data-k="${x.month}" data-tip="${esc(`<b>${monthLabel(x.month, true)}</b>${x.full ? '' : ' (partial)'}<br>Yours: <span class="m">${fmt(x.own)}</span>${x.others ? `<br>For others: <span class="m">${fmt(x.others)}</span>` : ''}<br>${x.count} purchases${topCat ? `<br>Most: ${catLabel(topCat[0])}` : ''}`)}"/>`;
  });
  if (f) {
    const cx = left + slot * ms.length + slot / 2, x0 = cx - bw / 2, yy = y(f.next);
    s += `<rect x="${x0}" y="${yy}" width="${bw}" height="${H - bottom - yy}" fill="none" stroke="var(--sky)" stroke-width="1.5" stroke-dasharray="4 3" rx="3"/>${slot >= 44 ? `<text x="${cx}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--sky)">${esc(axisMonth(f.nextMonthKey, f.nextMonthKey.endsWith('-01') ? 0 : 1))}</text>` : ''}`;
    s += `<rect x="${left + slot * ms.length}" y="${top}" width="${slot}" height="${H - top - bottom}" fill="transparent" tabindex="0" data-tip="${esc(`<b>Forecast for ${monthLabel(f.nextMonthKey, true)}</b><br><span class="m">${fmt(f.next)}</span> (likely <span class="m">${fmt(f.low)}–${fmt(f.high)}</span>)<br>Average of your last 3 full months`)}"/>`;
  }
  const ay = y(A.avg);
  s += `<line x1="${left}" x2="${W}" y1="${ay}" y2="${ay}" stroke="var(--ink2)" stroke-width="1.5" stroke-dasharray="6 4"/><text x="${left + 4}" y="${ay - 6}" font-size="12" fill="var(--ink)" class="m" paint-order="stroke" stroke="var(--bg)" stroke-width="4">Average ${fmt(A.avg)}</text>`;
  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Monthly card spending. Select a month to see its details.">${s}</svg>`;
  bindHits(el);
  ui.animated.months = true;
}
function axisMonth(k, i) { const [y, mo] = k.split('-').map(Number); const n = MONTH_NAMES[mo - 1].slice(0, 3); return i === 0 || mo === 1 ? `${n} ${y}` : n; }
function roundTop(x, y, w, h, r) { if (h <= 0) return ''; r = Math.min(r, h, w / 2); return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`; }

function topCats() { return A.categories.filter(c => c.id !== 'other').slice(0, 7).map(c => c.id); }
function drawCats(el) {
  const W = el.clientWidth, H = el.clientHeight, top = 12, bottom = 28, left = 52;
  const ids = topCats(), ms = A.months;
  const col = id => { const i = ids.indexOf(id); return i >= 0 ? PAL.slots[i] : PAL.other; };
  const max = niceMax(Math.max(...ms.map(x => x.own)) * 1.05);
  const slot = (W - left) / ms.length, bw = Math.min(24, slot * 0.62);
  const y = v => (H - top - bottom) * v / max;
  let s = axisY(W, H, top, bottom, left, max);
  const step = Math.ceil(ms.length / Math.max(1, Math.floor((W - left) / 56)));
  ms.forEach((x, i) => {
    const cx = left + slot * i + slot / 2, x0 = cx - bw / 2;
    let base = H - bottom;
    const parts = ids.map(id => [id, Math.max(0, x.byCat[id] || 0)]);
    const rest = Object.entries(x.byCat).filter(([k]) => !ids.includes(k)).reduce((a, [, v]) => a + Math.max(0, v), 0);
    parts.push(['__other', rest]);
    const visible = parts.filter(p => p[1] > 0);
    visible.forEach(([id, v], j) => {
      const h = y(v), last = j === visible.length - 1;
      const hh = Math.max(0, h - (last ? 0 : 2));
      s += `<path d="${roundTop(x0, base - h + (last ? 0 : 2), bw, hh, last ? 4 : 0)}" fill="${id === '__other' ? PAL.other : col(id)}" tabindex="0" data-tip="${esc(`<b>${monthLabel(x.month, true)}</b><br>${id === '__other' ? 'Other categories' : catLabel(id)}: <span class="m">${fmt(v)}</span>`)}"/>`;
      base -= h;
    });
    if (i % step === 0) s += `<text x="${cx}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--ink2)">${esc(axisMonth(x.month, i))}</text>`;
  });
  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Spending by category each month">${s}</svg>`;
  $('#catLegend').innerHTML = ids.map(id => `<span><i style="background:${col(id)}"></i>${esc(catLabel(id))}</span>`).join('') + `<span><i style="background:${PAL.other}"></i>Other categories</span>`;
  bindHits(el);
}
function drawHeat(el) {
  const days = A.calendar.days;
  const first = A.cov.first, last = A.cov.last;
  const startD = addDays(first, -weekday(first));
  const weeks = Math.ceil((Math.round((toDate(last) - toDate(startD)) / 864e5) + 1) / 7);
  const W = el.clientWidth, left = 30, topP = 18;
  const cell = Math.max(6, Math.min(18, Math.floor((W - left) / weeks) - 2));
  const H = topP + 7 * (cell + 2) + 4;
  el.style.height = (H + 34) + 'px';
  const vals = Object.values(days).filter(v => v > 0).sort((a, b) => a - b);
  const q = p => vals[Math.min(vals.length - 1, Math.floor(vals.length * p))] || 0;
  const th = [q(0.2), q(0.45), q(0.7), q(0.9)];
  const shade = v => v <= 0 ? PAL.heat[0] : v <= th[0] ? PAL.heat[1] : v <= th[1] ? PAL.heat[2] : v <= th[2] ? PAL.heat[3] : v <= th[3] ? PAL.heat[4] : PAL.heat[5];
  let s = '';
  ['Mon', 'Wed', 'Fri'].forEach((d, i) => { s += `<text x="0" y="${topP + (i * 2 + 1) * (cell + 2) + cell - 2}" font-size="11" fill="var(--ink2)">${d}</text>`; });
  let lastMonth = '';
  for (let w = 0; w < weeks; w++) {
    for (let d = 0; d < 7; d++) {
      const date = addDays(startD, w * 7 + d);
      if (date < first || date > last) continue;
      const v = days[date] || 0;
      const x = left + w * (cell + 2), yy = topP + d * (cell + 2);
      s += `<rect x="${x}" y="${yy}" width="${cell}" height="${cell}" rx="2" fill="${shade(v)}" data-tip="${esc(`<b>${fmtDate(date)}</b><br><span class="m">${fmt(v, { cents: true })}</span>`)}"/>`;
      if (d === 0 && date.slice(0, 7) !== lastMonth && +date.slice(8) <= 7) { lastMonth = date.slice(0, 7); s += `<text x="${x}" y="11" font-size="11" fill="var(--ink2)">${esc(monthLabel(lastMonth).split(' ')[0])}</text>`; }
    }
  }
  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Spending calendar">${s}</svg><div class="legend"><span>Less</span>${PAL.heat.map(c => `<span><i style="background:${c}"></i></span>`).join('')}<span>More</span></div>`;
  bindHits(el);
}
function drawSubs(el) {
  const act = A.recurring.filter(r => r.active);
  const W = el.clientWidth, rowH = 34, left = Math.min(180, W * 0.38), right = 70;
  const H = act.length * rowH + 4;
  const max = Math.max(...act.map(r => r.yearly), 1);
  let s = '';
  act.forEach((r, i) => {
    const y = i * rowH, w = (W - left - right) * r.yearly / max;
    s += `<text x="0" y="${y + 21}" font-size="14" fill="var(--ink)">${esc(r.merchant.length > 22 ? r.merchant.slice(0, 21) + '…' : r.merchant)}</text><path d="${roundRight(left, y + 10, Math.max(2, w), 14, 4)}" fill="${r.increase ? 'var(--pink)' : 'var(--own)'}"/><text x="${left + w + 8}" y="${y + 22}" font-size="14" fill="var(--ink)" class="m">${fmt(r.yearly)}</text>`;
    s += `<rect x="0" y="${y}" width="${W}" height="${rowH}" fill="transparent" data-tip="${esc(`<b>${r.merchant}</b><br><span class="m">${fmt(r.amount, { cents: true })}</span> ${r.cadence}<br><span class="m">${fmt(r.yearly)}</span> a year${r.increase ? `<br>Price went up from <span class="m">${fmt(r.increase.from, { cents: true })}</span>` : ''}`)}"/>`;
  });
  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Yearly cost of each subscription">${s}</svg>${act.some(r => r.increase) ? '<div class="legend"><span><i style="background:var(--own)"></i>Yearly cost</span><span><i style="background:var(--pink)"></i>Price went up</span></div>' : ''}`;
  bindHits(el);
}
function roundRight(x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`; }

// ---------------------------------------------------------------- import
let pdfLib = null;
function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(s); }); }
async function ensurePdf() {
  if (pdfLib) return pdfLib;
  const base = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
  await loadScript(base + 'pdf.min.js');
  await loadScript(base + 'pdf.worker.min.js'); // runs pdf.js in the page (no separate worker needed)
  pdfLib = window.pdfjsLib || window['pdfjs-dist/build/pdf'];
  pdfLib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.js';
  return pdfLib;
}

async function handleFiles(list) {
  const files = [...list].filter(f => /\.(pdf|csv)$/i.test(f.name) || /pdf|csv/.test(f.type));
  if (!files.length) { toast('Drop PDF or CSV files'); return; }
  if (S.demo) leaveDemo();
  const notes = [];
  for (const f of files) {
    try {
      toast(`Reading ${f.name}…`);
      if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
        const lib = await ensurePdf();
        const pdf = await lib.getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false }).promise;
        const { statement, transactions } = parseTDStatement(await pdfToLines(pdf), f.name);
        if (!transactions.length) { notes.push(`${f.name}: no transactions found. Try the CSV export for that month.`); continue; }
        const r = addFile(S, { name: f.name, kind: 'pdf', source: 'card', transactions, statement });
        notes.push(r.skipped ? `${f.name} was already added` : `${f.name}: ${r.added} transactions${statement.check?.ok ? ', matches the statement' : statement.check?.ok === false ? `, off by $${Math.abs(statement.check.diff).toFixed(2)}` : ''}`);
      } else {
        const text = await f.text();
        const d = detectCSV(text, f.name);
        if (d.kind === 'td') {
          const r = addFile(S, { name: f.name, kind: 'csv', source: d.source, transactions: parseTDRows(d.rows, d.source), note: d.source === 'card' ? 'TD card CSV' : 'TD chequing CSV' });
          notes.push(r.skipped ? `${f.name} was already added` : `${f.name}: ${r.added} new${r.dup ? `, ${r.dup} already imported` : ''}`);
        } else if (d.kind === 'generic') {
          const mp = d.mapping;
          if (mp.date != null && mp.desc != null && (mp.amount != null || mp.debit != null)) {
            const src = /cheq|chq|chequing|checking|savings/i.test(f.name) ? 'chequing' : 'card';
            const { transactions } = parseGeneric(d.rows, mp, { source: src });
            const r = addFile(S, { name: f.name, kind: 'csv', source: src, transactions, note: 'CSV with headers' });
            notes.push(`${f.name}: ${r.added} new`);
          } else { ui.pending = { name: f.name, rows: d.rows, mapping: mp }; notes.push(`${f.name}: pick its columns on the Data tab`); location.hash = '#data'; }
        } else notes.push(`${f.name} is empty`);
      }
    } catch (err) { notes.push(`${f.name}: ${err.message || 'could not be read'}`); }
  }
  S.demo = false;
  if (!S.raw.length) { loadDemo(); }
  refresh();
  toast(notes.join(' · '), 6000);
}

let toastT = null;
function toast(msg, ms = 2500) { const t = $('#toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => { t.style.display = 'none'; }, ms); }

async function offer(name, data) {
  if (DL) {
    try { await DL.save({ filename: name, data }); toast('Saved ' + name); } catch (e) { if (e && e.code === 'declined') toast('Not saved'); else toast('Couldn\'t save the file here'); }
    return;
  }
  if (!window.claude) { // a normal web page (GitHub Pages): plain browser download
    const type = /\.json$/.test(name) ? 'application/json' : /\.csv$/.test(name) ? 'text/csv' : 'text/html';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: type + ';charset=utf-8' }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    toast('Saved ' + name); return;
  }
  try { await navigator.clipboard.writeText(data); toast('Copied to the clipboard'); } catch { toast('Copy isn\'t available here'); }
}
function printSummary() {
  const w = window.open('', '_blank');
  if (!w) { toast('Allow pop-ups to print the summary'); return; }
  w.document.open(); w.document.write(reportHTML(A, CMP, V)); w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch { /* user can print from the new tab */ } }, 400);
}

// ---------------------------------------------------------------- events
$('#addBtn').addEventListener('click', () => $('#fileIn').click());
$('#fileIn').addEventListener('change', e => { handleFiles(e.target.files); e.target.value = ''; });
$('#blurBtn').addEventListener('click', e => { const on = document.body.classList.toggle('blur'); e.currentTarget.setAttribute('aria-pressed', on); e.currentTarget.textContent = on ? 'Show amounts' : 'Hide amounts'; e.currentTarget.classList.toggle('on', on); });
let dragN = 0;
addEventListener('dragenter', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { dragN++; $('#dropOverlay').style.display = 'flex'; } });
addEventListener('dragleave', () => { dragN = Math.max(0, dragN - 1); if (!dragN) $('#dropOverlay').style.display = 'none'; });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); dragN = 0; $('#dropOverlay').style.display = 'none'; if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files); });

function setOverride(id, patch) { S.overrides[id] = { ...(S.overrides[id] || {}), ...patch }; }

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b || b.tagName === 'SELECT' || b.tagName === 'INPUT') return;
  const act = b.dataset.act, id = b.dataset.id;
  switch (act) {
    case 'add': $('#fileIn').click(); break;
    case 'month': ui.month = b.dataset.k || null; $('#monthPanel').innerHTML = monthPanel(); drawCharts(); hideTip(); break;
    case 'mstep': { const i = A.months.findIndex(x => x.month === ui.month) + +b.dataset.d; if (A.months[i]) { ui.month = A.months[i].month; $('#monthPanel').innerHTML = monthPanel(); drawCharts(); } break; }
    case 'strip': { const st = $('#strip'); st.scrollBy({ left: +b.dataset.d * Math.max(260, st.clientWidth * 0.8), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); break; }
    case 'benchsrc': e.preventDefault(); ui.benchOpen = !ui.benchOpen; render(); if (ui.benchOpen) $('#benchmarks')?.scrollIntoView({ block: 'nearest' }); break;
    case 'theme': ui.themeOpen = !ui.themeOpen; renderThemePanel(); break;
    case 'theme-close': ui.themeOpen = false; renderThemePanel(); break;
    case 'preset': { const p = PRESETS.find(x => x.id === id); if (p) { setTheme({ bg: p.bg, accent: p.accent }); render(); } break; }
    case 'theme-reset': setTheme(DEFAULT_THEME); render(); break;
    case 'mine-back': { const saved = load(); if (saved && saved.raw.length) { S = saved; ui.month = null; refresh(); toast('Back to your data'); } break; }
    case 'restore': { const bk = loadBackup(); if (bk && bk.raw.length) { S = bk; refresh(); toast(`Restored ${bk.raw.length} transactions`); } break; }
    case 'bench-budgets': S.budgets = { ...S.budgets, ...budgetsFrom(avgByCat(), S.settings.region || 'guelph') }; refresh(); toast('Budgets set from the benchmarks; adjust any of them'); break;
    case 'clear-budgets': S.budgets = {}; refresh(); break;
    case 'demo': if (!S.demo) S = { ...S }; loadDemo(); ui.month = null; refresh(); break;
    case 'catpick': ui.catPick = id || null; if (ui.tab !== 'spending' && id) location.hash = '#spending'; else render(); break;
    case 'msort': ui.merchSort = b.dataset.v; render(); break;
    case 'showm': ui.tx = { q: b.dataset.m, cat: '', month: '', src: '', page: 0 }; if (location.hash === '#data') render(); break;
    case 'mine': S.reviewed[b.dataset.m] = true; refresh(); break;
    case 'page': ui.tx.page += +b.dataset.d; $('#txBody').innerHTML = txTable(); break;
    case 'edit': ui.editing = id || null; $('#txBody').innerHTML = txTable(); break;
    case 'saveother': {
      const t = TX.find(x => x.id === id); if (!t) break;
      const person = ($(`#op-${id}`).value || '').trim() || 'Someone';
      const sv = $(`#os-${id}`).value;
      let share = sv === 'custom' ? Math.min(1, Math.max(0, (parseFloat($(`#oa-${id}`).value) || 0) / t.amount)) : +sv;
      if (!share) share = 1;
      setOverride(id, { other: { person, share: round2(share * 10000) / 10000 }, paidBack: $(`#opb-${id}`).checked });
      if ($(`#oal-${id}`).checked) { S.personRules = S.personRules.filter(r => r.merchant !== t.merchant).concat({ merchant: t.merchant, person, share }); }
      ui.editing = null; refresh(); break;
    }
    case 'clearother': { const t = TX.find(x => x.id === id); setOverride(id, { other: null, paidBack: false }); if (t) S.personRules = S.personRules.filter(r => r.merchant !== t.merchant); ui.editing = null; refresh(); break; }
    case 'paid': setOverride(id, { paidBack: b.dataset.v === '1' }); refresh(); toast('Marked paid back'); break;
    case 'foreign': { const t = TX.find(x => x.id === id); setOverride(id, { foreign: !t.foreign }); refresh(); break; }
    case 'rulecat': S.userRules = S.userRules.filter(r => r.merchant !== b.dataset.m).concat({ merchant: b.dataset.m, cat: b.dataset.cat }); refresh(); toast(`Every ${b.dataset.m} charge is now ${catLabel(b.dataset.cat)}`); break;
    case 'delrule': S.userRules.splice(+b.dataset.i, 1); refresh(); break;
    case 'delprule': S.personRules.splice(+b.dataset.i, 1); refresh(); break;
    case 'rmfile': removeFile(S, id); if (!S.raw.length) { save(S); loadDemo(); } refresh(); break;
    case 'mapok': {
      const p = ui.pending, mp = {};
      for (const k of ['date', 'desc', 'amount', 'debit', 'credit']) { const v = $(`#map-${k}`).value; if (v !== '') mp[k] = +v; }
      if (mp.date == null || mp.desc == null || (mp.amount == null && mp.debit == null)) { toast('Pick a date, a description and an amount column'); break; }
      if (S.demo) leaveDemo();
      const src = $('#map-src').value;
      const { transactions } = parseGeneric(p.rows, mp, { source: src });
      const r = addFile(S, { name: p.name, kind: 'csv', source: src, transactions, note: 'CSV with headers' });
      ui.pending = null; S.demo = false; refresh(); toast(`${p.name}: ${r.added} new`); break;
    }
    case 'mapcancel': ui.pending = null; render(); break;
    case 'forget':
      if (!ui.forgetArm) { ui.forgetArm = true; b.textContent = 'Click again to erase everything'; setTimeout(() => { ui.forgetArm = false; }, 5000); break; }
      ui.forgetArm = false; forget(); S = emptyState(); loadDemo(); refresh(); toast('Erased. Showing sample data.'); break;
    case 'exp-rules': offer('card-analyzer-rules.json', prefsExport(S)); break;
    case 'exp-cpi-json': offer('personal-cpi-basket.json', JSON.stringify(cpiBasket(TX, A.cov), null, 2)); break;
    case 'exp-cpi-csv': offer('personal-cpi-basket.csv', cpiCSV(cpiBasket(TX, A.cov))); break;
    case 'exp-tx': offer('card-transactions.csv', transactionsCSV(TX)); break;
    case 'exp-report': offer('card-spending-summary.html', reportHTML(A, CMP, V)); break;
    case 'print': printSummary(); break;
    default: break;
  }
});

document.addEventListener('change', e => {
  const el = e.target, act = el.dataset?.act;
  if (!act) return;
  if (act === 'theme-pick') { setTheme({ bg: $('#thBg').value, accent: $('#thAcc').value }); render(); return; }
  if (act === 'setcat') { setOverride(el.dataset.id, { cat: el.value }); refresh(); }
  else if (act === 'dowcat') { ui.dowCat = el.value; $('#dowRows').innerHTML = dowRows(); }
  else if (act === 'setting') {
    const k = el.dataset.key;
    if (el.type === 'checkbox') S.settings[k] = el.dataset.on ? (el.checked ? el.dataset.on : el.dataset.off) : el.checked;
    else if (el.dataset.num) S.settings[k] = el.value === '' ? null : Math.max(0, +el.value);
    else if (el.tagName === 'SELECT') S.settings[k] = el.value;
    else S.settings[k] = +el.value * (+el.dataset.scale || 1);
    refresh();
  } else if (act === 'budget') { const v = el.value === '' ? null : Math.max(0, +el.value); if (v == null) delete S.budgets[el.dataset.id]; else S.budgets[el.dataset.id] = v; refresh(); }
  else if (act === 'term') {
    const terms = (S.terms.length ? S.terms : defaultTerms(A.cov)).map(t => ({ ...t }));
    terms[+el.dataset.i][el.dataset.f] = el.value;
    S.terms = terms; refresh();
  } else if (act === 'imp-rules' && el.files?.[0]) {
    el.files[0].text().then(t => { prefsImport(S, t); refresh(); toast('Rules loaded'); }).catch(err => toast(err.message || 'Not a rules file'));
  } else if (act === 'txf' && el.tagName === 'SELECT') { ui.tx[el.dataset.k] = el.value; ui.tx.page = 0; $('#txBody').innerHTML = txTable(); }
});

document.addEventListener('input', e => {
  const el = e.target, act = el.dataset?.act;
  if (act === 'theme-pick') { setTheme({ bg: $('#thBg').value, accent: $('#thAcc').value }, false); return; }
  if (act === 'whatif') { ui.whatif[el.dataset.id] = +el.value; $(`#wv-${el.dataset.id}`).textContent = el.value + '%'; $('#wiTotal').innerHTML = m(whatifTotal()); }
  else if (act === 'txf' && el.tagName === 'INPUT') { ui.tx.q = el.value; ui.tx.page = 0; $('#txBody').innerHTML = txTable(); }
  else if (act === 'setting' && el.type === 'range') { const lab = $('#amexV'); if (lab) lab.textContent = el.value + '%'; }
});

// drop zone highlight
document.addEventListener('dragover', e => { const z = e.target.closest?.('#dropZone'); document.querySelectorAll('#dropZone').forEach(d => d.classList.toggle('over', !!z)); });

window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
}
