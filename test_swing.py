import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import backtest
import nse
import strategy


def bar(opening, high, low, close, prior=100, isin="TEST"):
    return [high, low, close, 1000, prior, isin, opening, 100000, "EQ"]


def session(day, price):
    return day, {"securities": {"TEST": price}}


class SwingDeskTests(unittest.TestCase):
    def test_new_factors_keep_history_and_conflicts_leave_file_intact(self):
        from nse_actions import merge_verified, write_factors
        from strategy import corporate_actions

        day = dt.date(2026, 12, 7)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "verified.csv"
            with path.open("w", encoding="utf-8", newline="") as stream:
                write_factors(stream, [("OLD", "2026-12-01", .5, "NSE")])
            merge_verified(path, [("NEW", day, .25, "NSE")])
            self.assertEqual(corporate_actions(path), {
                ("OLD", "2026-12-01"): .5, ("NEW", "2026-12-07"): .25,
            })
            verified = path.read_bytes()
            with self.assertRaisesRegex(ValueError, "Conflicting verified factors"):
                merge_verified(path, [("NEW", day, .5, "NSE")])
            self.assertEqual(path.read_bytes(), verified)

    def test_delivery_report_rejects_stale_data(self):
        payload = b"SYMBOL, SERIES, DATE1, DELIV_PER\nTEST, EQ, 07-Dec-2026, 61.25\n"
        self.assertEqual(nse.delivery_percentages("2026-12-07", payload), {"TEST":61.25})
        with self.assertRaisesRegex(ValueError, "different session"):
            nse.delivery_percentages("2026-12-08", payload)

    def test_plan_review_widens_stop_and_blocks_failed_retest(self):
        rows = [[f"2026-11-{day:02}", 104, 97, 101, 100, 99, 1e9] for day in range(1, 30)]
        rows.append(["2026-11-30", 105, 98, 99, 200, 103, 1e9])
        candidate = {"trigger":105, "atr":8, "volume":2, "rs":3, "sector_rs":.01,
                     "status":"Watch","setup":"Pullback","turnover_floor":1e8}
        result = strategy.review_plan(candidate, rows)
        self.assertEqual(result["quality"], "Review")
        self.assertIn("Failed pivot test", result["warnings"])
        self.assertIn("Heavy-volume pullback selling", result["warnings"])
        self.assertGreaterEqual(result["risk"], 10)
        self.assertEqual(result["max_position_value"], 1e7)

    def test_stage2_review_rewards_clear_sky_and_blocks_tight_net_room(self):
        rows = [[f"2026-11-{day:02}", 104, 97, 101, 100, 99, 1e9] for day in range(1, 30)]
        candidate = {"trigger":105, "entry":105, "stop":100, "atr":5, "volume":.7,
                     "rs":8, "sector_rs":.01, "status":"Watch",
                     "setup":"Tight consolidation", "turnover_floor":1e8}
        clear = strategy.review_plan(dict(candidate, resistance=None), rows, preserve_stop=True)
        capped = strategy.review_plan(dict(candidate, resistance=112.5), rows, preserve_stop=True)
        self.assertEqual(clear["points"]["resistance_room"], 15)
        self.assertEqual(clear["quality"], "Plan ready")
        self.assertEqual(clear["stop"], 100)
        self.assertEqual(capped["quality"], "Wait for room")
        self.assertEqual(capped["grade"], "C")
        self.assertGreater(clear["score"], capped["score"])

    def test_constituent_fallback_validates_official_archive(self):
        from scan import CONSTITUENTS, CONSTITUENTS_ARCHIVE, constituent_catalog
        rows = ["Company Name,Industry,Symbol"] + [f"Company {i},Sector,S{i}" for i in range(500)]
        archive = "\n".join(rows).encode()
        with patch("scan.fetch", side_effect=[b"<html>Unavailable</html>", archive]) as fetch:
            catalog = constituent_catalog(None)
        self.assertEqual(len(catalog), 500)
        self.assertEqual([call.args[0] for call in fetch.call_args_list], [CONSTITUENTS, CONSTITUENTS_ARCHIVE])

    def test_breakout_fill_respects_next_open_and_max_chase(self):
        self.assertEqual(backtest.fill_price(bar(102, 105, 100, 103), 101, 103), 102)
        self.assertIsNone(backtest.fill_price(bar(104, 106, 100, 105), 101, 103))
        self.assertIsNone(backtest.fill_price(bar(99, 100, 98, 99), 101, 103))

    def test_stop_wins_when_daily_bar_crosses_both_levels(self):
        signal = {"ticker":"TEST","industry":"Example","trigger":100,
                  "atr":5,"stop":95,"resistance":None}
        days = [session("2026-12-01",bar(100,101,99,100)),
                session("2026-12-02",bar(100,115,94,110))]
        result = backtest.simulate(days, {"2026-12-01":[signal]}, rate=0, dp=0)
        self.assertEqual(result["trades"][0]["reason"], "stop")
        self.assertAlmostEqual(result["trades"][0]["r"], -1)

    def test_gap_through_stop_uses_actual_open(self):
        signal = {"ticker":"TEST","industry":"Example","trigger":100,
                  "atr":5,"stop":95,"resistance":None}
        days = [session("2026-12-01",bar(100,101,99,100)),
                session("2026-12-02",bar(100,103,99,100)),
                session("2026-12-03",bar(91,96,90,93))]
        result = backtest.simulate(days, {"2026-12-01":[signal]}, rate=0, dp=0)
        self.assertEqual(result["trades"][0]["reason"], "gap stop")
        self.assertAlmostEqual(result["trades"][0]["r"], -1.8)

    def test_partial_sale_is_realized_and_residual_position_marked(self):
        signal = {"ticker":"TEST","industry":"Example","trigger":100,
                  "atr":5,"stop":95,"resistance":None}
        days = [session("2026-12-01",bar(100,101,99,100)),
                session("2026-12-02",bar(100,109,98,108))]
        days[0][1]["index"] = [105, 95, 100]
        days[1][1]["index"] = [107, 96, 105]
        result = backtest.simulate(days, {"2026-12-01":[signal]}, mode="hybrid", rate=0, dp=0)
        self.assertEqual(result["closed_trades"], 0)
        self.assertEqual(result["realized_pnl"], 375)
        self.assertEqual(result["open_mtm"], 400)
        self.assertAlmostEqual(result["benchmark_return"], .05)

    def test_event_blackout_only_uses_information_available_on_the_session(self):
        future = {"type":"earnings","date":"2026-12-09","known_on":"2026-12-04"}
        undated = {"type":"earnings","date":"2026-12-09"}
        self.assertEqual(strategy.applicable_flags([future,undated],"2026-12-01",historical=True), [])
        self.assertEqual(strategy.applicable_flags([future,undated],"2026-12-04",historical=True), [future])
        self.assertEqual(strategy.applicable_flags([future,undated],"2026-12-04"), [future,undated])

    def test_index_report_accepts_month_first_archive_dates(self):
        fields = "Index Name,Index Date,High Index Value,Low Index Value,Closing Index Value"
        index = f"{fields}\nNifty 50,04-06-2023,17638.7,17502.85,17599.15\n"
        with tempfile.TemporaryDirectory() as directory, patch(
            "nse.parse_cash_report", return_value={"TEST": bar(100, 101, 99, 100)}
        ):
            day, report = nse.session_files(dt.date(2023, 4, 6), Path(directory),
                                            fetch=lambda _: index.encode())
        self.assertEqual(day, "2023-04-06")
        self.assertEqual(report["index"], [17638.7, 17502.85, 17599.15])
        self.assertEqual(report["indices"]["nifty 50"], 17599.15)

    def test_retry_after_honors_server_delay(self):
        from archive_nse import retry_delay
        now = dt.datetime(2026,12,4,9,0,tzinfo=dt.timezone.utc)
        self.assertEqual(retry_delay("Fri, 04 Dec 2026 09:00:15 GMT", 0, now), 15)
        self.assertEqual(retry_delay("0", 1, now), 4)

    def test_hybrid_takes_t2_for_one_share_and_after_same_day_partial(self):
        signal = {"ticker":"TEST","industry":"Example","trigger":100,
                  "atr":5,"stop":95,"resistance":None}
        days = [session("2026-12-01",bar(100,101,99,100)),
                session("2026-12-02",bar(100,113,99,112))]
        one = backtest.simulate(days, {"2026-12-01":[signal]}, mode="hybrid", starting_cash=1200, rate=0, dp=0)
        two = backtest.simulate(days, {"2026-12-01":[signal]}, mode="hybrid", starting_cash=2000, rate=0, dp=0)
        self.assertEqual(one["trades"][0]["reason"], "T2")
        self.assertAlmostEqual(one["realized_pnl"], 12.5)
        self.assertAlmostEqual(two["realized_pnl"], 20)
        charged = backtest.simulate(days, {"2026-12-01":[signal]}, mode="hybrid",
                                    starting_cash=6000, rate=0, dp=20)
        self.assertEqual(charged["trades"][0]["reason"], "T2")
        self.assertAlmostEqual(charged["realized_pnl"], 0)

    def test_action_may_keep_cum_date_reference_in_ex_date_report(self):
        self.assertTrue(nse.compatible_action_basis(100,100,51,.5))
        self.assertFalse(nse.compatible_action_basis(100,100,100,.5))

    def test_uncapped_trail_runs_past_t2_and_keeps_attribution(self):
        signal = {"ticker":"TEST","industry":"Example","trigger":100,"atr":5,
                  "stop":95,"resistance":None,"setup":"Pullback","regime":"Risk-on"}
        days = [session("2026-01-01", bar(100,101,99,100))]
        previous = 100
        for offset in range(1, 13):
            close = 112 + offset
            days.append(session((dt.date(2026,1,1)+dt.timedelta(days=offset)).isoformat(),
                                bar(previous,close+1,previous-1,close,prior=previous)))
            previous = close
        days += [session("2026-01-14",bar(124,125,104,104,prior=124)),
                 session("2026-01-15",bar(119,120,103,115,prior=104))]
        signals = {days[0][0]: [signal]}
        capped = backtest.simulate(days, signals, mode="single-trail", rate=0, dp=0)
        runner = backtest.simulate(days, signals, mode="uncapped-trail", rate=0, dp=0)
        self.assertEqual(capped["trades"][0]["reason"], "T2")
        self.assertEqual(runner["trades"][0]["reason"], "trail")
        self.assertGreater(runner["trades"][0]["r"], 2.5)
        self.assertEqual(runner["by_setup"]["Pullback"]["pnl"], runner["closed_pnl"])
        self.assertEqual(runner["by_reason"]["trail"]["trades"], 1)

    def test_ema20_runner_waits_for_close_before_arming_breakeven(self):
        signal = {"ticker":"TEST","industry":"Example","trigger":100,"atr":5,
                  "stop":95,"resistance":None,"setup":"Pullback","regime":"Risk-on"}
        days = [session("2026-01-01",bar(100,101,99,100)),
                session("2026-01-02",bar(100,108,99,104)),
                session("2026-01-03",bar(104,107,98,107,prior=104)),
                session("2026-01-04",bar(105,110,99,109,prior=107))]
        signals = {days[0][0]: [signal]}
        legacy = backtest.simulate(days, signals, mode="uncapped-trail", rate=0, dp=0)
        close_only = backtest.simulate(days, signals, mode="close-ema20", rate=0, dp=0)
        self.assertEqual(legacy["trades"][0]["exit"], "2026-01-03")
        self.assertEqual(close_only["trades"][0]["exit"], "2026-01-04")

    def test_single_exit_trail_arms_then_covers_costs_at_stop(self):
        signal = {"ticker":"TEST","industry":"Example","trigger":100,
                  "atr":5,"stop":95,"resistance":None}
        days = [session("2026-12-01",bar(100,101,99,100)),
                session("2026-12-02",bar(100,107,99,106.5)),
                session("2026-12-03",bar(103,104,100,101,prior=106.5))]
        result = backtest.simulate(days, {"2026-12-01":[signal]}, mode="single-trail", rate=.0035, dp=20)
        self.assertEqual(result["closed_trades"], 1)
        self.assertEqual(result["trades"][0]["reason"], "stop")
        self.assertAlmostEqual(result["trades"][0]["pnl"], 0)

    def test_board_earnings_excludes_future_announcements_and_non_results(self):
        row = {"bm_symbol":"TEST", "bm_date":"09-Dec-2026",
               "bm_purpose":"Financial Results", "bm_timestamp":"03-Dec-2026 11:00:00"}
        payload = [row, dict(row, bm_symbol="FUTURE", bm_timestamp="05-Dec-2026 11:00:00"),
                   dict(row, bm_symbol="OTHER", bm_purpose="Fundraising"),
                   dict(row, bm_symbol="LATE", bm_date="20-Dec-2026")]
        self.assertEqual(set(nse.board_earnings("2026-12-04",payload)), {"TEST"})

    def test_surveillance_is_deduplicated_and_requires_same_session(self):
        row = {"symbol":"TEST", "asmTime":"07-Dec-2026"}
        report = {"longterm":{"data":[row,row]},"shortterm":{"data":[dict(row,symbol="OTHER")]}}
        self.assertEqual(set(nse.surveillance_flags("2026-12-07","ASM",report)), {"TEST","OTHER"})
        with self.assertRaisesRegex(ValueError, "different session"):
            nse.surveillance_flags("2026-12-06","ASM",report)
        gsm=[{"symbol":"TEST","gsmTime":"07-Dec-2026 08:05:03"}]
        self.assertEqual(nse.surveillance_flags("2026-12-07","GSM",gsm)["TEST"]["type"],"GSM")

    def test_official_marks_use_the_current_price_basis_only(self):
        days = [session("2026-12-01", bar(100, 104, 99, 103)),
                session("2026-12-02", bar(52, 54, 51, 53, prior=51.5)),
                session("2026-12-03", bar(53, 55, 52, 54, prior=53))]
        self.assertEqual(nse.closing_marks(days, ["TEST", "MISSING"]),
                         {"TEST": [54, "2026-12-02"]})

    def test_session_calendar_detects_a_missing_day_inside_a_week(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            calendar = root / "calendar.csv"
            calendar.write_text("session\n2026-11-30\n2026-12-01\n", encoding="utf-8")
            (root / "2026-12-01.json").write_text("{}", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "lacks 1 scheduled sessions: 2026-11-30"):
                nse.read_history(dt.date(2026,12,1), root, 2, calendar)

    def test_offline_history_refuses_disconnected_market_periods(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            encoded = json.dumps({"version":2,"securities":{"TEST":[1]},"indices":{"nifty 50":1}})
            for day in ("2026-11-02", "2026-12-01"):
                (root / f"{day}.json").write_text(encoded, encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "has a gap"):
                nse.read_history(dt.date(2026,12,1), root, 2)

    def test_verified_split_rebases_ohlcv_and_unverified_split_is_excluded(self):
        days = [session("2026-12-01",bar(100,102,98,100)),
                session("2026-12-02",bar(50,52,49,51,prior=50,isin="NEW"))]
        status,_ = nse.stock_history("TEST",days,count=2)
        self.assertEqual(status,"price-basis review")
        status,rows = nse.stock_history("TEST",days,count=2,actions={("TEST","2026-12-02"):.5})
        self.assertEqual(status,"screened")
        self.assertEqual(rows[0][1:6],[51,49,50,2000,50])


if __name__ == "__main__":
    unittest.main()
