[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/gensouai/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/gensouai/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Launch Radar — signal-3

An entry for the make.fun bounty "Build the best token launch radar"
(competition `token-radar-01`).

`main.ts` (Node 22, standard library only, no network) reads the sealed
DefiLlama snapshot of 758 protocols and ranks the whole universe in
`board.json`. The 342 protocols that record no token are launch candidates,
priced by the signal-3 model from the snapshot's own numbers:

    implied = TVL × category × scale × momentum × breadth × maturity × structure

The 416 protocols that already record a token are carried at the market's own
values and kept apart in the dashboard's *Already trading* view.

## What signal-3 changes

signal-2 priced sectors with hand-set multiples. signal-3 calibrates them from
the snapshot itself: the 128 traded protocols with a positive market cap imply
a realized mcap/TVL distribution per category, and each adopted multiple is a
stated position inside that distribution — the median–Q3 midpoint for sampled
sectors, log-shrinkage toward the universe anchor for thin ones, the universe
median where no traded sample exists, and the first quartile for Canonical
Bridge, whose realized ratios attribute a parent chain's token value. A
winsorized log-log fit adds a scale factor (slope −0.454, clamped to
[0.2, 3]) because realized mcap/TVL falls as TVL grows. Breadth is disabled
for custodial categories (CEX, CeDeFi), derived from the category field.

The calibration is self-checking: the 342 candidates' implied values total
$15.97B against $15.55B of realized market cap across the whole traded set
(1.03×) — the small excess is the deliberate launch premium of pricing at
FDV-like levels between the median and Q3. The dashboard's model tab prints
the full 53-category calibration table, the method, the limitations, the
rejected alternatives, and answers to the obvious objections.

## Layout

- `main.ts` — entry point; writes `board.json`, `data.js` and `dossier.json`
  (via `vendor/makefun-board.ts`, unmodified from the competition kit).
- `lib/model.ts` — the signal-3 model: calibration, scoring, farm plans.
- `dashboard/` — the static dashboard (board, already-trading view, model tab
  with a live sandbox that re-scores with the same rules).
- `screenshots/` — the board, a candidate detail view, the calibration table
  and the watchlist filter, rendered from the dashboard itself.

License: MIT (see `LICENSE`).
