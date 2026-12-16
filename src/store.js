// Import pipeline (dedupe, ids), enrichment (types, categories, tags) and local persistence.
import { cleanMerchant, hash, daysBetween, round2 } from './util.js';
import { matchRule, cardType, chequingType } from './categorize.js';
import { recurring, coverage } from './analyze.js';

export const STORE_KEY = 'cc-analyzer.v1';

export function emptyState() {
  return {
    files: [], raw: [], statements: [],
    overrides: {},      // txId -> { cat, other:{person,share}|null, paidBack, foreign }
    userRules: [],      // { merchant, cat }
    personRules: [],    // { merchant, person, share }
    reviewed: {},       // merchant -> true ("yes, that was me")
    budgets: {},        // category -> monthly $
    terms: [],          // [{id,label,start,end,kind}] empty = defaults
    settings: { pointMode: 'cash', amexShare: 0.1, wsWaiver: false, rbcStudent: false, tangerineSavings: true, income: null, household: null, remember: true, region: 'guelph', theme: null },
    demo: false,
  };
}

const FOREIGN_RE = /\b(USD|EUR|GBP|QAR|AED|JPY|MXN|INR|CHF|AUD)\b|(?:\s|,)(USA|U\.S\.A|UNITED STATES|GBR|QAT|ARE|FRA|DEU|MEX|JPN)$|\b(NEW YORK|SAN FRANCISCO|SEATTLE|LOS ANGELES|CHICAGO|BOSTON|LONDON GB|DOHA|DUBAI|PARIS)\b/i;

function merchantKey(desc) { return cleanMerchant(desc).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); }

// Adds one parsed file to the state. Returns a summary for the UI.
export function addFile(state, { name, kind, source, transactions, statement, note }) {
  const sig = `${name}|${transactions.length}|${transactions.reduce((a, t) => a + t.amount, 0).toFixed(2)}`;
  if (state.files.some(f => f.sig === sig)) return { added: 0, dup: transactions.length, skipped: true };
  const fileId = hash(sig);
  const existing = state.raw.filter(t => t.source === source);
  const taken = new Set();
  const counts = {};
  let added = 0, dup = 0;
  const fresh = [];
  for (const t of transactions) {
    const mk = merchantKey(t.desc);
    const match = existing.find(e => !taken.has(e.id) && Math.abs(e.amount - t.amount) < 0.005 && Math.abs(daysBetween(e.date, t.date)) <= 3 && merchantKey(e.desc) === mk && e.fileId !== fileId);
    if (match) {
      taken.add(match.id); dup++;
      if (t.fx && !match.fx) match.fx = t.fx;
      if (t.postDate && !match.postDate) match.postDate = t.postDate;
      continue;
    }
    const base = `${source}|${t.date}|${t.amount.toFixed(2)}|${mk}`;
    counts[base] = (counts[base] || 0) + 1;
    fresh.push({ ...t, source, fileId, id: hash(`${base}|${counts[base]}`) });
    added++;
  }
  state.raw.push(...fresh);
  state.raw.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  if (statement) {
    statement.fileId = fileId;
    state.statements = state.statements.filter(s => s.id !== statement.id).concat(statement);
    // interest/fees printed only in the summary become rows, so totals match the statement
    if (statement.check?.addedFromSummary && statement.period) {
      const hasI = transactions.some(t => /INTEREST/i.test(t.desc)), hasF = transactions.some(t => /\bFEE\b/i.test(t.desc));
      for (const [want, desc, amt] of [[!hasI, 'INTEREST (FROM STATEMENT SUMMARY)', statement.interest], [!hasF, 'FEES (FROM STATEMENT SUMMARY)', statement.fees]]) {
        if (want && amt) state.raw.push({ date: statement.period.end, desc, amount: amt, source, fileId, synthetic: true, id: hash(`${fileId}|${desc}`) });
      }
    }
  }
  state.files.push({ id: fileId, sig, name, kind, source, count: transactions.length, added, dup, note: note || '', check: statement?.check || null, period: statement?.period || null });
  return { added, dup };
}

export function removeFile(state, fileId) {
  state.files = state.files.filter(f => f.id !== fileId);
  state.raw = state.raw.filter(t => t.fileId !== fileId);
  state.statements = state.statements.filter(s => s.fileId !== fileId);
}

export function enrich(state) {
  const o = state.overrides;
  const personFor = m => state.personRules.find(r => r.merchant === m);
  let txs = state.raw.map(r => {
    const merchant = cleanMerchant(r.desc);
    const type = r.source === 'card' ? cardType(r.desc, r.amount) : chequingType(r.desc, r.amount);
    const rule = matchRule(r.desc, state.userRules);
    const ov = o[r.id] || {};
    const spendLike = type === 'purchase' || type === 'refund';
    const pr = personFor(merchant);
    const other = ov.other !== undefined ? ov.other : (pr && spendLike ? { person: pr.person, share: pr.share ?? 1, rule: true } : null);
    const foreign = ov.foreign !== undefined ? ov.foreign : !!(r.fx || FOREIGN_RE.test(r.desc));
    return {
      id: r.id, source: r.source, fileId: r.fileId, date: r.date, postDate: r.postDate, desc: r.desc, amount: r.amount, balance: r.balance ?? null,
      merchant, type, category: ov.cat || rule.cat, userCat: !!ov.cat || !!rule.user, flags: rule.flags, unknown: !!rule.unknown && !ov.cat,
      foreign: foreign ? (r.fx || true) : false, other: spendLike ? other : null, paidBack: !!ov.paidBack, synthetic: !!r.synthetic,
    };
  });
  // recurring detection feeds the "recurring bills" earn bucket
  const rec = recurring(txs, coverage(txs));
  const recIds = new Set(rec.filter(r => ['streaming', 'subscriptions', 'bills', 'fitness'].includes(r.category) || r.cadence === 'monthly').flatMap(r => r.ids));
  txs = txs.map(t => (recIds.has(t.id) ? { ...t, recurring: true } : t));
  return txs;
}

// ---- persistence (this browser only) -------------------------------------------
// Rules that keep saved data safe across updates:
//  - the storage key and the shape of saved data never change; new settings get defaults on load
//  - sample (demo) mode never writes over saved data
//  - the first write of each visit first copies what was saved before to a backup key
export const BACKUP_KEY = STORE_KEY + '.previous';
export const THEME_KEY = 'cc-analyzer.theme';
let backedUp = false;

export function save(state) {
  try {
    if (state.demo) return true; // never overwrite saved statements with sample data
    if (!backedUp) {
      const prev = localStorage.getItem(STORE_KEY);
      if (prev) localStorage.setItem(BACKUP_KEY, prev);
      backedUp = true;
    }
    const keep = state.settings.remember ? state : { ...state, files: [], raw: [], statements: [] };
    localStorage.setItem(STORE_KEY, JSON.stringify(keep));
    return true;
  } catch { return false; }
}
export function load(key = STORE_KEY) {
  try {
    const s = localStorage.getItem(key);
    if (!s) return null;
    const st = JSON.parse(s);
    const base = emptyState();
    return { ...base, ...st, settings: { ...base.settings, ...(st.settings || {}) }, demo: false };
  } catch { return null; }
}
export function loadBackup() { return load(BACKUP_KEY); }
export function forget() { try { localStorage.removeItem(STORE_KEY); localStorage.removeItem(BACKUP_KEY); } catch { /* storage blocked */ } }
export function saveTheme(t) { try { localStorage.setItem(THEME_KEY, JSON.stringify(t)); } catch { /* storage blocked */ } }
export function loadTheme() { try { return JSON.parse(localStorage.getItem(THEME_KEY) || 'null'); } catch { return null; } }

export function prefsExport(state) {
  const { overrides, userRules, personRules, reviewed, budgets, terms, settings } = state;
  return JSON.stringify({ app: 'cc-analyzer', version: 1, exported: new Date().toISOString(), overrides, userRules, personRules, reviewed, budgets, terms, settings: { ...settings, income: null, household: null } }, null, 2);
}
export function prefsImport(state, text) {
  const p = JSON.parse(text);
  if (p.app !== 'cc-analyzer') throw new Error('Not a rules file from this app');
  for (const k of ['overrides', 'userRules', 'personRules', 'reviewed', 'budgets', 'terms']) if (p[k]) state[k] = p[k];
  if (p.settings) state.settings = { ...state.settings, ...p.settings, income: state.settings.income, household: state.settings.household };
}

export { round2 };
