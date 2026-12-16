// What a typical adult living alone in Ontario spends, by category, monthly (CAD).
// Sources (checked 2026-12-16):
//  - Statistics Canada, Survey of Household Spending 2023 (latest; revised Sept 2026): one-person households,
//    Canada (table 11-10-0224-01), scaled by Ontario ÷ Canada average household spending (table 11-10-0222-01).
//  - Ontario Nutritious Food Basket (cost of a basic healthy diet): Wellington-Dufferin-Guelph Public Health,
//    May 2025, family of four $1,187.49/month; City of Toronto 2026, family of four $1,242/month. A person living
//    alone is about 35% of the family-of-four cost (Simcoe Muskoka 2025: $432.83 vs $1,224.88).
//  - Restaurants Canada via Global News (2025): $1,035 full-service + $1,135 quick-service per person a year.
//  - Guelph Transit 2026 adult monthly fare cap $98.60; TTC fare cap of 47 rides × $3.30 = $155.10 (Sept 2026).

const ONE_PERSON_SHARE = 432.83 / 1224.88; // ≈ 0.353
const yr = v => Math.round(v / 12);
// SHS one-person (Canada, 2023) × Ontario/Canada ratio
const shs = (onePersonCanada, ontario, canada) => yr(onePersonCanada * ontario / canada);

export const REGIONS = {
  guelph: { label: 'Guelph & Wellington', short: 'Guelph' },
  gta: { label: 'Toronto & the GTA', short: 'the GTA' },
  ontario: { label: 'Ontario overall', short: 'Ontario' },
};

export const BENCH_SOURCES = [
  { id: 'shs', name: 'Statistics Canada — Survey of Household Spending 2023, one-person households (table 11-10-0224-01)', url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1110022401' },
  { id: 'shs-on', name: 'Statistics Canada — Household spending by province, 2023 (table 11-10-0222-01)', url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1110022201' },
  { id: 'nfb-wdg', name: 'Wellington-Dufferin-Guelph Public Health — Nutritious Food Basket 2025', url: 'https://wdgpublichealth.ca/sites/default/files/bh.01.dec0325.r32_-_nfb.pdf' },
  { id: 'nfb-to', name: 'City of Toronto — Ontario Nutritious Food Basket 2026', url: 'https://www.toronto.ca/community-people/health-wellness-care/health-programs-advice/toronto-food-strategy/food-projects/' },
  { id: 'nfb-sm', name: 'Simcoe Muskoka District Health Unit — Nutritious Food Basket 2025 (person living alone)', url: 'https://www.simcoemuskokahealth.org/docs/default-source/topic-healthyeating/nutritious-food-basket-infographic-AODA-2025.pdf?sfvrsn=8' },
  { id: 'rc', name: 'Global News — Canadians’ per-person restaurant spending, 2025 (Restaurants Canada)', url: 'https://globalnews.ca/news/11439926/cost-of-living-canadians-skip-eating-out' },
  { id: 'koho', name: 'Financial IT — KOHO Grocery Gap Report 2026', url: 'https://financialit.net/node/71555' },
  { id: 'cfpr', name: 'Dalhousie — Canada’s Food Price Report 2027', url: 'https://www.dal.ca/news/2026/12/03/canada-food-price-report-prices.html' },
  { id: 'gt', name: 'City of Guelph — 2026 Guelph Transit fares', url: 'https://guelph.ca/2025/12/2026-changes-for-guelph-transit/' },
  { id: 'ttc', name: 'TTC — Fares and passes, monthly fare capping', url: 'https://www.ttc.ca/Fares-and-passes' },
];

// cats: which of the app's categories roll into this line. healthy = cost of a basic healthy diet;
// typical = what an average adult living alone spends; cap = the most local transit can cost in a month.
export const BENCHMARKS = [
  {
    id: 'groceries', label: 'Groceries', cats: ['groceries'],
    healthy: { guelph: Math.round(1187.49 * ONE_PERSON_SHARE), gta: Math.round(1242 * ONE_PERSON_SHARE), ontario: Math.round(1224.88 * ONE_PERSON_SHARE) },
    typical: shs(4595, 7974, 8579), year: '2023', src: ['shs', 'shs-on', 'nfb-wdg', 'nfb-to', 'nfb-sm'],
    note: 'Healthy-diet cost from local public health price checks (2025–26). Typical spending is from 2023; grocery prices have risen since, so treat it as a floor.',
  },
  {
    id: 'eatout', label: 'Eating out & delivery', cats: ['dining', 'delivery'],
    typical: Math.round((1035 + 1135) / 12), year: '2025', src: ['rc', 'shs'],
    note: 'Restaurants, coffee, fast food and delivery, per person (Canada, 2025).',
  },
  {
    id: 'transit', label: 'Transit', cats: ['transit'],
    cap: { guelph: 98.6, gta: 155.1 }, year: '2026', src: ['gt', 'ttc'],
    note: 'The most a month of local transit can cost with fare capping. University of Guelph students already pay for a bus pass in their fees.',
  },
  { id: 'bills', label: 'Phone & internet', cats: ['bills'], typical: shs(2258, 3594, 3425), year: '2023', src: ['shs', 'shs-on'], note: 'Phone, cell and internet for someone living alone; less if you split internet with roommates.' },
  { id: 'clothing', label: 'Clothing', cats: ['clothing'], typical: shs(1351, 3086, 2716), year: '2023', src: ['shs', 'shs-on'] },
  { id: 'care', label: 'Personal care', cats: ['drugstore'], typical: shs(1036, 1714, 1840), year: '2023', src: ['shs', 'shs-on'] },
  { id: 'fun', label: 'Recreation, streaming & gym', cats: ['entertainment', 'streaming', 'fitness', 'subscriptions'], typical: shs(2665, 5153, 5175), year: '2023', src: ['shs', 'shs-on'], note: 'Statistics Canada’s recreation category: events, streaming, gym, games, hobbies and equipment.' },
  { id: 'alcohol', label: 'Alcohol & cannabis', cats: ['alcohol'], typical: shs(804, 1005, 1183) + shs(146, 198, 175), year: '2023', src: ['shs', 'shs-on'] },
  { id: 'gas', label: 'Gas', cats: ['gas'], typical: shs(1539, 2180, 2558), year: '2023', src: ['shs', 'shs-on'], note: 'Only meaningful if you drive.' },
  { id: 'home', label: 'Home & furniture', cats: ['home'], typical: shs(1796, 3449, 3386), year: '2023', src: ['shs', 'shs-on'] },
];

// The yardstick for one line in a region: healthy diet for groceries, transit cap, else typical.
export function target(b, region) {
  if (b.healthy) return b.healthy[region] ?? b.healthy.ontario;
  if (b.cap) return b.cap[region] ?? null;
  return b.typical ?? null;
}

// Your average month per benchmark line vs the yardstick. `avgByCat`: { category: $/month }.
export function compare(avgByCat, region = 'guelph') {
  const rows = BENCHMARKS.map(b => {
    const yours = b.cats.reduce((a, c) => a + (avgByCat[c] || 0), 0);
    const t = target(b, region);
    if (t == null) return null;
    const diff = yours - t;
    const year = b.healthy ? (region === 'gta' ? '2026' : '2025') : b.year;
    return { ...b, year, yours, target: t, diff, ratio: t ? yours / t : 0, over: diff > Math.max(10, t * 0.1) };
  }).filter(Boolean).filter(r => r.yours > 0 || r.id === 'groceries' || r.id === 'eatout');
  const over = rows.filter(r => r.over);
  return { rows, overMonthly: over.reduce((a, r) => a + r.diff, 0), overCount: over.length };
}

// Budgets from the benchmarks, split across a line's categories in proportion to your own spending.
export function budgetsFrom(avgByCat, region = 'guelph') {
  const out = {};
  for (const b of BENCHMARKS) {
    const t = target(b, region);
    if (t == null) continue;
    const yours = b.cats.map(c => avgByCat[c] || 0);
    const tot = yours.reduce((a, v) => a + v, 0);
    b.cats.forEach((c, i) => {
      const share = tot ? yours[i] / tot : 1 / b.cats.length;
      if (tot && !yours[i]) return;
      out[c] = Math.max(5, Math.round(t * share / 5) * 5);
    });
  }
  return out;
}
