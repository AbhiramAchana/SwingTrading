import unittest

import backtest
import nse


def bar(opening, high, low, close, prior=100, isin="TEST"):
    return [high, low, close, 1000, prior, isin, opening, 100000, "EQ"]


def session(day, price):
    return day, {"securities": {"TEST": price}}


class SwingDeskTests(unittest.TestCase):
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
