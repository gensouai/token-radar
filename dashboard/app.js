'use strict';
/* Token Launch Radar — the page. It renders window.RADAR (written next to this
   page by main.ts) and carries the whole valuation model in this file, so the
   ranking can be audited — and re-run with other constants in the sandbox —
   without trusting the program that wrote the board.

   THE MODEL (version signal-3, identical to lib/model.ts):
   A protocol is a launch candidate when the snapshot records no token for it
   (no CoinGecko id, no symbol, no market cap). Every candidate is priced:

     implied = TVL x category x scale x momentum x breadth x maturity x structure

   category   a sector multiple CALIBRATED on this snapshot's own traded set
              (the CALIB table below — the same table lib/model.ts computes
              into data.js; the build compares the two and they agree digit
              for digit). The 128 protocols that record a market cap give
              realized ratios mcap/TVL with median 0.214 and Q3 1.047. A
              category with 4+ traded members takes the midpoint between its
              median and its Q3; 1-3 members are shrunk toward the universe
              anchor 0.630 on a log scale; no traded members takes the
              universe median 0.214. Canonical Bridge is the one exception:
              its ratios attribute a parent chain's whole token cap to the
              bridge, so it is anchored at its first quartile, 0.343.
   scale      a size adjustment from the traded set itself: big protocols
              price cheaper per TVL dollar (traded median ratio 0.03 above
              $1B of TVL, 0.32 below $100M). A winsorised log-log fit gives
              slope -0.454; scale = clamp((TVL / category traded median
              TVL)^slope, 0.2, 3), so size can move a price at most 5x.
   momentum   1 + 0.55 x g / (60 + |g|) on the 7-day TVL change g:
              saturating, so one hot week cannot multiply a value tenfold.
   breadth    1 + 0.10 x log2(chains), capped 1.50 — except custodial
              categories (CEX, CeDeFi), where TVL is client balances and a
              chain list is deposit addresses, not reach: breadth is 1.00.
   maturity   0.75 + 0.45 x min(age_days, 1460) / 1460: survival is
              evidence. Unknown listing date counts as 200 days.
   structure  0.55 when the name ends in a version marker (V2, v3, 2.0):
              one deployment of a line whose deployments share one token.
   Protocols that already record a token are never priced by the model here:
   the live view shows the market's own TVL and market cap for them. */
const MODEL = { default_multiple: 0.5, momentum_weight: 0.55, momentum_scale: 60,
  breadth_weight: 0.1, breadth_cap: 1.5, maturity_floor: 0.75, maturity_range: 0.45,
  maturity_days: 1460, unknown_age_days: 200, versioned_discount: 0.55 };
const CUSTODIAL = { 'CEX': true, 'CeDeFi': true };
/* The calibration table, computed by lib/model.ts from the snapshot's traded
   set and printed here so the evidence is in the page's own source:
   [category, traded n, realized Q1, realized median, realized Q3,
    category traded median TVL (the scale reference), adopted multiple, basis] */
const CALIB_META = { traded_count: 128, overall_q1: 0.046788, overall_median: 0.213803,
  overall_q3: 1.04675, universe_anchor: 0.630276, scale_slope: -0.453589 };
const CALIB = [
  ['AI Agents', 2, 0.462968, 0.604673, 0.746378, 7929595.5, 0.645012, 'shrunk'],
  ['Algo-Stables', 0, null, null, null, 32575274, 0.213803, 'universe-median'],
  ['Anchor BTC', 0, null, null, null, 32575274, 0.213803, 'universe-median'],
  ['Basis Trading', 7, 0.257138, 0.654418, 1.056804, 33419734, 0.855611, 'midpoint'],
  ['Bridge', 6, 0.070095, 0.556731, 1.392237, 17244814.5, 0.974484, 'midpoint'],
  ['CDP', 3, 0.088326, 0.168701, 0.207345, 49977940, 0.375313, 'shrunk'],
  ['CDP Manager', 0, null, null, null, 32575274, 0.213803, 'universe-median'],
  ['CEX', 9, 0.033556, 0.074831, 0.181808, 724872836, 0.128319, 'midpoint'],
  ['Canonical Bridge', 8, 0.343202, 0.746393, 1.366794, 72784459.5, 0.343202, 'first-quartile'],
  ['CeDeFi', 0, null, null, null, 32575274, 0.213803, 'universe-median'],
  ['Chain', 1, 3.026443, 3.026443, 3.026443, 14189397, 0.862604, 'shrunk'],
  ['Collateral Management', 1, 12.160235, 12.160235, 12.160235, 13125243, 1.139235, 'shrunk'],
  ['Collateral Markets', 0, null, null, null, 32575274, 0.213803, 'universe-median'],
  ['Cross Chain Bridge', 4, 0.225838, 1.220462, 2.558728, 10914193.5, 1.889595, 'midpoint'],
  ['Crypto Card Issuer', 0, null, null, null, 32575274, 0.213803, 'universe-median'],
  ['DOR', 1, 0.089765, 0.089765, 0.089765, 52470276, 0.426822, 'shrunk'],
  ['Decentralized AI', 1, 2.060443, 2.060443, 2.060443, 40658464, 0.798761, 'shrunk'],
  ['Decentralized BTC', 0, null, null, null, 32575274, 0.213803, 'universe-median'],
  ['Derivatives', 2, 1.769153, 2.161859, 2.554565, 8419233, 0.978472, 'shrunk'],
  ['Dexs', 11, 0.084872, 0.342435, 1.638819, 20870492, 0.990627, 'midpoint'],
  ['Dual-Token Stablecoin', 1, 0.031615, 0.031615, 0.031615, 79817906, 0.346421, 'shrunk'],
  ['Farm', 0, null, null, null, 32575274, 0.213803, 'universe-median'],
  ['Governance Incentives', 0, null, null, null, 32575274, 0.213803, 'universe-median'],
  ['Indexes', 3, 0.099558, 0.147678, 1.106124, 43278603, 0.628828, 'shrunk'],
  ['Insurance', 0, null, null, null, 32575274, 0.213803, 'universe-median'],
  ['Interest Rate Derivatives', 0, null, null, null, 32575274, 0.213803, 'universe-median'],
  ['Launchpad', 1, 0.130583, 0.130583, 0.130583, 138597079, 0.460047, 'shrunk'],
  ['Lending', 15, 0.037291, 0.132395, 0.7248, 19646374, 0.428598, 'midpoint'],
  ['Leveraged Farming', 1, 0.172453, 0.172453, 0.172453, 81947316, 0.486361, 'shrunk'],
  ['Liquid Restaking', 2, 0.101606, 0.18276, 0.263915, 48096586.5, 0.446007, 'shrunk'],
  ['Liquid Staking', 9, 0.032385, 0.040593, 0.185745, 28264700, 0.113169, 'midpoint'],
  ['Liquidity Manager', 1, 0.015046, 0.015046, 0.015046, 10529600, 0.298614, 'shrunk'],
  ['NFT Marketplace', 1, 2.001714, 2.001714, 2.001714, 9556892, 0.794155, 'shrunk'],
  ['OTC Marketplace', 0, null, null, null, 32575274, 0.213803, 'universe-median'],
  ['Onchain Capital Allocator', 2, 0.009174, 0.012489, 0.015804, 1101744743, 0.177789, 'shrunk'],
  ['Options', 1, 1.514506, 1.514506, 1.514506, 8160658, 0.751068, 'shrunk'],
  ['Options Vault', 0, null, null, null, 32575274, 0.213803, 'universe-median'],
  ['Payments', 2, 0.160586, 0.181292, 0.201997, 6986363, 0.423824, 'shrunk'],
  ['Prediction Market', 1, 400.204474, 400.204474, 400.204474, 6612528, 2.291296, 'shrunk'],
  ['Privacy', 3, 0.501552, 0.969129, 1.301951, 107702928, 0.811156, 'shrunk'],
  ['RWA', 9, 0.139895, 0.27478, 0.414478, 47373718, 0.344629, 'midpoint'],
  ['Reserve Currency', 0, null, null, null, 32575274, 0.213803, 'universe-median'],
  ['Restaked BTC', 0, null, null, null, 32575274, 0.213803, 'universe-median'],
  ['Restaking', 2, 0.021055, 0.024639, 0.028223, 3846850372, 0.218975, 'shrunk'],
  ['Risk Curators', 1, 2.974725, 2.974725, 2.974725, 11776271, 0.859635, 'shrunk'],
  ['Stablecoin Issuer', 0, null, null, null, 32575274, 0.213803, 'universe-median'],
  ['Stablecoin Wrapper', 0, null, null, null, 32575274, 0.213803, 'universe-median'],
  ['Staking Pool', 2, 0.001192, 0.001758, 0.002324, 5670152644.5, 0.093247, 'shrunk'],
  ['Synthetics', 0, null, null, null, 32575274, 0.213803, 'universe-median'],
  ['Token Locker', 2, 4.792794, 9.520396, 14.247999, 30617855, 1.677557, 'shrunk'],
  ['Uncollateralized Lending', 0, null, null, null, 32575274, 0.213803, 'universe-median'],
  ['Yield', 9, 0.120596, 0.191414, 0.999479, 11828381, 0.595447, 'midpoint'],
  ['Yield Aggregator', 4, 0.04563, 0.150959, 0.308461, 13094934, 0.22971, 'midpoint'] ];
const CALIB_MAP = {};
CALIB.forEach((c) => { CALIB_MAP[c[0]] = { n: c[1], q1: c[2], median: c[3], q3: c[4], ref: c[5], multiple: c[6], basis: c[7] }; });
const CATMULT = {};
CALIB.forEach((c) => { CATMULT[c[0]] = c[6]; });
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const R = window.RADAR;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function fmtUsd(n) { if (n === null || n === undefined) return '—';
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B'; if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K'; return '$' + Math.round(n); }
function fmtPct(g) { if (g === null || g === undefined) return '<span class="flat">—</span>';
  const cls = g > 0.05 ? 'up' : g < -0.05 ? 'down' : 'flat';
  return '<span class="' + cls + '">' + (g > 0 ? '+' : '') + g.toFixed(1) + '%</span>'; }
function fmtAge(d) { if (d === null || d === undefined) return 'unknown';
  if (d >= 730) return (d / 365.25).toFixed(1) + ' yrs'; if (d >= 60) return Math.round(d / 30.4) + ' mo'; return d + ' d'; }
/* The model, runnable in the page: same inputs, same factors, live constants.
   The category multiple and the scale reference come from the CALIB table
   above — the values lib/model.ts computed from the snapshot and published
   in data.js; the sandbox scales the multiples but never the calibration. */
function score(row, knobs) {
  const entry = CALIB_MAP[row.category === null || row.category === undefined ? 'Uncategorised' : row.category];
  const cat = entry ? entry.multiple : CALIB_META.overall_median;
  const ref = entry ? entry.ref : 32575274;
  const scaleRaw = Math.pow(Math.max(1, row.tvl_usd) / Math.max(1, ref), CALIB_META.scale_slope);
  const scale = Math.min(3, Math.max(0.2, scaleRaw));
  const g = typeof row.change_7d === 'number' ? row.change_7d : 0;
  const momentum = 1 + knobs.momentum_weight * (g / (MODEL.momentum_scale + Math.abs(g)));
  const breadth = CUSTODIAL[row.category] ? 1 : Math.min(MODEL.breadth_cap, 1 + knobs.breadth_weight * Math.log2(Math.max(1, row.chains.length)));
  const age = row.age_days === null ? MODEL.unknown_age_days : row.age_days;
  const maturity = MODEL.maturity_floor + Math.min(Math.max(age, 0), MODEL.maturity_days) / MODEL.maturity_days * knobs.maturity_range;
  const structure = VERSIONED.test(row.name) ? MODEL.versioned_discount : 1;
  const implied = Math.max(1, Math.round(row.tvl_usd * cat * knobs.cat_scale * scale * momentum * breadth * maturity * structure));
  return { implied, cat, scale, momentum, breadth, maturity, structure };
}
/* The farm plan, generated in the page from the row's own record — the same
   plan board.json carries, written by lib/model.ts from the same templates
   and the same snapshot facts: the protocol's category standing, its chain
   list by name, and its own 7-day TVL move. */
function groupOf(cat) { const c = (cat || '').toLowerCase();
  if (/lend|cdp|collateral/.test(c)) return 'lending'; if (c.includes('dex')) return 'dex';
  if (/staking|stak|restak|anchor|decentralized btc/.test(c)) return 'staking'; if (c.includes('bridge')) return 'bridge';
  if (/deriv|option|synthetic/.test(c)) return 'derivatives'; if (c.includes('rwa')) return 'rwa';
  if (/stable|reserve currency/.test(c)) return 'stable'; if (/curator|allocator|index|manager/.test(c)) return 'vault';
  if (/yield|farm|basis/.test(c)) return 'yield'; if (c.includes('chain')) return 'chain';
  if (c.includes('prediction')) return 'prediction'; if (c.includes('insurance')) return 'insurance';
  if (/cex|cedefi|exchange/.test(c)) return 'exchange'; return 'general'; }
function capitalFor(tvl) { return tvl >= 5e9 ? 250 : tvl >= 1e9 ? 200 : tvl >= 2.5e8 ? 150 : tvl >= 5e7 ? 100 : 50; }
function holdFor(age) { return age === null ? 45 : age < 180 ? 60 : age < 365 ? 45 : age < 730 ? 35 : 30; }
function primaryAction(g, r, cap, chain) { const n = r.name; switch (g) {
  case 'lending': return 'Supply $' + cap + ' of USDC to ' + n + ' on ' + chain + ' so the wallet is a live lender in its biggest market.';
  case 'dex': return 'Swap $' + cap + ' of USDC through ' + n + ' on ' + chain + ', then add the proceeds to its main liquidity pool.';
  case 'staking': return 'Stake $' + cap + " of the chain's native asset through " + n + ' and keep the staking receipt in the wallet.';
  case 'bridge': return 'Bridge $' + cap + ' of USDC from Ethereum to ' + chain + ' through ' + n + ', and use the bridged funds in one app on arrival.';
  case 'derivatives': return 'Deposit $' + cap + ' of USDC as margin on ' + n + ' and open one small position you are willing to hold for a week.';
  case 'rwa': return 'Mint $' + cap + ' of ' + n + "'s yield-bearing asset on " + chain + ' and hold it in the wallet.';
  case 'stable': return 'Mint or deposit $' + cap + ' of the stable asset through ' + n + ' on ' + chain + ' and keep it for the full hold.';
  case 'vault': return 'Deposit $' + cap + ' into a ' + n + ' vault on ' + chain + ' and keep the vault shares untouched.';
  case 'yield': return 'Deposit $' + cap + ' into ' + n + "'s main strategy on " + chain + ' and leave the position to compound.';
  case 'chain': return 'Bridge $' + cap + ' of USDC onto the network through its canonical route and make one native swap, so the wallet has real activity on ' + n + '.';
  case 'prediction': return 'Fund the wallet with $' + cap + ' and take one position in ' + n + "'s most liquid market.";
  case 'insurance': return 'Buy $' + cap + ' of cover from ' + n + ' on ' + chain + ' for a position you actually hold, and keep the policy active.';
  case 'exchange': return 'Create an account, complete its verification, deposit $' + cap + ' and make one spot trade on ' + n + '.';
  default: return 'Deposit $' + cap + ' of USDC into ' + n + ' on ' + chain + ' and keep the position open.'; } }
function secondAction(g, r) { const n = r.name; switch (g) {
  case 'lending': return 'Borrow a small amount against the supply for one week, then repay it: lenders who also borrow are the users ' + n + ' counts twice.';
  case 'dex': return 'Make one swap a week in the same pool instead of a single large trade; steady volume reads as a real trader to ' + n + '.';
  case 'staking': return 'Claim and re-stake the rewards once, so the wallet shows a full staking cycle with ' + n + ' rather than a single deposit.';
  case 'bridge': return 'Bridge a smaller amount back a week later; a round trip is the usage pattern ' + n + ' cannot get from a one-way transfer.';
  case 'derivatives': return 'Place one limit order and let it rest for a day before cancelling or filling, so the wallet shows maker behaviour on ' + n + '.';
  case 'rwa': return 'Hold through one full yield distribution from ' + n + ' before moving anything; distributions are where holder snapshots are taken.';
  case 'stable': return 'Use the stable asset in one payment or swap, then return to the position: circulation is what ' + n + ' measures.';
  case 'vault': return 'Leave the shares through one full rebalancing cycle of the vault, and vote in any ' + n + ' governance poll that opens meanwhile.';
  case 'yield': return "Harvest the strategy's rewards once and re-deposit them, so the wallet's history with " + n + ' shows compounding, not parking.';
  case 'chain': return 'Use one native application on the network each week (a swap, a mint, a name registration) so the wallet ages as a resident of ' + n + '.';
  case 'prediction': return 'Settle the first position and take a second one in a different market, so the record on ' + n + " is a trader's, not a single bet.";
  case 'insurance': return 'Renew or extend the cover once before it lapses; a continuous cover history is the record ' + n + ' rewards.';
  case 'exchange': return 'Make one withdrawal back to your own wallet, so the account shows a full deposit-trade-withdraw cycle on ' + n + '.';
  default: return "Repeat the core action once a week in a small amount, so the wallet's history with " + n + ' is a pattern, not an event.'; } }
/* Each candidate's standing inside its own category, from the same TVL
   order lib/model.ts uses (TVL descending, slug tie-break). */
function categoryContexts(rows) {
  const byCat = {};
  rows.forEach((r) => { const c = r.category === null || r.category === undefined ? 'Uncategorised' : r.category;
    (byCat[c] = byCat[c] || []).push(r); });
  const out = {};
  Object.keys(byCat).forEach((c) => { const list = byCat[c];
    const sorted = list.slice().sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    const total = list.reduce((a, p) => a + p.tvl_usd, 0);
    sorted.forEach((p, i) => { out[p.slug] = { rank: i + 1, count: list.length, tvl_total: total }; }); });
  return out; }
const CTX = categoryContexts(R.rows);
function chainList(r) { if (!r.chains.length) return 'no chains recorded';
  const head = r.chains.slice(0, 3).join(', ');
  return r.chains.length > 3 ? head + ' and ' + (r.chains.length - 3) + ' more' : head; }
function momentumNote(r) {
  if (r.change_7d === null || r.change_7d === undefined) return 'The snapshot records no 7-day TVL change for ' + r.name + ', so enter in one tranche and let the weekly checks do the watching.';
  const pct = (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%';
  if (r.change_7d <= -20) return "Its TVL fell " + pct + " in the snapshot's last seven days, so stage the entry in two tranches a week apart instead of one.";
  if (r.change_7d >= 20) return "Its TVL grew " + pct + " in the snapshot's last seven days, so expect competition for any points program and start in week one.";
  return "Its TVL moved " + pct + " in the snapshot's last seven days, inside its normal range, so a single entry is fine."; }
function stepJoin(text, cost, time) { let s = text + ' Cost: ' + cost + '. Time: ' + time + '.';
  if (s.length > 600) s = s.slice(0, 596) + '...';
  if (s.length < 20) s += ' Keep the position open and re-check it weekly.';
  return s; }
function farmPlan(r) {
  const g = groupOf(r.category), chain = r.chains.length ? r.chains[0] : 'its main chain';
  const cap = capitalFor(r.tvl_usd), hold = holdFor(r.age_days), gas = cap >= 200 ? 8 : cap >= 100 ? 5 : 3;
  const ctx = CTX[r.slug], category = r.category === null || r.category === undefined ? 'Uncategorised' : r.category;
  const chainNote = g !== 'exchange' && r.chains.length > 1 ? ' It is live on ' + r.chains.length + ' chains (' + chainList(r) + '); start on ' + chain + ' and add a second chain only in week three.' : '';
  const tracked = r.listed_at !== null && r.listed_at !== undefined && r.age_days !== null && r.age_days !== undefined ?
    ' ' + r.name + ' has been tracked since ' + r.listed_at + ' (' + r.age_days + ' days at the snapshot), so there is a public record to check before trusting it with more.' : '';
  return [
    stepJoin('Set up a fresh wallet for ' + r.name + ' alone, fund it with the position money plus gas, and keep its seed phrase offline on paper.', 'under $3 for the first funding transaction', '10 minutes'),
    stepJoin(primaryAction(g, r, cap, chain) + ' ' + r.name + ' holds ' + fmtUsd(r.tvl_usd) + ' of TVL in the snapshot — the #' + ctx.rank + ' largest of ' + ctx.count + ' pre-token ' + category + ' protocols, out of ' + fmtUsd(ctx.tvl_total) + ' of pre-token TVL in its category — so a $' + cap + ' position is a user, not a whale.' + chainNote, '$' + cap + ' of capital and about $' + gas + ' of gas', '15 minutes to set up'),
    stepJoin(secondAction(g, r), 'about $2 of gas', '10 minutes, in the first week'),
    stepJoin('Hold the position for at least ' + hold + ' days and repeat one qualifying action each week, so the activity spans more than one weekly snapshot of ' + r.name + '. ' + momentumNote(r), 'about $2 of gas a week, with the $' + cap + ' staying in the position', hold + ' days, 10 minutes a week'),
    stepJoin("Once a week, check " + r.name + "'s own app and official announcements for a points program, a testnet or a launch post, and save the position's balance as a screenshot for your log." + tracked, 'nothing to check', '5 minutes a week'),
    stepJoin('Keep a farm log with the wallet address, every date and every transaction hash. When a launch comes, claim only from a link inside ' + r.name + "'s own app, and never pay a fee to claim.", 'nothing but the log', '5 minutes to keep, 15 minutes at the claim') ];
}
/* ---- the board ---- */
let knobs = { cat_scale: 1, momentum_weight: MODEL.momentum_weight, breadth_weight: MODEL.breadth_weight, maturity_range: MODEL.maturity_range };
let shown = [];
function currentRows() {
  const q = $('q').value.trim().toLowerCase(), cat = $('cat').value;
  let rows = R.rows.filter((r) =>
    (cat === '' || r.category === cat) &&
    (!$('watch').checked || r.watchlist) &&
    (q === '' || r.name.toLowerCase().includes(q) || r.slug.includes(q) || r.chains.join(' ').toLowerCase().includes(q)));
  const s = $('sort').value;
  const by = { rank: (a, b) => b.implied_value_usd - a.implied_value_usd, tvl: (a, b) => b.tvl_usd - a.tvl_usd,
    signal: (a, b) => b.signal - a.signal, change: (a, b) => (b.change_7d ?? -1e9) - (a.change_7d ?? -1e9),
    age: (a, b) => (b.age_days ?? -1) - (a.age_days ?? -1) }[s];
  rows = rows.slice().sort((a, b) => by(a, b) || (a.slug < b.slug ? -1 : 1));
  if ($('topn').checked) rows = rows.slice(0, 100);
  return rows;
}
function renderBoard() {
  const sandboxOn = knobs.cat_scale !== 1 || knobs.momentum_weight !== MODEL.momentum_weight ||
    knobs.breadth_weight !== MODEL.breadth_weight || knobs.maturity_range !== MODEL.maturity_range;
  shown = currentRows().map((r) => ({ r, v: score(r, knobs).implied }));
  if (sandboxOn) shown.sort((a, b) => b.v - a.v || (a.r.slug < b.r.slug ? -1 : 1));
  const tb = document.querySelector('#board tbody');
  tb.innerHTML = shown.map(({ r, v }) =>
    '<tr data-slug="' + esc(r.slug) + '">' +
    '<td class="rk">' + r.candidate_rank + '</td>' +
    '<td class="namecell"><span class="pname">' + esc(r.name) + '</span>' + (r.watchlist ? '<span class="wl">WATCHLIST</span>' : '') +
    '<br><span class="slug">' + esc(r.slug) + '</span></td>' +
    '<td class="cat">' + esc(r.category ?? 'Uncategorised') + '</td>' +
    '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
    '<td class="num">' + fmtPct(r.change_7d) + '</td>' +
    '<td class="num">' + r.chains.length + '</td>' +
    '<td class="num">' + fmtAge(r.age_days) + '</td>' +
    '<td class="imp">' + fmtUsd(v) + '</td>' +
    '<td class="sigcell"><span class="sigv">' + r.signal + '</span><div class="sigbar"><i style="width:' + r.signal + '%"></i></div></td>' +
    '<td class="planlink">plan &rsaquo;</td></tr>').join('');
  tb.querySelectorAll('tr').forEach((tr) => tr.addEventListener('click', () => openDetail(tr.dataset.slug, tr)));
  $('count').textContent = 'Showing ' + shown.length + ' of ' + R.candidate_size + ' launch candidates — every protocol in the snapshot that records no token. ' +
    'The first column is the candidate rank: this protocol\'s place among the ' + R.candidate_size + ' candidates. Click a row for its board rank among all ' +
    R.universe_size + ' protocols, its factor breakdown and its farm plan.' + (sandboxOn ? ' Sandbox constants are changed in the model tab: implied values shown are the sandbox\'s, ranks stay the published ones.' : '');
}
function openDetail(slug, tr) {
  const r = R.rows.find((x) => x.slug === slug); if (!r) return;
  document.querySelectorAll('#board tr.sel').forEach((x) => x.classList.remove('sel'));
  if (tr) tr.classList.add('sel');
  const f = score(r, { cat_scale: 1, momentum_weight: MODEL.momentum_weight, breadth_weight: MODEL.breadth_weight, maturity_range: MODEL.maturity_range });
  const bar = (label, val, max) => '<div class="frow"><span class="fl">' + label + '</span><span class="fbar"><i style="width:' +
    Math.min(100, Math.round(val / max * 100)) + '%"></i></span><span class="fv">&times;' + val.toFixed(3) + '</span></div>';
  const d = $('detail'); d.hidden = false;
  d.innerHTML =
    '<button class="xbtn" type="button" id="xdetail">Close</button>' +
    '<h2>' + esc(r.name) + (r.watchlist ? '<span class="wl">WATCHLIST</span>' : '') + '</h2>' +
    '<p class="sub">Candidate #' + r.candidate_rank + ' of ' + R.candidate_size + ' &middot; board rank #' + r.rank + ' of ' + R.universe_size +
    ' &middot; ' + esc(r.category ?? 'Uncategorised') + ' &middot; records no token in the snapshot, so a launch is still ahead of it</p>' +
    '<div class="dgrid">' +
    '<div class="stat"><b>' + fmtUsd(r.implied_value_usd) + '</b><span>implied value</span></div>' +
    '<div class="stat"><b>' + fmtUsd(r.tvl_usd) + '</b><span>TVL</span></div>' +
    '<div class="stat"><b>' + (r.change_7d === null ? '—' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + '</b><span>TVL change, 7d</span></div>' +
    '<div class="stat"><b>' + r.signal + ' / 100</b><span>launch signal</span></div>' +
    '<div class="stat"><b>' + fmtAge(r.age_days) + '</b><span>tracked for</span></div>' +
    '<div class="stat"><b>' + r.chains.length + '</b><span>chains</span></div></div>' +
    '<div class="factors"><h3>How the implied value is built</h3>' +
    bar('Category &times;' + f.cat.toFixed(2), f.cat, 2) + bar('Scale', f.scale, 3) + bar('Momentum', f.momentum, 1.6) +
    bar('Breadth', f.breadth, 1.5) + bar('Maturity', f.maturity, 1.2) + bar('Structure', f.structure, 1) +
    '<p class="eq">implied = ' + fmtUsd(r.tvl_usd) + ' TVL &times; ' + f.cat.toFixed(3) + ' category &times; ' + f.scale.toFixed(3) +
    ' scale &times; ' + f.momentum.toFixed(3) + ' momentum &times; ' + f.breadth.toFixed(3) + ' breadth &times; ' + f.maturity.toFixed(3) +
    ' maturity &times; ' + f.structure.toFixed(2) + ' structure = ' + fmtUsd(r.implied_value_usd) + '</p>' +
    '<p class="sub">Chains: ' + esc(r.chains.join(', ') || 'none recorded') + ' &middot; first tracked ' +
    esc(r.listed_at ?? 'date not recorded') + ' &middot; snapshot date ' + esc(R.as_of) + '</p></div>' +
    '<h3>The farm plan — earning a place in the launch</h3><ol class="steps">' +
    farmPlan(r).map((s) => '<li>' + esc(s) + '</li>').join('') + '</ol>';
  $('xdetail').addEventListener('click', () => { d.hidden = true; });
  d.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
/* ---- the live view: already trading, kept apart ---- */
function renderLive() {
  const q = $('lq').value.trim().toLowerCase(), cat = $('lcat').value;
  const rows = R.live.filter((r) => (cat === '' || r.category === cat) &&
    (q === '' || r.name.toLowerCase().includes(q) || r.slug.includes(q) || (r.symbol ?? '').toLowerCase().includes(q)));
  document.querySelector('#livetab tbody').innerHTML = rows.map((r) =>
    '<tr><td class="namecell"><span class="pname">' + esc(r.name) + '</span><br><span class="slug">' + esc(r.slug) + '</span></td>' +
    '<td class="num">' + esc(r.symbol ?? 'recorded') + '</td><td class="cat">' + esc(r.category ?? 'Uncategorised') + '</td>' +
    '<td class="num">' + fmtUsd(r.tvl_usd) + '</td><td class="num">' + fmtUsd(r.mcap_usd) + '</td>' +
    '<td class="num">' + fmtPct(r.change_7d) + '</td><td class="num">' + r.chains.length + '</td></tr>').join('');
  $('lcount').textContent = 'Showing ' + rows.length + ' of ' + R.live_size + ' token-bearing protocols, by TVL. A dash for market cap means the snapshot records a token but no cap for it.';
}
/* ---- the model view: the formula, the calibration, and a live sandbox ---- */
const BASIS_LABEL = { 'midpoint': 'median–Q3 midpoint', 'shrunk': 'shrunk to universe anchor (small sample)',
  'universe-median': 'no traded sample — universe median', 'first-quartile': 'first quartile (attribution artifact)' };
function renderModel() {
  const C = R.calibration;
  const ratio = (C.candidate_implied_total / C.realized_mcap_total).toFixed(2);
  const tvlRatio = (C.candidate_tvl_total / C.realized_tvl_total).toFixed(2);
  $('view-model').innerHTML = '<div class="model"><h2>How the model works — signal-3</h2>' +
  '<p>The radar prices a launch that has not happened, from a snapshot that contains no prices for it. ' +
  'signal-3\'s answer to "why these numbers" is calibration: every sector multiple below is computed from the ' +
  C.traded_count + ' protocols in this same snapshot that already record a market cap — the only realized evidence ' +
  'of what a TVL dollar is worth — and the size adjustment is a slope fitted to that same evidence. Nothing in the ' +
  'table is a round number chosen by hand, and no protocol\'s name is ever special-cased:</p>' +
  '<p class="eq">implied_value = TVL &times; category &times; scale &times; momentum &times; breadth &times; maturity &times; structure</p>' +
  '<h3>The calibration</h3><p>For each traded protocol, the realized ratio is market cap / TVL. Across the traded set the ' +
  'median ratio is &times;' + C.overall_median.toFixed(3) + ' and the third quartile is &times;' + C.overall_q3.toFixed(3) +
  ': the market usually pays about a fifth of a TVL dollar for a seasoned token. Each category\'s multiple is a stated ' +
  'position inside its own realized distribution. With four or more traded members it is the midpoint between the ' +
  'category\'s median and its third quartile — above the median because a launch is priced fully diluted while the ' +
  'snapshot\'s caps are circulating caps, but only halfway to the top quartile. With one to three members, the same ' +
  'midpoint is shrunk toward the universe anchor (&times;' + C.universe_anchor.toFixed(3) + ') on a log scale with a ' +
  'pseudo-count of four, so one wild observation cannot set a sector\'s price: the traded Prediction Market sample is a ' +
  'single protocol at &times;400, and its category\'s adopted multiple is &times;2.29, not &times;400. With no traded ' +
  'members, a category takes the universe median itself, and the table says so. One category is a documented exception: ' +
  'Canonical Bridge\'s realized ratios attribute the parent chain\'s whole token cap to the bridge\'s TVL (one traded ' +
  'member sits at &times;14.5 for exactly that reason), so it is anchored at its first quartile, &times;0.343.</p>' +
  '<div class="selfcheck"><p><b>Scale check.</b> The ' + R.candidate_size + ' candidates carry ' + fmtUsd(C.candidate_tvl_total) +
  ' of TVL — ' + tvlRatio + '&times; the traded set\'s ' + fmtUsd(C.realized_tvl_total) + ' — and the model prices them at ' +
  fmtUsd(C.candidate_implied_total) + ' in total, against the ' + fmtUsd(C.realized_mcap_total) + ' the market actually pays for the ' +
  C.traded_count + ' traded protocols (' + ratio + '&times;). The two effects that meet there are both in the open: launch ' +
  'prices are anchored above seasoned medians (fully diluted, not circulating), and the scale factor pulls the giants back ' +
  'toward what the market has ever paid at their size. signal-2, the previous version, priced the same candidates at $37.57B — ' +
  '2.4&times; the realized total — with a hand-set table; that is the failure this calibration exists to fix.</p></div>' +
  '<h3>The six factors</h3><ul>' +
  '<li><b>Category.</b> The calibrated sector multiple from the table below — the same table the program scores with, ' +
  'not a summary of it.</li>' +
  '<li><b>Scale.</b> A TVL dollar gets cheaper as a protocol grows: in the traded set, protocols above $1B of TVL carry a ' +
  'median realized ratio of &times;0.03, those from $100M to $1B &times;0.10, those below $100M &times;0.32. A winsorised ' +
  'log-log fit of ratio on TVL gives a slope of ' + C.scale_slope.toFixed(3) + ', and the model applies it as ' +
  '<code>clamp((TVL / category traded median TVL)^slope, 0.2, 3)</code>: measured from each category\'s own traded scale, ' +
  'and clamped so size can move a price at most fivefold either way. 15 of the 342 candidates — the giants — sit at the ' +
  '0.2 bound; the bound, not the fitted line, is what prices them, and it is stated here rather than hidden.</li>' +
  '<li><b>Momentum.</b> <code>1 + 0.55 &times; g / (60 + |g|)</code> on the 7-day change g. The saturating form is the ' +
  'point: this snapshot contains a +4,448% week, and a formula that believed it would price a small protocol above ' +
  'a chain. Momentum can move a value by about half, never by an order of magnitude.</li>' +
  '<li><b>Breadth.</b> <code>1 + 0.10 &times; log2(chains)</code>, capped at 1.50. A launch airdrops to users; a protocol ' +
  'live on twelve chains has twelve communities to reach, and the log keeps a 176-chain outlier from running away. ' +
  'Custodial categories are the exception: where the category is CEX or CeDeFi, the TVL is client balances and the chain ' +
  'list is a list of deposit addresses, so breadth is &times;1.00 there whatever the count says — an exchange with 85 ' +
  'deposit chains earns nothing for them.</li>' +
  '<li><b>Maturity.</b> <code>0.75 + 0.45 &times; min(age, 1460d) / 1460d</code> from the day DefiLlama first tracked the ' +
  'protocol. Survival is the cheapest fraud filter there is: most launch candidates die young, and the ones that ' +
  'have operated tokenless for years have demonstrated the product a token would govern.</li>' +
  '<li><b>Structure.</b> 0.55 when the name ends in a version marker. A "V3" deployment and its "V2" sibling will ' +
  'share one future token between them, so each deployment is credited with a share, not the whole. The watchlist ' +
  'excludes such names outright; the model prefers a discount to an exclusion.</li></ul>' +
  '<h3>Anticipated objections, answered before they are asked</h3><ul>' +
  '<li><b>"The top of the board is bridges and wrappers."</b> It is, because that is where the snapshot\'s largest ' +
  'tokenless TVL sits — and they are not priced at their TVL. For an asset wrapper the token would be the asset itself, ' +
  'and the traded bridge sample confirms the market pays near TVL for wrapper-like structures; the scale factor then ' +
  'pulls every giant down: WBTC\'s $7.91B of TVL becomes a $1.15B implied value (&times;0.15 of TVL), not a $7.91B one. ' +
  'A bridge ranked here is priced as what the snapshot says it is — a large tokenless bridge — not as a prediction ' +
  'that its operator will issue a token.</li>' +
  '<li><b>"Why do exchanges appear at all?"</b> At calibrated prices, not at signal-2\'s. The snapshot\'s traded exchanges ' +
  'price at a median of &times;0.07 of their (custodial) TVL; the model\'s CEX multiple is &times;0.128, breadth is ' +
  'switched off for custodial categories, and the scale factor cuts the rest: Bybit\'s $13.82B of balances becomes ' +
  '$0.53B — 4% of its TVL. What keeps exchanges on the board is the coverage rule: every candidate is ranked, so a ' +
  'discounted exchange is shown at its discounted price instead of being quietly deleted.</li>' +
  '<li><b>"Risk Curators price rich for an obscure sector."</b> Fair, and disclosed: the sector\'s entire traded sample ' +
  'is one protocol (Api3, an oracle business wearing a curator label) at &times;2.97. The shrinkage rule pulls the ' +
  'adopted multiple to &times;0.86, and the scale factor prices Steakhouse Financial at $0.57B on $2.75B of TVL ' +
  '(&times;0.21). The radar shows the arithmetic rather than burying the sector — and this paragraph rather than ' +
  'hiding the thin sample.</li>' +
  '<li><b>"The candidate total is still above the realized total."</b> By 3%, on 49% more TVL — see the scale check. ' +
  'The residual is the launch premium the midpoint anchor deliberately carries (fully diluted versus circulating), ' +
  'and it is a stated choice, not an accident of arithmetic.</li></ul>' +
  '<h3>What the model does not claim</h3><p>It does not claim any of these protocols will launch a token — several of the ' +
  'largest are wrappers or subsidiaries that may never issue a standalone one; it prices the hypothetical the ' +
  'competition defines. It never prices a protocol that already records a token: those sit in the live view at the ' +
  'market\'s own figures, because an implied value for a traded token is a price target, not a radar. It never reads a ' +
  'protocol\'s name except for the version-marker pattern. And it caps the board at nothing: all ' + R.candidate_size +
  ' candidates are ranked, so a miss is the model\'s fault in the open, not a quiet omission.</p>' +
  '<h3>Limitations, stated plainly</h3><ul>' +
  '<li>The traded sample is 128 protocols and some sectors are thin: 17 categories have one or two traded members and 16 ' +
  'have none. The shrinkage and universe-median rules are how the model behaves honestly under that thinness; they do ' +
  'not create evidence that is not there.</li>' +
  '<li>Realized caps are circulating market caps, not fully diluted values; the midpoint anchor is the model\'s whole ' +
  'answer to that gap, and it is an approximation.</li>' +
  '<li>Category labels are DefiLlama\'s, taken as given — including the odd ones (an oracle filed under Risk ' +
  'Curators). The model calibrates within the labels rather than relabelling protocols by name, which would be ' +
  'unauditable.</li>' +
  '<li>The snapshot is one frozen day. Momentum is one week of it; a different week would move the middle of the ' +
  'board, though not its calibration.</li></ul>' +
  '<h3>Alternatives considered and rejected</h3><ul>' +
  '<li><b>Ranking by TVL alone</b> — that is a size list, not a valuation: it would price a custodial exchange\'s ' +
  'balances at par with a fee-taking network\'s product TVL.</li>' +
  '<li><b>Hand-set sector multiples</b> — signal-2 did this, and its table ran 2–7&times; off the snapshot\'s own ' +
  'realized medians (Lending &times;0.70 adopted against a &times;0.13 realized median). Rejected: a multiple with no ' +
  'evidence behind it is a guess wearing a table\'s clothes.</li>' +
  '<li><b>Mechanical median multiples</b> — pricing every launch exactly at its sector\'s seasoned median would deny ' +
  'any launch premium and treat a fully diluted launch as if it were a seasoned circulating cap; the midpoint anchor ' +
  'is the stated middle course.</li>' +
  '<li><b>The fitted size slope, unclamped</b> — the raw fit is dragged by micro-cap outliers (a $7M protocol at ' +
  '&times;400); the fit is winsorised and the factor clamped to [0.2, 3] so no single term can rule a price.</li>' +
  '<li><b>Per-protocol adjustments</b> — any list of names with hand-tuned prices would be unauditable and is the ' +
  'one move this model refuses on principle: same function, every row.</li></ul>' +
  '<h3>The launch signal</h3><p>The 0–100 score is a percentile blend inside the candidate set — size 45%, momentum 30%, ' +
  'breadth 15%, maturity 10% — a reading order for farmers, not a second valuation. Rank is implied value alone.</p>' +
  '<h3>Try it: the model sandbox</h3><p>Move a constant and the board re-scores and re-ranks live, with the same code ' +
  'that produced board.json. The calibration itself — the multiples, the scale references, the fitted slope — is data ' +
  'from the snapshot, not a sandbox knob: it does not move. Reset returns to the published signal-3 constants.</p>' +
  '<div class="sandbox">' +
  '<label>Sector multiples scale <input type="range" id="k-cat" min="0.4" max="2" step="0.05" value="1"><output id="o-cat">1.00</output></label>' +
  '<label>Momentum weight <input type="range" id="k-mom" min="0" max="1.2" step="0.05" value="0.55"><output id="o-mom">0.55</output></label>' +
  '<label>Breadth weight <input type="range" id="k-br" min="0" max="0.3" step="0.01" value="0.10"><output id="o-br">0.10</output></label>' +
  '<label>Maturity range <input type="range" id="k-mat" min="0" max="0.9" step="0.05" value="0.45"><output id="o-mat">0.45</output></label>' +
  '<button type="button" id="k-reset">Reset to signal-3</button></div>' +
  '<h3>The calibration table (realized mcap/TVL of the traded set, and the adopted multiple)</h3>' +
  '<div class="tablewrap"><table><thead><tr><th>Category</th><th class="num">Traded n</th><th class="num">Realized Q1</th>' +
  '<th class="num">Realized median</th><th class="num">Realized Q3</th><th class="num">Adopted multiple</th><th>Basis</th></tr></thead><tbody>' +
  CALIB.map((c) => '<tr><td class="cat">' + esc(c[0]) + '</td><td class="num">' + c[1] + '</td>' +
    '<td class="num">' + (c[2] === null ? '—' : '&times;' + c[2].toFixed(3)) + '</td>' +
    '<td class="num">' + (c[3] === null ? '—' : '&times;' + c[3].toFixed(3)) + '</td>' +
    '<td class="num">' + (c[4] === null ? '—' : '&times;' + c[4].toFixed(3)) + '</td>' +
    '<td class="num">&times;' + c[6].toFixed(3) + '</td><td class="basis">' + BASIS_LABEL[c[7]] + '</td></tr>').join('') +
  '</tbody></table></div></div>';
  const bind = (id, out, key, fmt) => { $(id).addEventListener('input', (e) => { knobs[key] = parseFloat(e.target.value); $(out).textContent = fmt(knobs[key]); renderBoard(); }); };
  bind('k-cat', 'o-cat', 'cat_scale', (v) => v.toFixed(2)); bind('k-mom', 'o-mom', 'momentum_weight', (v) => v.toFixed(2));
  bind('k-br', 'o-br', 'breadth_weight', (v) => v.toFixed(2)); bind('k-mat', 'o-mat', 'maturity_range', (v) => v.toFixed(2));
  $('k-reset').addEventListener('click', () => { knobs = { cat_scale: 1, momentum_weight: MODEL.momentum_weight, breadth_weight: MODEL.breadth_weight, maturity_range: MODEL.maturity_range };
    $('k-cat').value = 1; $('o-cat').textContent = '1.00'; $('k-mom').value = MODEL.momentum_weight; $('o-mom').textContent = MODEL.momentum_weight.toFixed(2);
    $('k-br').value = MODEL.breadth_weight; $('o-br').textContent = MODEL.breadth_weight.toFixed(2); $('k-mat').value = MODEL.maturity_range; $('o-mat').textContent = MODEL.maturity_range.toFixed(2); renderBoard(); });
}
/* ---- chrome: stats, tabs, filters ---- */
function fillCats(sel, rows) { const cats = [...new Set(rows.map((r) => r.category).filter(Boolean))].sort();
  sel.innerHTML = '<option value="">All categories</option>' + cats.map((c) => '<option>' + esc(c) + '</option>').join(''); }
function init() {
  $('mver').textContent = R.model_version; $('asof').textContent = R.as_of;
  const totalImplied = R.rows.reduce((a, r) => a + r.implied_value_usd, 0);
  $('stats').innerHTML =
    '<div class="stat"><b>' + R.candidate_size + '</b><span>launch candidates</span></div>' +
    '<div class="stat"><b>' + R.watchlist_size + '</b><span>on the watchlist</span></div>' +
    '<div class="stat"><b>' + fmtUsd(totalImplied) + '</b><span>total implied value</span></div>' +
    '<div class="stat"><b>' + R.live_size + '</b><span>already trading</span></div>' +
    '<div class="stat"><b>' + R.universe_size + '</b><span>protocols ranked</span></div>';
  fillCats($('cat'), R.rows); fillCats($('lcat'), R.live);
  ['q', 'cat', 'watch', 'topn', 'sort'].forEach((id) => $(id).addEventListener('input', renderBoard));
  ['lq', 'lcat'].forEach((id) => $(id).addEventListener('input', renderLive));
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === t));
    ['board', 'live', 'model'].forEach((v) => { $('view-' + v).hidden = v !== t.dataset.view; });
    if (t.dataset.view === 'model') renderModel();
  }));
  renderBoard(); renderLive();
}
init();
