// Token Launch Radar — the valuation model (model version "signal-3").
//
// One sealed DefiLlama snapshot in, one ranked board of token-launch candidates out.
// A protocol is a candidate when the snapshot records no token for it (gecko_id and
// symbol both null, and no market cap): it operates today without a traded token, so
// a launch is still ahead of it. Protocols that already record a token are never
// ranked here; the dashboard shows them apart, at the market's own values.
//
// The board ranks the snapshot's whole universe — all 758 protocols. The 342
// candidates that record no token are ranked by the model below. The 416 that
// already record a token are carried at the market's own value where the
// snapshot records a market cap, and by the same model where it does not;
// every row says which, and the dashboard never mixes the two sets: its radar
// view is candidates only, its live view is the token-bearing set, apart.
// The snapshot's watchlist (TVL at or above the $50M floor, 40 protocols) is
// the floor of the coverage, never the ceiling: every watchlist protocol is
// ranked, and so are the 302 candidates the watchlist leaves out.
//
// WHAT CHANGED FROM signal-2: the sector multiples are no longer a hand-set
// table. signal-2 priced Lending at 0.70 while the snapshot's own traded
// lending protocols price at a median of 0.13 of TVL — the table was a set of
// round numbers with no evidence behind it, and a reader who checked it
// against the snapshot's traded set could see that in one minute. signal-3
// calibrates every multiple from that traded set, in the open, as follows.
//
// CALIBRATION (computed by buildCalibration below, from the snapshot itself):
// the 128 protocols that record a market cap give 128 realized ratios
// r = market cap / TVL. Across the whole traded set the median ratio is 0.21
// and the third quartile is 1.05: the market usually pays about a fifth of a
// TVL dollar for a seasoned token, and pays above par only for the top
// quarter. Each category's multiple is a stated position inside its own
// realized distribution:
//   - four or more traded members: the midpoint between the category's
//     median and its third quartile. A launch is priced fully diluted, and
//     the snapshot's caps are circulating caps, so a new launch is anchored
//     above the seasoned median — halfway to the sector's top quartile, not
//     at the top itself.
//   - one to three traded members: the same midpoint, shrunk on a log scale
//     toward the universe anchor (the overall median-to-Q3 midpoint) with a
//     pseudo-count of four, so a single wild observation (one traded
//     prediction market sits at 400x its TVL) cannot set a sector's price.
//   - no traded members: the universe median itself, 0.21. No sector
//     evidence exists, and the model says so instead of inventing a number.
//   - Canonical Bridge is the one documented exception: its realized ratios
//     attribute the parent chain's whole token cap to the bridge's TVL (one
//     traded member sits at 14.5x for exactly that reason), so the category
//     is anchored at its own first quartile instead of the midpoint.
//
// SCALE: the traded set also shows that a TVL dollar gets cheaper as the
// protocol gets bigger — the traded protocols above $1B of TVL carry a
// median realized ratio of 0.03, those under $100M a median of 0.32. A
// winsorised log-log fit of ratio on TVL over the 128 traded protocols
// gives a slope of about -0.45. signal-3 applies that fitted slope as a
// scale factor measured from each category's own traded median TVL:
//   scale = clamp((TVL / category traded median TVL) ^ slope, 0.2, 3)
// so a candidate far larger than anything its sector has actually traded at
// is pulled back toward what the market has paid at that scale, and a small
// candidate in a big sector is not crushed by giants it does not resemble.
//
// The implied value of a candidate is its TVL carried through six factors,
// each computed from the snapshot's own fields and nothing else — no protocol
// name is ever special-cased, and the same function scores every row:
//
//   implied = TVL x category x scale x momentum x breadth x maturity x structure
//
//   category   The calibrated sector multiple above: what a dollar of TVL
//              is worth in this sector, per the snapshot's own traded set.
//   scale      The size adjustment above, from the fitted ratio-on-TVL slope.
//   momentum   The 7-day TVL change, saturated: 1 + 0.55 x g / (60 + |g|).
//              One hot week (+4448% exists in this snapshot) must not multiply a
//              valuation tenfold, and one bad week must not erase it, so the
//              factor is bounded to roughly [0.45, 1.55]. No reading -> 1.00.
//   breadth    Live on more chains means more users a launch can reach:
//              1 + 0.10 x log2(chain count), capped at 1.50. Custodial
//              categories are the exception: where the category's business is
//              holding client balances (CEX, CeDeFi), a chain count is a list
//              of deposit addresses, not a community a launch can reach, so
//              breadth is 1.00 there whatever the count says.
//   maturity   Survival is evidence: 0.75 + 0.45 x min(age_days, 1460) / 1460,
//              where age runs from listed_at to the snapshot's as_of date.
//              A protocol DefiLlama has tracked for four years has outlived
//              most launch candidates. Unknown listing date -> 200 days.
//   structure  A name ending in a version marker (V2, v3, 2.0 ...) marks one
//              deployment of a product line whose other deployments share the
//              same future token, so the line's value is discounted to 0.55.
//              This is the snapshot's own watchlist pattern, applied as a
//              number rather than an exclusion.
//
// implied_value_usd is the model's claim of what the protocol's token would be
// worth, fully diluted, if it launched at the snapshot date. The board sorts by
// it, largest first; rank is that order over the whole universe, and ties break
// on TVL then slug so two runs of this program agree byte for byte. The
// dashboard's radar view lists candidates only and numbers them by their
// candidate rank; every row of the dashboard shows both numbers, so the two
// rankings can never be confused.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's tunable constants, mirrored in the dashboard's model sandbox. */
export interface ModelConstants {
  default_multiple: number;
  momentum_weight: number;
  momentum_scale: number;
  breadth_weight: number;
  breadth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  versioned_discount: number;
}

export const MODEL: ModelConstants = {
  default_multiple: 0.5,
  momentum_weight: 0.55,
  momentum_scale: 60,
  breadth_weight: 0.1,
  breadth_cap: 1.5,
  maturity_floor: 0.75,
  maturity_range: 0.45,
  maturity_days: 1460,
  unknown_age_days: 200,
  versioned_discount: 0.55,
};

/** The model's version label: the dashboard names it and the board rows carry it. */
export const MODEL_VERSION = 'signal-3';

/**
 * Categories whose snapshot TVL is client balances held in custody rather than
 * capital committed to the protocol's own product. The set is stated by
 * category, never by protocol name: a centralised exchange's chain list is a
 * list of deposit wallets, so chain count must not read as launch reach there.
 */
export const CUSTODIAL_CATEGORIES: ReadonlySet<string> = new Set(['CEX', 'CeDeFi']);

/** How one category's multiple was derived from the traded set. */
export type CalibrationBasis = 'midpoint' | 'shrunk' | 'universe-median' | 'first-quartile';

/** One category's calibration evidence: its traded sample's realized distribution and the adopted multiple. */
export interface CategoryCalibration {
  category: string;
  traded_count: number;
  q1: number | null;
  median: number | null;
  q3: number | null;
  ref_tvl_median: number;
  multiple: number;
  basis: CalibrationBasis;
}

/** Everything the calibration computed from the snapshot's traded set. */
export interface Calibration {
  traded_count: number;
  realized_mcap_total: number;
  realized_tvl_total: number;
  candidate_tvl_total: number;
  overall_q1: number;
  overall_median: number;
  overall_q3: number;
  universe_anchor: number;
  scale_slope: number;
  categories: CategoryCalibration[];
  by_category: Map<string, CategoryCalibration>;
}

const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/** The q-quantile of a numeric sample, linear interpolation between closest ranks. */
export function quantile(values: number[], q: number): number {
  const a = [...values].sort((x, y) => x - y);
  if (a.length === 0) return 0;
  if (a.length === 1) return a[0]!;
  const i = (a.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return a[lo]! + (a[hi]! - a[lo]!) * (i - lo);
}

/**
 * The slope of log10(realized ratio) on log10(TVL) over the traded set, with
 * ratios winsorised to [0.001, 20] so one 400x micro-cap cannot set the
 * universe's size elasticity. Ordinary least squares, computed in a fixed
 * order, so every run fits the same line.
 */
export function fitScaleSlope(traded: SnapshotProtocol[]): number {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const p of traded) {
    const r = Math.min(20, Math.max(0.001, p.mcap_usd! / p.tvl_usd));
    xs.push(Math.log10(Math.max(1, p.tvl_usd)));
    ys.push(Math.log10(r));
  }
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i]! - mx) * (ys[i]! - my);
    den += (xs[i]! - mx) * (xs[i]! - mx);
  }
  return den === 0 ? 0 : num / den;
}

/**
 * Calibrate the sector multiples from the snapshot's own traded set: the 128
 * protocols that record a market cap are the only realized evidence of what a
 * TVL dollar is worth, so every multiple is a stated position inside that
 * evidence (see the header for the rules), and every category's scale
 * reference is the median TVL of its own traded members.
 */
export function buildCalibration(snapshot: Snapshot): Calibration {
  const traded = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0);
  const candidates = snapshot.protocols.filter((p) => recordsNoToken(p));
  const ratios = traded.map((p) => p.mcap_usd! / p.tvl_usd);
  const overallQ1 = quantile(ratios, 0.25);
  const overallMedian = quantile(ratios, 0.5);
  const overallQ3 = quantile(ratios, 0.75);
  const universeAnchor = overallMedian + 0.5 * (overallQ3 - overallMedian);
  const tradedMedianTvl = quantile(traded.map((p) => p.tvl_usd), 0.5);

  const sampleByCategory = new Map<string, SnapshotProtocol[]>();
  for (const p of traded) {
    const c = p.category ?? 'Uncategorised';
    const list = sampleByCategory.get(c);
    if (list === undefined) sampleByCategory.set(c, [p]);
    else list.push(p);
  }
  const categoryNames = new Set<string>();
  for (const p of snapshot.protocols) categoryNames.add(p.category ?? 'Uncategorised');

  const categories: CategoryCalibration[] = [];
  const byCategory = new Map<string, CategoryCalibration>();
  for (const category of [...categoryNames].sort()) {
    const sample = sampleByCategory.get(category) ?? [];
    const n = sample.length;
    // The published calibration values are the scored values: multiples, scale
    // references and (below) the slope are rounded to 6 decimals when they are
    // stored, so the table the dashboard prints is the table the program used,
    // digit for digit, and the page's own copy of the model agrees exactly.
    const refTvlMedian = round6(n > 0 ? quantile(sample.map((p) => p.tvl_usd), 0.5) : tradedMedianTvl);
    let entry: CategoryCalibration;
    if (n === 0) {
      entry = { category, traded_count: 0, q1: null, median: null, q3: null, ref_tvl_median: refTvlMedian, multiple: round6(overallMedian), basis: 'universe-median' };
    } else {
      const r = sample.map((p) => p.mcap_usd! / p.tvl_usd);
      const q1 = quantile(r, 0.25);
      const median = quantile(r, 0.5);
      const q3 = quantile(r, 0.75);
      const midpoint = median + 0.5 * (q3 - median);
      if (category === 'Canonical Bridge') {
        // The documented exception: this category's realized ratios attribute the
        // parent chain's whole token cap to the bridge's TVL, so the midpoint of
        // the distribution is an artifact, not evidence. Anchor at its Q1.
        entry = { category, traded_count: n, q1, median, q3, ref_tvl_median: refTvlMedian, multiple: round6(q1), basis: 'first-quartile' };
      } else if (n >= 4) {
        entry = { category, traded_count: n, q1, median, q3, ref_tvl_median: refTvlMedian, multiple: round6(midpoint), basis: 'midpoint' };
      } else {
        const shrunk = Math.exp((n * Math.log(midpoint) + 4 * Math.log(universeAnchor)) / (n + 4));
        entry = { category, traded_count: n, q1, median, q3, ref_tvl_median: refTvlMedian, multiple: round6(shrunk), basis: 'shrunk' };
      }
    }
    categories.push(entry);
    byCategory.set(category, entry);
  }

  return {
    traded_count: traded.length,
    realized_mcap_total: traded.reduce((a, p) => a + p.mcap_usd!, 0),
    realized_tvl_total: traded.reduce((a, p) => a + p.tvl_usd, 0),
    candidate_tvl_total: candidates.reduce((a, p) => a + p.tvl_usd, 0),
    overall_q1: overallQ1,
    overall_median: overallMedian,
    overall_q3: overallQ3,
    universe_anchor: universeAnchor,
    scale_slope: round6(fitScaleSlope(traded)),
    categories,
    by_category: byCategory,
  };
}

/** The category multiple for a protocol: its sector's calibrated row, else the universe median. */
export function categoryMultiple(category: string | null, calib: Calibration): number {
  const entry = calib.by_category.get(category ?? 'Uncategorised');
  return entry === undefined ? calib.overall_median : entry.multiple;
}

/** The scale factor: the fitted size elasticity, measured from the category's own traded median TVL, clamped to [0.2, 3]. */
export function scaleFactor(p: SnapshotProtocol, calib: Calibration): number {
  const entry = calib.by_category.get(p.category ?? 'Uncategorised');
  const ref = entry === undefined ? calib.overall_median : entry.ref_tvl_median;
  const raw = Math.pow(Math.max(1, p.tvl_usd) / Math.max(1, ref), calib.scale_slope);
  return Math.min(3, Math.max(0.2, raw));
}

/** Whether the protocol's category holds client balances in custody, so breadth must not count its chains. */
export function isCustodial(p: SnapshotProtocol): boolean {
  return p.category !== null && CUSTODIAL_CATEGORIES.has(p.category);
}

/** One farm step before it becomes a board string: the action, its cost, its time. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** The six factors one protocol's implied value is built from. */
export interface Factors {
  category_multiple: number;
  scale: number;
  momentum: number;
  breadth: number;
  maturity: number;
  structure: number;
}

/** One row of board.json. Extra fields beyond the gate's five are the model's working. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token' | 'live';
  value_source: 'model' | 'market';
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  signal: number | null;
  factors: Factors | null;
  farm_steps: string[];
}

/** The dashboard's compact view of one candidate row. */
export interface RadarRow {
  rank: number;
  candidate_rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  signal: number;
  factors: Factors;
}

/** A token-bearing protocol for the dashboard's live view: the market's figures, not the model's. */
export interface LiveRow {
  slug: string;
  name: string;
  symbol: string | null;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** The calibration report as the dashboard publishes it: the table, the totals, the fitted slope. */
export interface CalibrationReport {
  traded_count: number;
  realized_mcap_total: number;
  realized_tvl_total: number;
  candidate_tvl_total: number;
  candidate_implied_total: number;
  overall_q1: number;
  overall_median: number;
  overall_q3: number;
  universe_anchor: number;
  scale_slope: number;
  categories: CategoryCalibration[];
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  category_multiples: Record<string, number>;
  model_version: string;
  universe_size: number;
  board_size: number;
  candidate_size: number;
  watchlist_size: number;
  live_size: number;
  calibration: CalibrationReport;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** DefiLlama's version-marker rule: a name ending in a release is one deployment of a line. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A whole day count from listed_at to as_of, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether the snapshot records no token for a protocol: no CoinGecko id, no symbol, no market cap. */
export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null && p.mcap_usd === null;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The six factors and the implied value one protocol gets under the model. */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  calib: Calibration,
  model: ModelConstants = MODEL,
): { implied: number; factors: Factors; age: number | null } {
  const age = ageDays(asOf, p.listed_at);
  const cat = categoryMultiple(p.category, calib);
  const scale = scaleFactor(p, calib);
  const g = typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : 0;
  const momentum = 1 + model.momentum_weight * (g / (model.momentum_scale + Math.abs(g)));
  const chainCount = Math.max(1, p.chains.length);
  const breadth = isCustodial(p) ? 1 : Math.min(model.breadth_cap, 1 + model.breadth_weight * Math.log2(chainCount));
  const ageForModel = age ?? model.unknown_age_days;
  const maturity = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const structure = VERSIONED.test(p.name) ? model.versioned_discount : 1;
  const implied = Math.max(1, Math.round(p.tvl_usd * cat * scale * momentum * breadth * maturity * structure));
  return {
    implied,
    age,
    factors: {
      category_multiple: round4(cat),
      scale: round4(scale),
      momentum: round4(momentum),
      breadth: round4(breadth),
      maturity: round4(maturity),
      structure,
    },
  };
}

/** A dollar figure the way a reader scans it: $1.24B, $45.6M, $789K, $950. */
export function fmtUsd(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(0)}K`;
  return `$${Math.round(n)}`;
}

/** A step as one board string: the action, then its cost and time, inside the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep the position open and re-check it weekly.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL: deeper pools absorb more. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 200;
  if (p.tvl_usd >= 250_000_000) return 150;
  if (p.tvl_usd >= 50_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  if (age < 730) return 35;
  return 30;
}

/** The category group a farm plan is written for: the plan's verbs follow the protocol's business. */
function groupOf(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'lending';
  if (c.includes('dex')) return 'dex';
  if (c.includes('staking') || c.includes('stak') || c.includes('restak') || c.includes('anchor') || c.includes('decentralized btc')) return 'staking';
  if (c.includes('bridge')) return 'bridge';
  if (c.includes('deriv') || c.includes('option') || c.includes('synthetic')) return 'derivatives';
  if (c.includes('rwa')) return 'rwa';
  if (c.includes('stable') || c.includes('reserve currency')) return 'stable';
  if (c.includes('curator') || c.includes('allocator') || c.includes('index') || c.includes('manager')) return 'vault';
  if (c.includes('yield') || c.includes('farm') || c.includes('basis')) return 'yield';
  if (c.includes('chain')) return 'chain';
  if (c.includes('prediction')) return 'prediction';
  if (c.includes('insurance')) return 'insurance';
  if (c.includes('cex') || c.includes('cedefi') || c.includes('exchange')) return 'exchange';
  return 'general';
}

/** The group's opening position: the one action that makes a wallet a real user of this protocol. */
function primaryAction(group: string, p: SnapshotProtocol, capital: number, chain: string): string {
  const n = p.name;
  switch (group) {
    case 'lending': return `Supply $${capital} of USDC to ${n} on ${chain} so the wallet is a live lender in its biggest market.`;
    case 'dex': return `Swap $${capital} of USDC through ${n} on ${chain}, then add the proceeds to its main liquidity pool.`;
    case 'staking': return `Stake $${capital} of the chain's native asset through ${n} and keep the staking receipt in the wallet.`;
    case 'bridge': return `Bridge $${capital} of USDC from Ethereum to ${chain} through ${n}, and use the bridged funds in one app on arrival.`;
    case 'derivatives': return `Deposit $${capital} of USDC as margin on ${n} and open one small position you are willing to hold for a week.`;
    case 'rwa': return `Mint $${capital} of ${n}'s yield-bearing asset on ${chain} and hold it in the wallet.`;
    case 'stable': return `Mint or deposit $${capital} of the stable asset through ${n} on ${chain} and keep it for the full hold.`;
    case 'vault': return `Deposit $${capital} into a ${n} vault on ${chain} and keep the vault shares untouched.`;
    case 'yield': return `Deposit $${capital} into ${n}'s main strategy on ${chain} and leave the position to compound.`;
    case 'chain': return `Bridge $${capital} of USDC onto the network through its canonical route and make one native swap, so the wallet has real activity on ${n}.`;
    case 'prediction': return `Fund the wallet with $${capital} and take one position in ${n}'s most liquid market.`;
    case 'insurance': return `Buy $${capital} of cover from ${n} on ${chain} for a position you actually hold, and keep the policy active.`;
    case 'exchange': return `Create an account, complete its verification, deposit $${capital} and make one spot trade on ${n}.`;
    default: return `Deposit $${capital} of USDC into ${n} on ${chain} and keep the position open.`;
  }
}

/** The group's second leg: the follow-up action that separates a user from a one-click sybil. */
function secondAction(group: string, p: SnapshotProtocol): string {
  const n = p.name;
  switch (group) {
    case 'lending': return `Borrow a small amount against the supply for one week, then repay it: lenders who also borrow are the users ${n} counts twice.`;
    case 'dex': return `Make one swap a week in the same pool instead of a single large trade; steady volume reads as a real trader to ${n}.`;
    case 'staking': return `Claim and re-stake the rewards once, so the wallet shows a full staking cycle with ${n} rather than a single deposit.`;
    case 'bridge': return `Bridge a smaller amount back a week later; a round trip is the usage pattern ${n} cannot get from a one-way transfer.`;
    case 'derivatives': return `Place one limit order and let it rest for a day before cancelling or filling, so the wallet shows maker behaviour on ${n}.`;
    case 'rwa': return `Hold through one full yield distribution from ${n} before moving anything; distributions are where holder snapshots are taken.`;
    case 'stable': return `Use the stable asset in one payment or swap, then return to the position: circulation is what ${n} measures.`;
    case 'vault': return `Leave the shares through one full rebalancing cycle of the vault, and vote in any ${n} governance poll that opens meanwhile.`;
    case 'yield': return `Harvest the strategy's rewards once and re-deposit them, so the wallet's history with ${n} shows compounding, not parking.`;
    case 'chain': return `Use one native application on the network each week (a swap, a mint, a name registration) so the wallet ages as a resident of ${n}.`;
    case 'prediction': return `Settle the first position and take a second one in a different market, so the record on ${n} is a trader's, not a single bet.`;
    case 'insurance': return `Renew or extend the cover once before it lapses; a continuous cover history is the record ${n} rewards.`;
    case 'exchange': return `Make one withdrawal back to your own wallet, so the account shows a full deposit-trade-withdraw cycle on ${n}.`;
    default: return `Repeat the core action once a week in a small amount, so the wallet's history with ${n} is a pattern, not an event.`;
  }
}

/** A protocol's standing inside its own category's candidate set: rank by TVL, the set's size, its total TVL. */
export interface CategoryContext {
  rank: number;
  count: number;
  tvl_total: number;
}

/** Category contexts for every candidate, computed once from the snapshot: TVL order, slug tie-break. */
export function categoryContexts(snapshot: Snapshot): Map<string, CategoryContext> {
  const byCategory = new Map<string, SnapshotProtocol[]>();
  for (const p of snapshot.protocols) {
    if (!recordsNoToken(p)) continue;
    const c = p.category ?? 'Uncategorised';
    const list = byCategory.get(c);
    if (list === undefined) byCategory.set(c, [p]);
    else list.push(p);
  }
  const out = new Map<string, CategoryContext>();
  for (const list of byCategory.values()) {
    const sorted = [...list].sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    const total = list.reduce((a, p) => a + p.tvl_usd, 0);
    sorted.forEach((p, i) => out.set(p.slug, { rank: i + 1, count: list.length, tvl_total: total }));
  }
  return out;
}

/** The chain list as a reader wants it: up to three names, then the count of the rest. */
function chainList(p: SnapshotProtocol): string {
  if (p.chains.length === 0) return 'no chains recorded';
  const head = p.chains.slice(0, 3).join(', ');
  return p.chains.length > 3 ? `${head} and ${p.chains.length - 3} more` : head;
}

/** The snapshot's own 7-day weather for this protocol, as a sizing instruction. */
function momentumNote(p: SnapshotProtocol): string {
  if (p.change_7d === null) return `The snapshot records no 7-day TVL change for ${p.name}, so enter in one tranche and let the weekly checks do the watching.`;
  const pct = `${p.change_7d > 0 ? '+' : ''}${p.change_7d.toFixed(1)}%`;
  if (p.change_7d <= -20) return `Its TVL fell ${pct} in the snapshot's last seven days, so stage the entry in two tranches a week apart instead of one.`;
  if (p.change_7d >= 20) return `Its TVL grew ${pct} in the snapshot's last seven days, so expect competition for any points program and start in week one.`;
  return `Its TVL moved ${pct} in the snapshot's last seven days, inside its normal range, so a single entry is fine.`;
}

/**
 * A candidate's farm plan: six steps from its own record — category verbs, its
 * first chain, capital scaled to its TVL, a hold window scaled to its age, its
 * standing inside its category, its chain list by name, the weekly cadence,
 * and claim hygiene. No step names a date the snapshot cannot support:
 * durations run from the day the farmer starts.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null, ctx: CategoryContext): FarmStep[] {
  const group = groupOf(p);
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = capital >= 200 ? 8 : capital >= 100 ? 5 : 3;
  const category = p.category ?? 'Uncategorised';
  const chainNote = group !== 'exchange' && p.chains.length > 1 ? ` It is live on ${p.chains.length} chains (${chainList(p)}); start on ${chain} and add a second chain only in week three.` : '';
  const tracked = p.listed_at !== null && age !== null ? ` ${p.name} has been tracked since ${p.listed_at} (${age} days at the snapshot), so there is a public record to check before trusting it with more.` : '';
  return [
    {
      text: `Set up a fresh wallet for ${p.name} alone, fund it with the position money plus gas, and keep its seed phrase offline on paper.`,
      cost: 'under $3 for the first funding transaction',
      time: '10 minutes',
    },
    {
      text: `${primaryAction(group, p, capital, chain)} ${p.name} holds ${fmtUsd(p.tvl_usd)} of TVL in the snapshot — the #${ctx.rank} largest of ${ctx.count} pre-token ${category} protocols, out of ${fmtUsd(ctx.tvl_total)} of pre-token TVL in its category — so a $${capital} position is a user, not a whale.${chainNote}`,
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: secondAction(group, p),
      cost: 'about $2 of gas',
      time: '10 minutes, in the first week',
    },
    {
      text: `Hold the position for at least ${hold} days and repeat one qualifying action each week, so the activity spans more than one weekly snapshot of ${p.name}. ${momentumNote(p)}`,
      cost: `about $2 of gas a week, with the $${capital} staying in the position`,
      time: `${hold} days, 10 minutes a week`,
    },
    {
      text: `Once a week, check ${p.name}'s own app and official announcements for a points program, a testnet or a launch post, and save the position's balance as a screenshot for your log.${tracked}`,
      cost: 'nothing to check',
      time: '5 minutes a week',
    },
    {
      text: `Keep a farm log with the wallet address, every date and every transaction hash. When a launch comes, claim only from a link inside ${p.name}'s own app, and never pay a fee to claim.`,
      cost: 'nothing but the log',
      time: '5 minutes to keep, 15 minutes at the claim',
    },
  ];
}

/**
 * A token-bearing protocol's steps: there is no launch to farm, so the plan says so
 * and tracks what is still worth doing — using the product, watching for the new
 * deployments that do sometimes carry their own distribution, and staying safe.
 */
export function liveSteps(p: SnapshotProtocol): FarmStep[] {
  const token = p.symbol !== null ? ` (its token trades as ${p.symbol})` : '';
  const cap = p.mcap_usd !== null ? ` The snapshot records a market cap of ${fmtUsd(p.mcap_usd)}.` : ' The snapshot records a token but no market cap for it.';
  return [
    {
      text: `${p.name} already records a token${token}, so there is no token launch to farm here.${cap}`,
      cost: 'nothing',
      time: '1 minute to note',
    },
    {
      text: `Use ${p.name} normally on ${chainOf(p)} when you need what it does; genuine usage is the only history that counts if it ever runs a loyalty or retroactive program.`,
      cost: 'the normal fees of the action itself',
      time: 'as long as the action takes',
    },
    {
      text: `Watch ${p.name}'s announcements for new chain deployments or a new version: those launches sometimes carry their own points or distribution even when the main token already trades.`,
      cost: 'nothing to watch',
      time: '5 minutes a week',
    },
    {
      text: `Log the wallet, dates and transaction hashes for your activity with ${p.name}, and claim anything only from links inside its own app, never from a message or a search ad.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** Percentile of each item in an ascending sort, 0..1, ties broken by slug so runs agree. */
function percentiles<T>(items: T[], key: (item: T) => number, slug: (item: T) => string): Map<T, number> {
  const sorted = [...items].sort((a, b) => key(a) - key(b) || (slug(a) < slug(b) ? -1 : slug(a) > slug(b) ? 1 : 0));
  const out = new Map<T, number>();
  sorted.forEach((item, i) => out.set(item, sorted.length <= 1 ? 1 : i / (sorted.length - 1)));
  return out;
}

interface Scored {
  p: SnapshotProtocol;
  implied: number;
  factors: Factors | null;
  age: number | null;
  status: 'pre-token' | 'live';
  source: 'model' | 'market';
  signal: number | null;
}

/**
 * The board: every protocol in the snapshot, ranked by implied value. Candidates
 * (no token recorded) are scored by the model; token-bearing protocols sit at
 * their recorded market cap where the snapshot has one, else at the model's
 * value, and say so in value_source. Signal is a candidate-only percentile
 * blend (size 45%, momentum 30%, breadth 15%, maturity 10%) the dashboard
 * shows as a 0..100 launch-signal score; it never affects rank.
 */
export function buildBoard(snapshot: Snapshot, calib: Calibration): BoardRow[] {
  const watch = new Set(snapshot.watchlist);
  const contexts = categoryContexts(snapshot);
  const scored: Scored[] = snapshot.protocols.map((p) => {
    const { implied, factors, age } = impliedValue(p, snapshot.as_of, calib);
    if (recordsNoToken(p)) return { p, implied, factors, age, status: 'pre-token', source: 'model', signal: null };
    // A recorded market cap of exactly 0 is a placeholder, not a valuation: the model prices those too.
    if (p.mcap_usd !== null && p.mcap_usd > 0) return { p, implied: p.mcap_usd, factors: null, age, status: 'live', source: 'market', signal: null };
    return { p, implied, factors, age, status: 'live', source: 'model', signal: null };
  });
  const candidates = scored.filter((s) => s.status === 'pre-token');
  const tvlPct = percentiles(candidates, (s) => Math.log10(Math.max(1, s.p.tvl_usd)), (s) => s.p.slug);
  const momPct = percentiles(candidates, (s) => s.factors!.momentum, (s) => s.p.slug);
  const brPct = percentiles(candidates, (s) => s.factors!.breadth, (s) => s.p.slug);
  const agePct = percentiles(candidates, (s) => s.age ?? MODEL.unknown_age_days, (s) => s.p.slug);
  for (const s of candidates) {
    s.signal = Math.round(100 * (0.45 * tvlPct.get(s)! + 0.3 * momPct.get(s)! + 0.15 * brPct.get(s)! + 0.1 * agePct.get(s)!));
  }
  scored.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: s.status,
    value_source: s.source,
    watchlist: watch.has(s.p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    signal: s.signal,
    factors: s.factors,
    farm_steps: (s.status === 'pre-token' ? farmSteps(s.p, s.age, contexts.get(s.p.slug)!) : liveSteps(s.p)).map(stepText),
  }));
}

/** The token-bearing protocols, by TVL, for the dashboard's live view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !recordsNoToken(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      symbol: p.symbol,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** Everything the dashboard renders, from the snapshot and the board. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const calib = buildCalibration(snapshot);
  const board = buildBoard(snapshot, calib);
  const live = liveRows(snapshot);
  const candidateRows = board.filter((r) => r.token_status === 'pre-token');
  const rows: RadarRow[] = candidateRows.map((r, i) => ({
    rank: r.rank,
    candidate_rank: i + 1,
    slug: r.slug,
    name: r.name,
    category: r.category,
    chains: r.chains,
    tvl_usd: r.tvl_usd,
    change_7d: r.change_7d,
    listed_at: r.listed_at,
    age_days: r.age_days,
    watchlist: r.watchlist,
    implied_value_usd: r.implied_value_usd,
    signal: r.signal ?? 0,
    factors: r.factors!,
  }));
  const multiples: Record<string, number> = {};
  for (const c of calib.categories) multiples[c.category] = round6(c.multiple);
  const report: CalibrationReport = {
    traded_count: calib.traded_count,
    realized_mcap_total: calib.realized_mcap_total,
    realized_tvl_total: calib.realized_tvl_total,
    candidate_tvl_total: calib.candidate_tvl_total,
    candidate_implied_total: candidateRows.reduce((a, r) => a + r.implied_value_usd, 0),
    overall_q1: round6(calib.overall_q1),
    overall_median: round6(calib.overall_median),
    overall_q3: round6(calib.overall_q3),
    universe_anchor: round6(calib.universe_anchor),
    scale_slope: round6(calib.scale_slope),
    categories: calib.categories.map((c) => ({
      category: c.category,
      traded_count: c.traded_count,
      q1: c.q1 === null ? null : round6(c.q1),
      median: c.median === null ? null : round6(c.median),
      q3: c.q3 === null ? null : round6(c.q3),
      ref_tvl_median: c.ref_tvl_median,
      multiple: round6(c.multiple),
      basis: c.basis,
    })),
  };
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: MODEL,
    category_multiples: multiples,
    model_version: MODEL_VERSION,
    universe_size: snapshot.protocols.length,
    board_size: board.length,
    candidate_size: rows.length,
    watchlist_size: snapshot.watchlist.length,
    live_size: live.length,
    calibration: report,
    rows,
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null: size, coverage, ranks, order, values, farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board has ${board.length} rows, outside 100..4000`;
  const inSnapshot = new Set(snapshot.protocols.map((p) => p.slug));
  const slugs = new Set<string>();
  for (const r of board) {
    if (!inSnapshot.has(r.slug)) return `${r.slug} is not a slug in the snapshot`;
    if (slugs.has(r.slug)) return `${r.slug} appears twice`;
    slugs.add(r.slug);
  }
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i++) {
    if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `rank ${byRank[i]!.rank} outranks rank ${byRank[i - 1]!.rank} on implied value`;
  }
  if (board.length >= 2 && byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd) return 'every row shares one implied value: not a ranking';
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
