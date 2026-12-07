import { money, quantity } from './format.mjs';
import { useEffect, useRef, useState } from "react";
import { drawDeskChart } from "../desk.mjs";

const number = (value) => (value == null ? "—" : value.toFixed(2));
const scanLabels = [
  "Setup",
  "Status",
  "Plan",
  "Close ₹",
  "Trigger ₹",
  "Stop ₹",
  "T1 ₹",
  "T1 R:R",
];
const dayLabels = [
  "Session",
  "Symbol",
  "Status",
  "Trigger ₹",
  "Entry ₹",
  "Stop ₹",
  "Target ₹",
  "Net ₹",
  "R",
];

export function ScanRows({ rows, names, onPlan }) {
  return rows.map((row) => {
    const values = [
      row.setup,
      row.status,
      row.quality,
      ...[row.close, row.trigger, row.stop, row.target, row.rr].map(number),
    ];
    return (
      <tr key={row.ticker}>
        <td>
          {row.ticker}
          <a
            className="chart"
            href={
              "https://www.tradingview.com/chart/?symbol=" +
              encodeURIComponent("NSE:" + row.ticker)
            }
            target="_blank"
            rel="noopener"
            aria-label={"TradingView chart for " + row.ticker}
          >
            Chart
          </a>
          <span className="stock-name">{names.get(row.ticker)}</span>
          {row.industry && (
            <span className="stock-name">
              {row.industry}
              {row.sector_rs != null &&
                " · " + number(row.sector_rs * 100) + " pp RS"}
            </span>
          )}
        </td>
        {values.map((value, index) => (
          <td key={scanLabels[index]} data-label={scanLabels[index]}>
            {index === 2 ? (
              <span
                className={
                  "badge " + (value === "Plan ready" ? "ready" : "limited")
                }
              >
                {value}
              </span>
            ) : (
              value
            )}
          </td>
        ))}
        <td data-label="Action">
          <button
            type="button"
            aria-label={"View plan for " + row.ticker}
            onClick={() => onPlan(row)}
          >
            View plan
          </button>
        </td>
      </tr>
    );
  });
}

export function DayRows({ rows }) {
  return rows.map((row) => (
    <tr key={row.date + ":" + row.symbol}>
      {[
        row.date,
        row.symbol,
        row.status,
        ...[row.trigger, row.fill, row.stop, row.target, row.pnl, row.r].map(
          number,
        ),
      ].map((value, index) => (
        <td key={dayLabels[index]} data-label={dayLabels[index]}>
          {value}
        </td>
      ))}
    </tr>
  ));
}

export function MetricCards({ metrics }) {
  return metrics.map(([label, value]) => (
    <div key={label} className="metric">
      <strong>{value}</strong>
      {label}
    </div>
  ));
}
export function Exclusions({ entries, flags }) {
  return entries.map(([reason, symbols]) => (
    <p key={reason}>
      {reason + " (" + symbols.length + "): "}
      {symbols.map(symbol => {
        const actions = flags?.[symbol];
        return actions?.length
          ? symbol + " [" + actions.map(flag => flag.type + " " + flag.date).join(", ") + "]"
          : symbol;
      }).join(", ")}
    </p>
  ));
}

export function Suggestions({ items, active, onChoose }) {
  return items.map(({ symbol, name }, index) => (
    <li
      key={symbol}
      id={"ticker-option-" + index}
      role="option"
      aria-selected={active === index}
      onPointerDown={(event) => event.preventDefault()}
      onClick={() => onChoose(symbol)}
    >
      <strong>{symbol}</strong>
      <small>{name}</small>
    </li>
  ));
}

export function PriceChart({ label, bars, overlays, levels }) {
  const chart = useRef(null);
  useEffect(
    () => drawDeskChart(chart.current, label, bars, overlays, levels),
    [label, bars, overlays, levels],
  );
  return <div className="desk-chart" ref={chart} />;
}

export function FocusCards({ cards }) {
  return cards.map(({ plan, result, chart }) => (
    <article key={plan.ticker} className="metric">
      <strong>{plan.ticker}</strong>
      <p>
        {result.date && result.date + " · "}
        {result.status}
      </p>
      <p>
        Trigger {money(result.trigger ?? plan.trigger)} · Max chase{" "}
        {money(result.maxChase ?? plan.max_chase)}
      </p>
      {result.fill != null && (
        <p>
          Entry {money(result.fill)} · Stop {money(result.stop)} · T1{" "}
          {result.target == null ? "—" : money(result.target)}
        </p>
      )}
      {Boolean(result.shares) && (
        <p>
          {quantity(result.shares, "share")} · Position {money(result.positionValue)} ·
          Target risk {money(result.riskBudget)} · Effective stop risk{" "}
          {money(result.stopRisk)} · Est. stop costs {money(result.fees)}
          {result.feeHeavy && " · Fees exceed 10% of gross stop risk."}
        </p>
      )}
      {result.pnl != null && (
        <p>
          Net P&amp;L {money(result.pnl)} · {number(result.r)}R
        </p>
      )}
      {result.markedPrice != null && (
        <p>
          15:20 mark {money(result.markedPrice)} · Follow-up scenario: half at
          T1, then breakeven stop and daily EMA10 trail. The outcome needs later
          daily bars.
        </p>
      )}
      {chart && (
        <details>
          <summary>Five-minute chart</summary>
          <PriceChart {...chart} />
        </details>
      )}
    </article>
  ));
}

function PositionForm({ ticker, row, mark, onUpdate }) {
  const [action, setAction] = useState("mark");
  return (
    <details>
      <summary>Update paper position</summary>
      <form
        className="controls"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          onUpdate(
            ticker,
            row,
            action,
            form.elements.price.valueAsNumber,
            form.elements.quantity.valueAsNumber,
          );
        }}
      >
        <label>
          Action{" "}
          <select
            value={action}
            onChange={(event) => setAction(event.target.value)}
          >
            <option value="mark">Update mark</option>
            <option value="close">Record exit fill</option>
          </select>
        </label>
        <label>
          Price ₹{" "}
          <input
            name="price"
            type="number"
            min=".01"
            step=".01"
            defaultValue={mark?.price ?? ""}
            required
          />
        </label>
        <label hidden={action !== "close"}>
          Shares to exit{" "}
          <input
            name="quantity"
            type="number"
            min="1"
            step="1"
            max={row.shares}
            defaultValue={row.shares}
            disabled={action !== "close"}
            required={action === "close"}
          />
        </label>
        <button type="submit">Save update</button>
      </form>
    </details>
  );
}
export function PaperPositions({
  positions,
  onRemove,
  onConfirm,
  onUpdate,
  onPlan,
}) {
  return positions.map(({ ticker, row, current, mark }) => (
    <li key={ticker}>
      <p>
        {ticker} · {quantity(row.shares, "share")} · Modeled stop risk {money(row.risk)}
        {row.entry == null
          ? " · Saved sizing only"
          : " · Tracked " +
            row.date +
            " · Proposed entry " +
            money(row.entry) +
            " · Stop " +
            money(row.stop) +
            " · T1 " +
            money(row.target) +
            " · T2 " +
            money(row.target2)}
        {row.confirmed && " · Paper entry confirmed " + row.confirmedDate}
        {mark
          ? " · " + mark.source + " " + money(mark.price) + " on " + mark.date
          : row.confirmed
            ? " · Awaiting compatible close or manual mark"
            : ""}
      </p>
      {!row.confirmed && (
        <button type="button" onClick={() => onRemove(ticker)}>
          Remove {ticker}
        </button>
      )}
      {row.entry != null &&
        row.rate != null &&
        (row.confirmed ? (
          <PositionForm
            key={row.shares + ":" + (mark?.price ?? "")}
            {...{ ticker, row, mark, onUpdate }}
          />
        ) : (
          <button type="button" onClick={() => onConfirm(ticker, row)}>
            Confirm paper entry for {ticker}
          </button>
        ))}
      {current && (
        <>
          {" "}
          <button type="button" onClick={() => onPlan(current)}>
            View latest {ticker} plan
          </button>
        </>
      )}
    </li>
  ));
}

export function JournalRows({ rows, onSettle }) {
  return rows.map((row, index) => (
    <li key={rows.length - index}>
      {row.date} · {row.symbol} · {row.mode} · {quantity(row.shares, "share")} · Entry{" "}
      {money(row.entry)} · Exit {money(row.exit)} · Net {money(row.pnl)} ·{" "}
      {number(row.r)}R
      {row.plannedEntry != null &&
        " · Planned entry " + money(row.plannedEntry)}
      {row.plannedExit != null && " · Planned exit " + money(row.plannedExit)}
      {[row.adherence, row.setup, row.regime]
        .filter(Boolean)
        .map((value, i) => (
          <span key={i}> · {value}</span>
        ))}
      {row.proceeds > 0 && !row.settledOn && (
        <>
          {" "}
          · Unsettled {money(row.proceeds)}{" "}
          <button type="button" onClick={() => onSettle(row)}>
            Mark proceeds settled
          </button>
        </>
      )}
      {row.settledOn && " · Settled " + row.settledOn}
    </li>
  ));
}

export function TradeBreakdown({ stats, title }) {
  const entries = Object.entries(stats ?? {});
  if (!entries.length) return null;
  return (
    <div className="scroller card-table">
      <table aria-label={title}>
        <caption>{title}</caption>
        <thead><tr><th>Group</th><th>Trades</th><th>Expectancy</th><th>Net P&amp;L</th></tr></thead>
        <tbody>{entries.map(([name, row]) => (
          <tr key={name}>
            <td data-label="Group">{name}</td>
            <td data-label="Trades">{row.trades}</td>
            <td data-label="Expectancy">{row.expectancy_r.toFixed(3)}R</td>
            <td data-label="Net P&L">{money(row.pnl)}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
