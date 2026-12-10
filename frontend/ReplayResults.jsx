import { TradeBreakdown } from './Results.jsx';
import {ResearchComparison} from './ResearchComparison.jsx';
import { money } from './format.mjs';
const formats = {
  number: (value) => (value == null ? "—" : value.toFixed(2)),
};
const percent = (value) =>
  value == null ? "Unavailable" : formats.number(100 * value) + "%";
const risk = (value) => (value == null ? "—" : formats.number(value) + "R");
const rupees = (value) => (value == null ? "—" : money(value));
const titles = {
  fixed: "Fixed exit",
  hybrid: "Hybrid exit",
  "single-trail": "Single-exit EMA trail",
  "uncapped-trail": "Uncapped EMA trail",
  "close-ema20": "Uncapped EMA20 (close-confirmed breakeven)",
};

function ReplayCard({ mode, result, datedRoster }) {
  const start = result.equity?.[1]?.[0];
  const end = result.equity?.at(-1)?.[0];
  const values = [
    ["Closed trades", result.closed_trades],
    ["Open positions", result.open_positions],
    ["Win rate", percent(result.win_rate)],
    ["Expectancy", risk(result.expectancy_r)],
    ["Profit factor", formats.number(result.profit_factor)],
    ["Max drawdown", percent(result.max_drawdown)],
    ["Ending equity", rupees(result.ending_equity)],
    ["Realized P&L", rupees(result.realized_pnl)],
    ["Open mark-to-market", rupees(result.open_mtm)],
    ["Strategy return", percent(result.strategy_return)],
    ["Nifty 50 price return", percent(result.benchmark_return)],
    [
      "Avg. win / loss",
      [result.average_win_r, result.average_loss_r].map(risk).join(" / "),
    ],
  ];
  if (result.longest_loss_streak != null) values.push(["Longest losing streak", result.longest_loss_streak]);
  if (result.holding_sessions_avg != null) values.push(["Avg. hold in sessions", formats.number(result.holding_sessions_avg)]);
  if (result.expectancy_iid_95) values.push(["Expectancy 95% range (IID)", result.expectancy_iid_95.map(risk).join(" to ")]);
  if (result.price_benchmarks?.["nifty 500"] != null) values.push(["Nifty 500 price return", percent(result.price_benchmarks["nifty 500"])]);
  if (result.price_benchmarks?.["nifty midcap 150"] != null) values.push(["Nifty Midcap 150 price return", percent(result.price_benchmarks["nifty midcap 150"])]);
  const regimes = Object.entries(result.by_regime ?? {}).map(
    ([name, stats]) =>
      name +
      " " +
      stats.trades +
      (stats.trades === 1 ? " trade, " : " trades, ") +
      risk(stats.expectancy_r),
  );
  return (
    <section className="panel">
      <h2>{titles[mode] ?? mode}</h2>
      <p>
        {start && end && start + " to " + end + " · "}
        {datedRoster
          ? "Dated constituent rosters"
          : "Single roster · Survivorship bias applies"}
      </p>
      <div className="metrics">
        {values.map(([label, value]) => (
          <div className="metric" key={label}>
            <strong className={(typeof value === 'string' && value.includes('₹')) || label === 'Avg. win / loss' ? 'metric-rupees' : undefined}>{value}</strong>
            {label}
          </div>
        ))}
      </div>
      {regimes.length > 0 && <p>{regimes.join(" · ")}</p>}
      <TradeBreakdown stats={result.by_setup} title="Closed trades by setup" />
      <TradeBreakdown stats={result.by_reason} title="Closed trades by final exit reason" />
      {result.expectancy_iid_95 && <p>The expectancy range assumes independent trades. Overlap and shared market exposure can make it too narrow.</p>}
      {result.benchmark_start && (
        <p>
          Returns use the {result.benchmark_start} close as the starting point.
          Realized P&amp;L includes partial exits. Open positions are marked at
          the last available close before exit charges. Index return excludes
          dividends.
        </p>
      )}
    </section>
  );
}

export function ReplayResults({ data }) {
  return (
    <div id="metrics-backtest">
      <ResearchComparison />
      {data.backtest ? (
        Object.entries(data.backtest).map(([mode, result]) => (
          <ReplayCard
            key={mode}
            mode={mode}
            result={result}
            datedRoster={data.point_in_time_roster}
          />
        ))
      ) : (
        <p>
          {data.replay_error
            ? "Replay unavailable. " + data.replay_error
            : "No replay in this snapshot."}
        </p>
      )}
    </div>
  );
}
