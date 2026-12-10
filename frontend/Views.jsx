import {useState} from 'react';
import { ReplayResults } from "./ReplayResults.jsx";

import {Disclosure} from './Disclosure.jsx';

export function SwingScan() {
  return (
    <section id="scan" data-view>
      <header>
        <h1>Swing shortlist</h1>
        <p id="source" role="status"></p>
      </header>
      <div className="panel">
        <h2>Trade plans</h2>
        <div className="controls shortlist-actions">
          <label>Stock <input id="search" type="search" placeholder="Search name or symbol" /></label>
          <button id="ready-only" type="button" aria-pressed="true">Plan ready</button>
          <button id="contractions-only" type="button" className="primary" aria-pressed="true">Leading contractions</button>
          <button id="reset-filters" type="button" aria-pressed="false">All setups</button>
        </div>
        <Disclosure label="More filters">
          <div className="controls">
          <label>
            Setup{" "}
            <select id="setup" defaultValue="Contractions">
              <option>All</option>
              <option>Contractions</option>
              <option>Breakout</option>
              <option>Pullback</option>
              <option>Tight consolidation</option>
            </select>
          </label>
          <label>
            Status{" "}
            <select id="status">
              <option>All</option>
              <option>Watch</option>
              <option>Triggered</option>
              <option>Extended</option>
            </select>
          </label>
          <label>
            Plan{" "}
            <select id="quality" defaultValue="Plan ready">
              <option>All</option>
              <option>Plan ready</option>
              <option>Wait for room</option>
              <option>Review</option>
            </select>
          </label>
          <label>
            Sort{" "}
            <select id="sort">
              <option value="rank">Desk rank</option>
              <option value="rr">T1 reward/risk</option>
              <option value="upside">T1 upside</option>
              <option value="rs">Relative strength</option>
              <option value="setup">Setup</option>
              <option value="close">Close price</option>
              <option value="trigger">Trigger price</option>
              <option value="stop">Stop price</option>
              <option value="target">T1 price</option>
              <option value="sector_rs">Industry relative strength</option>
            </select>
          </label>
          <label>
            Sort direction{" "}
            <select id="sort-direction" defaultValue="desc">
              <option value="desc">Descending</option>
              <option value="asc">Ascending</option>
            </select>
          </label>
          <label>
            Industry RS{" "}
            <select id="industry-rs" defaultValue="leading">
              <option value="all">All</option>
              <option value="leading">At or above Nifty 50</option>
              <option value="lagging">Below Nifty 50</option>
            </select>
          </label>
          </div>
        </Disclosure>
        <div className="scroller card-table" id="swing-table">
          <table>
            <thead>
              <tr>
                <th>Stock</th>
                <th><button type="button" className="sort-heading" data-sort="setup">Setup</button></th>
                <th><button type="button" className="sort-heading" data-sort="trigger">Entry</button></th>
                <th><button type="button" className="sort-heading" data-sort="stop">Stop</button></th>
                <th><button type="button" className="sort-heading" data-sort="target">Target 1</button></th>
                <th><button type="button" className="sort-heading" data-sort="rr">Reward / risk</button></th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody id="rows"></tbody>
          </table>
        </div>
        <p id="empty" role="status"></p>
        <p id="filter-state" role="status"></p>
        <div className="pager" id="pager">
          <button id="previous" type="button">
            Previous
          </button>
          <span id="page-count"></span>
          <button id="next" type="button">
            Next
          </button>
        </div>
      </div>
      <Disclosure label="Market context and scan coverage" className="panel">
      <div id="metrics" className="metrics"></div>
      <section id="market">
        <h2>Market context</h2>
        <p id="scan-coverage"></p>
        <p id="market-summary"></p>
        <p id="market-detail"></p>
        <p id="industry-summary"></p>
      </section>
      <Disclosure label="Excluded symbols">
        <div id="exclusions"></div>
      </Disclosure>
      </Disclosure>
    </section>
  );
}

export function TradePlan() {
  return (
    <section id="plan" data-view hidden>
      <header>
        <h1>Trade plan</h1>
      </header>
      <div className="panel">
        <p id="levels">
          Choose View plan on a Swing scan row to see entry, exits and position sizing.
        </p>
        <p id="setup-checks"></p>
        <div className="controls">
          <label>
            Account ₹{" "}
            <input id="capital" type="number" min="0" defaultValue="100000" />
          </label>
          <label>
            Portfolio heat cap %
            <input id="portfolio-heat" type="number" min="0" max="5" step="0.25" defaultValue="3" />
          </label>
          <label>
            Base risk per trade %{" "}
            <input
              id="risk-pct"
              type="number"
              min="0"
              max="100"
              step="0.1"
              defaultValue="0.5"
            />
          </label>
          <label>
            Round-trip costs %{" "}
            <input
              id="cost"
              type="number"
              min="0"
              max="100"
              step="0.01"
              defaultValue="0.35"
            />
          </label>
        </div>
        <div className="controls">
          <label>
            Proposed fill ₹{" "}
            <input id="fill" type="number" min="0" step="0.01" />
          </label>
          <label>
            DP charge per modeled sell ₹{" "}
            <input id="dp" type="number" min="0" defaultValue="20" />
          </label>
          <label>
            Exit mode{" "}
            <select id="exit-mode" defaultValue="close-ema20">
              <option value="fixed">Fixed target + day 10</option>
              <option value="hybrid">Partial T1 + EMA trail</option>
              <option value="close-ema20">Uncapped EMA20 (close-confirmed breakeven)</option>
            </select>
          </label>
        </div>
        <p id="effective-risk"></p>
        <p id="pnl" role="status"></p>
        <Disclosure id="ticket" hidden label="Review paper order ticket">
          <pre id="ticket-body" style={{ whiteSpace: "pre-wrap" }}></pre>
        </Disclosure>
        <p id="exit-detail"></p>
        <p id="flags"></p>
        <Disclosure id="daily-chart-panel" hidden label="60-session chart">
          <div id="daily-chart" className="desk-chart"></div>
        </Disclosure>
        <button id="day-plan" type="button" disabled>
          Open intraday lab for this stock
        </button>
        <div className="controls">
          <button id="track" disabled>
            Track simulated position
          </button>
          <button id="untrack" disabled>
            Remove tracked position
          </button>
        </div>
        <p id="track-status" role="status"></p>
        <div className="controls">
          <a
            id="company"
            href="https://www.screener.in/"
            target="_blank"
            rel="noopener"
          >
            Open Screener.in
          </a>
        </div>
      </div>
      <section className="panel" aria-labelledby="paper-book-title">
        <h2 id="paper-book-title">Tracked paper positions</h2>
        <p id="heat"></p>
        <p id="book-marks"></p>
        <p id="book-cash"></p>
        <ul id="paper-book"></ul>
        <button id="reset-paper-account" type="button" disabled>Reset paper account on this device</button>
        <p id="book-status" role="status"></p>
      </section>
    </section>
  );
}

export function IntradayLab() {
  return (
    <section id="intraday" data-view hidden>
      <header>
        <h1>NSE intraday lab</h1>
      </header>
      <section className="panel">
        <h2>Focus watchlist</h2>
        <p id="focus-summary"></p>
        <div className="controls">
          <label>
            Exit policy{" "}
            <select id="focus-mode">
              <option value="mis">Intraday · flat by 15:20</option>
              <option value="delivery">Delivery · allow qualified carry</option>
            </select>
          </label>
          <label>
            Max capital per stock %{" "}
            <input
              id="focus-allocation"
              type="number"
              min="1"
              max="100"
              defaultValue="20"
            />
          </label>
          <button id="focus-run" type="button" className="primary">
            Refresh focus watchlist
          </button>
          <label className="check">
            <input id="focus-refresh" type="checkbox" /> Refresh while this view
            is open
          </label>
        </div>
        <p id="focus-progress" role="status"></p>
        <div id="focus-results" className="metrics"></div>
        <Disclosure label="Focus strategy rules">
          <p>
            Uses the next session after the daily scan. Requires the stock and
            Nifty BeES benchmark ETF above session VWAP, at least 15 prior
            same-time volume observations, 1.8× relative volume, and a close in
            the top 35% of the breakout bar. Looks for completed bar closes by
            11:30 or from 13:35 to 14:45 IST. Each result is an independent
            paper scenario, with estimated NSE fees and 0.05% slippage per side.
            An opening range above max chase stays on watch for a VWAP pullback
            through 11:30. Focus skips trades if estimated fees exceed 10% of
            gross stop risk. Intraday exits at the modeled target or by 15:20.
            Delivery can exit at the next open after a five-minute close
            below VWAP. At 15:20 only qualifying pullbacks and tight
            consolidations are eligible for carry.
          </p>
        </Disclosure>
      </section>
      <div className="panel">
        <h2>Legacy single-stock ORB sandbox</h2>
        <p>
          Compare the original opening-range rules on any Nifty 500 stock. Focus
          has its own entry and risk rules.
        </p>
        <form className="controls" id="day-symbol-form">
          <div className="symbol-box">
            <label htmlFor="day-symbol">
              NSE stock
              <input
                id="day-symbol"
                type="text"
                placeholder="Search company or ticker"
                maxLength="100"
                required
                autoComplete="off"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded="false"
                aria-controls="day-suggestions"
              />
            </label>
            <ul
              id="day-suggestions"
              className="suggestions"
              role="listbox"
              aria-label="Matching NSE stocks"
              hidden
            ></ul>
          </div>
          <button id="day-load" className="primary" type="submit">
            Load five-minute bars
          </button>
          <label className="check">
            <input id="day-refresh" type="checkbox" /> Refresh every minute
            while open
          </label>
        </form>
        <p id="day-selected" role="status"></p>
        <p id="day-source" role="status"></p>
        <Disclosure label="Import bars from another provider">
          <p>
            Load a CSV with{" "}
            <code>symbol,timestamp,open,high,low,close,volume</code>. Timestamps
            mark bar openings in IST, for example{" "}
            <code>2026-12-04T09:15:00+05:30</code>. Files stay in this browser.
          </p>
          <input
            id="intraday-file"
            type="file"
            accept=".csv,text/csv"
            aria-label="Five-minute NSE bars CSV"
          />
        </Disclosure>
        <div className="controls">
          <label>
            Risk per setup ₹{" "}
            <input id="day-risk" type="number" min="1" defaultValue="500" />
          </label>
          <label>
            Position cap ₹{" "}
            <input id="day-cap" type="number" min="1" defaultValue="25000" />
          </label>
          <label>
            Target R{" "}
            <input
              id="day-r"
              type="number"
              min="1"
              step=".1"
              defaultValue="2"
            />
          </label>
          <label>
            Volume multiple{" "}
            <input
              id="day-volume"
              type="number"
              min="0"
              step=".1"
              defaultValue="1.2"
            />
          </label>
          <button id="day-run" type="button" disabled>
            Run intraday replay
          </button>
        </div>
        <p id="day-status" role="status"></p>
        <div className="scroller card-table intraday-table">
          <table>
            <thead>
              <tr>
                <th>Session</th>
                <th>Symbol</th>
                <th>Status</th>
                <th>Trigger ₹</th>
                <th>Entry ₹</th>
                <th>Stop ₹</th>
                <th>Target ₹</th>
                <th>Net ₹</th>
                <th>R</th>
              </tr>
            </thead>
            <tbody id="day-rows"></tbody>
          </table>
        </div>
        <div id="day-chart" className="desk-chart" hidden></div>
        <p>
          The 09:15–09:30 range sets the trigger and midpoint stop. Confirmation
          requires a completed close above the range by 14:00. The simulator
          uses the next bar’s open, skips gaps above the chase limit, checks the
          stop before the target when both trade in one bar, and exits at the
          15:20 open. Each symbol-session is replayed independently.
        </p>
        <p>
          <a
            target="_blank"
            rel="noopener"
            href="https://www.nseindia.com/companies-listing/corporate-filings-announcements"
          >
            NSE corporate announcements
          </a>{" "}
          ·{" "}
          <a
            target="_blank"
            rel="noopener"
            href="https://www.nseindia.com/companies-listing/corporate-filings-board-meetings"
          >
            NSE board meetings
          </a>
        </p>
      </div>
      <section className="panel">
        <h2>Paper trade journal</h2>
        <form className="controls" id="journal-form">
          <label>
            Ticker <input id="journal-symbol" required maxLength="28" />
          </label>
          <label>
            Mode{" "}
            <select id="journal-mode">
              <option value="mis">Intraday</option>
              <option value="delivery">Delivery</option>
            </select>
          </label>
          <label>
            Shares{" "}
            <input
              id="journal-shares"
              type="number"
              min="1"
              step="1"
              required
            />
          </label>
          <label>
            Actual entry ₹{" "}
            <input
              id="journal-entry"
              type="number"
              min=".01"
              step=".01"
              required
            />
          </label>
          <label>
            Actual exit ₹{" "}
            <input
              id="journal-exit"
              type="number"
              min=".01"
              step=".01"
              required
            />
          </label>
          <label>
            Planned stop ₹{" "}
            <input
              id="journal-stop"
              type="number"
              min=".01"
              step=".01"
              required
            />
          </label>
          <label>
            Planned entry ₹{" "}
            <input
              id="journal-planned-entry"
              type="number"
              min=".01"
              step=".01"
            />
          </label>
          <label>
            Planned exit ₹{" "}
            <input
              id="journal-planned-exit"
              type="number"
              min=".01"
              step=".01"
            />
          </label>
          <label>
            Rule adherence{" "}
            <select id="journal-adherence">
              <option value="">Unspecified</option>
              <option>Followed plan</option>
              <option>Chased entry</option>
              <option>Moved stop</option>
              <option>Exited early</option>
              <option>Other deviation</option>
            </select>
          </label>
          <button type="submit">Record paper fill</button>
        </form>
        <div className="controls">
          <button id="journal-export" type="button">
            Export paper account JSON
          </button>
          <button id="journal-clear-intraday" type="button" disabled>Clear intraday fills on this device</button>
          <button id="journal-csv" type="button">
            Export CSV
          </button>
          <label>
            Restore backup{" "}
            <input
              id="journal-file"
              type="file"
              accept=".json,application/json"
            />
          </label>
          <button id="journal-restore" type="button" disabled>
            Restore selected backup
          </button>
        </div>
        <p id="journal-summary"></p>
        <p id="journal-status" role="status"></p>
        <ul id="journal-entries"></ul>
      </section>
    </section>
  );
}

export function HistoricalReplay({ data }) {
  return (
    <section id="replay" data-view hidden>
      <header>
        <h1>Historical replay</h1>
      </header>
      <div className="panel" id="validation">
        <ReplayResults data={data} />
      </div>
    </section>
  );
}

export function ScreenRules() {
  return (
    <section id="rules" data-view hidden>
      <header>
        <h1>Screen rules</h1>
      </header>
      <div className="panel">
        <p id="rules-summary"></p>
        <p>
          Baseline rules: close above the 20-day average, 20-day average above
          the 50-day average, positive 20-session relative return against the
          Nifty 50, and minimum average turnover. Breakouts require volume at
          least 1.25 times the prior 20-session average. Pullbacks close within
          3% above the 20-day average. Tight consolidations have a five-session
          range at most 4.5% of the close.
        </p>
        <p>
          Target 1 is 1.5 times stop distance, capped at the nearest confirmed
          swing high above entry. Target 2 is a 2.5R extension for scenarios
          where resistance clears. Plans with less than 1.25R room at Target 1
          are flagged. Ranking prioritizes non-extended setups and room to
          Target 1, followed by relative strength and volume.
        </p>
        <p>
          Research v2 blocks new longs in Risk-off and unknown regimes, requires
          nonnegative industry relative strength, and tests the Stage-2 trend
          and tighter setup rules. The Research replay compares fixed, hybrid
          and single-exit EMA trailing exits.
        </p>
        <p>
          Stage-2 contraction scans show tight consolidations and pullbacks
          in Risk-on markets. The Leading contractions filter limits results to industries matching or beating the Nifty 50. Grades score relative strength, industry
          strength, volume, the latest candle and measured resistance room.
          Review warnings beside the plan before tracking it.
        </p>
        <p>
          Uncapped EMA20 uses the initial stop until a daily close reaches
          1.25R. It then raises the stop to fee-adjusted breakeven and exits
          at the next open after a close below EMA20. The replay allows up to
          10 sessions to arm the trail and up to 60 sessions in total.
        </p>
      </div>
    </section>
  );
}
