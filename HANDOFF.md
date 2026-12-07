# Swing Desk readiness handoff

Branch: feature/desk-readiness, based on d25b8a1 (PR #2 on main).
Work only in the Desktop SwingTrading checkout. Preview: http://127.0.0.1:8904/.
The feature branch contains the refreshed Vercel snapshot. It has not been pushed or deployed.

## Implemented

- Swing scan: wrapping navigation, card view through 1150 px, sortable Close and T1 R:R headers, industry relative strength sort and filter, visible industry names and relative performance.
- Trade plan: 60 completed NSE session candles, volume, EMA20/50, trigger, chase, stop, T1 and T2.
- Focus watchlist: collapsible five-minute candles, volume, VWAP, same-time relative volume and levels from completed bars. Earlier single-stock ORB is labeled a legacy sandbox.
- Paper book: Trade plan lists saved paper positions, original planned levels, and aggregate open stop risk. Existing sizing-only records survive. Positions can be removed even after the ticker falls out of the scan. Browser verified add, reload, and remove.
- Journal: compatible with existing browser fills. JSON backup/restore and CSV export, date, modeled/actual prices and net results, setup, regime, adherence and aggregate execution drag. Still browser-local. Browser verified modeled vs actual calculations and persistence after reload.
- Replay: matched-date Nifty 50 price benchmark, realized P&L including partial sales, open mark-to-market, exact window and roster caveat. JSON-only research avoids overwriting the desk preview. Stage-2 requires Close > EMA20 > EMA50 > rising SMA200, 52-week proximity and positive 20/60-day relative performance in the leadership variant.
- Event blackout CSVs now honor known_on. Event-blocked historical runs require that field on every row. This avoids using events announced after the historical scan.
- NSE loader: legacy CSV-in-ZIP before July 8, 2024, UDiFF afterward. Resumable explicit date-range archive command. Real reports validated on Jan 3, 2023 and both sides of July 2024 transition.

## December 6 development checkpoint

The Trade plan paper book now confirms a proposed entry, saves a manual price mark, shows unrealized net P&L for the marked positions, and records partial and final exit fills in the journal. Open quantity and stop risk shrink after a partial exit. Exit estimates use the position's saved round-trip cost rate and flat sell charge. Positions and journal changes persist together under a single browser storage key with fallback to both older keys. Existing sizing-only records can be refreshed from a current plan before confirming an entry. Broker integration, settlement accounting, full cross-device backup and live marks remain open.

Browser verified confirm, mark, partial exit, final exit, and journal persistence after reload. All 7 Python and 16 Node tests passed. Replay evidence below was carried forward as delivered; the market snapshot remains December 4.

## Handoff follow-through

- Paper account JSON transfers positions plus journal and settlement state. Legacy journal backups remain supported when they cannot overwrite an active settlement ledger. This is manual transfer.
- Paper sizing uses remaining cash after confirmed entries and unsettled exits. Sale proceeds are released by a manual settlement confirmation. Drawdown against the realized equity peak halves new paper risk at 4% and pauses it at 8%. It uses realized P&L alone while any open mark is missing. The paper ticket exposes quantity, entry and chase levels, stop and targets.
- Scan and research can validate every offline session against a supplied sorted exchange calendar that covers the requested cutoff and warm-up. Added tests for a missing session inside a trading week.
- The manual Vercel launcher stages its API and config with the snapshot. The GitHub workflow calls its optional deploy hook only after a snapshot change is pushed. Both remote paths still require the authorized Vercel project and deployment access for external verification.
- Broker live quotes, automatic exchange settlement, live event refresh, and authenticated syncing remain unconfigured. A verified complete archive, dated rosters and event feeds, a licensed five-minute dataset, and an authorized broker/account are required to verify those workflows. No additional performance evidence was generated.

## Evidence

Current-roster simulation, with survivorship bias. Starting capital Rs 100,000, modeled 0.35% round-trip costs and Rs 20 DP per sell. Nifty 50 return is price-only. The execution window is 2026-04-30 through 2026-12-04, with both curves normalized at the April 29 close.

| Variant | Exit | Closed | Return | Expectancy | PF | Max DD |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Baseline | Fixed | 103 | -1.45% | -0.024R | 0.94 | 7.65% |
| Baseline | Hybrid | 68 | -5.22% | -0.174R | 0.71 | 8.17% |
| Tight with nonnegative industry RS | Fixed | 73 | -0.90% | +0.012R | 0.96 | 3.48% |
| Tight with nonnegative industry RS | Hybrid | 61 | -2.87% | -0.059R | 0.85 | 7.32% |

Nifty 50 price return was +6.29%. The separate 20-session Stage-2 + industry run had zero closed trades. No change to the active model was justified. Local ignored data: dev-preview/baseline-150.json, tight-sector-150.json, stage2-sector-20.json, and baseline-sector-20.json (baseline without sector floor). Dashboard preview is generated from baseline-150.json.

The attempted 2021-01-01 through 2026-12-04 archive populated 551 local cash/index sessions, but had 1,403 HTTP failures, mostly 403. Some older segments are populated. Large gaps must be resolved before using this archive for a multi-year replay. Existing verified 150-session replay predates that download. Do not silently interpret 403 as an exchange holiday or stitch disconnected windows.

Browser verified header sorting, Plan ready navigation, a 60-candle daily chart with all five levels, the replay date/benchmark and zero horizontal overflow at requested 1440, 1024, 847 and 375 px widths in the local app. Five-minute chart needs a focus session after Dec 4 for real market verification.

An older survivorship-biased window (2021-11-11 to 2022-06-17) screened 371 of the current 500 members at the end. Nifty 50 returned -15.12%. Baseline fixed lost 13.84% (79 trades, -0.406R, 0.31 PF). Tight plus industry fixed lost 11.40% (48 trades, -0.523R, 0.32 PF). Hybrid lost 14.50% and 12.29%, respectively. The 18-session Stage-2 trial in 2022 closed one stopped trade. Older outputs are in dev-preview as baseline-2022-150.json, tight-2022-150.json, and stage2-2022-18.json.

Checks: 7 Python tests and 15 Node tests passed. Generated script syntax and git diff whitespace checks passed.

## Final local verification

- The preview now includes 495 Dec 4 NSE closing marks. The paper book accepts a newer mark only across a continuous compatible price basis. It keeps manual marks otherwise. No change was made to strategy thresholds or historical returns.
- Scheduled publishing accepts optional verified HTTPS event and corporate-action feeds. Downloads and schema validation fail the scheduled build before it publishes. No event or corporate-action source has been configured in this environment.
- 9 Python tests and 19 Node tests passed. Generated dashboard JavaScript parsed and the local preview returned HTTP 200. The network-dependent scan could not resolve the roster host, so the preview uses the existing Dec 4 scan payload plus verified marks from the local cash archive. The hosted workflow still needs a real GitHub run.

## External dependencies

1. Confirm contiguous NSE sessions against an exchange calendar or use a supplied complete EOD archive, dated Nifty 500 rosters, and verified point-in-time corporate actions and surveillance/events. Run baseline and Stage-2 with frozen parameters over separate windows, account for realistic fees, avoid survivorship and look-ahead bias.
2. Connect an explicitly chosen and authorized read-only Indian broker feed. Import licensed multi-year five-minute history so Focus and carry can be validated before alerts or live use. Confirm delayed-vs-live status and deduplication. No broker selection or credentials were supplied for this iteration. Existing Yahoo data and the NSE EOD scheduler remain separate from a live broker service.
3. Verify remote EOD publication with deployment access. Configure verified NSE feeds. Authenticated cross-device sync, live quotes, and broker-reconciled settlement need their respective authorized services. Leave real order submission under the account holder's control.
4. Keep generated snapshots and extracted data out of Git except deliberately refreshed public/snapshot.json. Update this file with checks and results before a context or usage boundary.

## Replay v2 review

The April 30 to December 4, 2026 fixed-exit replay returned -1.45% on
103 baseline trades, +2.72% on 83 Risk-off-blocked trades, and -3.56% on 90
industry-filtered trades. Nifty 50 returned +6.29%. The Risk-off gate kept full
Choppy sizing and took zero Risk-off or unknown entries. Its fixed-exit expectancy
was +0.076R and drawdown was 2.38%. In the older November 2021 to June 2022
window the same gate returned -14.30% on 54 trades, versus -13.84% ungated and
-15.12% for Nifty 50. All of these use the current roster and remain subject to
survivorship bias. Research v2 produced zero closed trades over the matched
20-session December sample. The requested longer continuous run failed on a
cache gap between July 8, 2024 and October 23, 2025.

Corrected hybrid breakeven to account for the remaining sell fee. Over the
150-session baseline the revised hybrid returned -5.15% and the new single-exit
trail returned -2.19%. The latter models one sell, arms at +1.25R, times out
after 10 sessions unarmed, and uses the EMA trail and 20-session cap when armed.
Baseline remains the published ruleset. No broker or verified event feed was
configured. The local and feature-branch snapshot now show three exit modes.
Verified ascending/descending header sorting and 12 replay metrics, with zero
horizontal overflow at 375 px for expanded import and 850 px for Screen rules.


## React migration

All five dashboard views and the dynamic scan, replay, intraday, chart, paper
book, and journal results render within the React application. The existing
calculation modules are native ES modules shared by the client and tests. The
controller retains input wiring, hash navigation, storage and asynchronous
market-data orchestration. Vercel builds the UI with Vite, while the scheduled
Python scan updates public/snapshot.json. An inlined React build supports
standalone Python HTML exports. The browser storage keys are unchanged.

## December 7 data and replay audit

The local NSE cache contains 1,469 reports from 2021-01-01 to 2026-12-04.
The archive accepts both published index date formats. An exact audit
against an independent exchange calendar is still pending. The ignored
`dev-preview/actions-full.local.csv` contains 476 exchange-verified
split and bonus factors. The action report left 61 rows for manual review.

Current NSE earnings, ASM and GSM sources report independent coverage.
The current cash bhavcopy supplies BE/BZ surveillance. These sources are
excluded from historical signals. The scheduled earnings failure path was
checked with a simulated HTTP 403. Hosted feature verification depends on
pushing the branch and running the updated workflow on GitHub.

Fixed-exit replay results with fees and slippage:

- 1000 sessions, 2022-11-24 to 2026-12-04: baseline -10.67%, v2 -10.51%, Nifty 50 +40.68%.
- 600 sessions, 2024-07-05 to 2026-12-04: baseline -19.88%, v2 -13.30%, v2-soft -17.63%, Nifty 50 +5.75%.
- 250 sessions, 2025-12-02 to 2026-12-04: baseline -3.49%, v2 +0.29%, v2-soft -3.28%, Nifty 50 -1.82%.
- 250 sessions, 2023-07-04 to 2024-07-04: baseline +9.80%, v2 +4.49%, Nifty 50 +25.77%.

The research uses a current roster and has survivorship bias. Historical
rosters and events require verified dated inputs. Keep baseline active.
Live ICICI Direct Breeze candles still need a private authorized session
and verified stock codes. Cross-device synchronization remains deferred.

## December 7 exit diagnostics

Matched 1,000-session runs use the same roster and corporate-action factors as
the preceding comparison. Uncapped EMA returned -8.56% for baseline and -10.60%
for strict Stage-2. Restricting Stage-2 to Risk-on pullbacks and tight
consolidations with uncapped EMA returned +0.51% on 206 trades (+0.003R).
Allowing half risk in Choppy returned -2.86%. These windows overlap and use a
current roster. The active daily scan rules are unchanged.

Current roster review found nine unresolved split or bonus rows among 60
remaining cases. The audit newly verified DEEPINDS on 2023-04-10 after the
April archive recovery. The matched replays keep the original factor file
for comparability. The ignored review file is
dev-preview/action-review.local.json.

December 7 NSE earnings, ASM and GSM endpoints responded locally before close.
The GitHub Actions post-close run still needs a coverage check. Both trade
plan disclosures already use native details and summary elements.

## December 7 swing and Focus validation

The 1,000-session Risk-on contraction EMA20 trial returned +15.64% with
existing stops (+0.178R, 18.33% drawdown) and +8.76% with wider stops
(+0.118R, 16.58% drawdown). With the same wide stops, 0.75% per-position
risk and 5% portfolio heat returned +17.78% (+0.141R, 24.11% drawdown).
The 250-session July 2023 to July 2024 wide-stop Risk-on run returned
+19.36%. The active daily rules retain baseline pending prospective evidence.

Focus now takes the intraday target, checks the extended opening range for
a VWAP pullback, blocks fee-heavy and flagged entries, and trails qualified
delivery carries using EMA20. A local JSON export contains 1,426 dated
research plans. The two-year broker replay still needs authorized five-minute
bars. No live pilot execution was performed.

## December 7 swing audit

The hosted manual refresh succeeded and the December 7 Vercel snapshot reports
verified adjustments loaded. The public scan still uses baseline. Swing v1 is
available in the feature branch for local research and is recorded in the
250-session comparison. Its fixed exit returned -4.30% over 72 trades with
-0.161R expectancy. On the matched 1,000-session run, fixed returned -13.67%
on 379 trades (-0.131R) and hybrid returned -7.37% on 292 trades (-0.115R).
The replay uses the current constituent roster and the
period has already been inspected. Use a future period and dated rosters for
prospective evaluation.

The optional NSE delivery file responded during validation and returned HTTP
403 on a later attempt. Missing delivery data does not block a snapshot.
The chart schema allows old array rows and new named rows. The private broker
replay still requires licensed five-minute data and dated plans. No trades
were executed.
