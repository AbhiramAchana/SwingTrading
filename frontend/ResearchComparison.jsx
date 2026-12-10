import {useState} from 'react';
import {Disclosure} from './Disclosure.jsx';
import {TradeBreakdown} from './Results.jsx';
import windows from './research-comparison.json';

const modes = {
  'close-ema20':'Uncapped EMA20, close-confirmed breakeven',
  'close-ema20-higher-risk':'Uncapped EMA20, 0.75% risk and 5% portfolio heat',
  fixed:'Fixed exit', hybrid:'Hybrid exit', 'single-trail':'Single-exit EMA trail', 'uncapped-trail':'Uncapped EMA trail',
};
const labels = {
  'swing-v1':'Swing v1 audit candidate',
  'wide-risk-on-contraction':'Wider stops, Risk-on contractions',
  'wide-half-choppy-contraction':'Wider stops, contractions with half risk in Choppy',
  'baseline-risk-on-contraction':'Baseline pullbacks and tight consolidations, Risk-on only',
  'baseline-half-choppy-contraction':'Baseline pullbacks and tight consolidations, half risk in Choppy',
  'v2-risk-on-contraction':'Stage-2 pullbacks and tight consolidations, Risk-on only',
  'v2-half-choppy-contraction':'Stage-2 pullbacks and tight consolidations, half risk in Choppy',
  baseline:'Baseline', 'risk-off-block':'Risk-off blocked', 'industry-rs':'Industry strength only', 'choppy-half':'Half risk in Choppy', v2:'Research v2', 'v2-riskoff-soft':'Stage-2 without industry floor, full Choppy risk', 'v2-soft':'Stage-2 without industry floor, half Choppy risk', 'v2-minus-2':'Stage-2 with −2 pp industry floor',
};
const percent = value => (100*value).toFixed(2)+'%';

const sectorFloorRows = [
  {name:'No sector floor', result:{closed_trades:221, strategy_return:-0.0122643, expectancy_r:-0.0321133, profit_factor:0.9445955, max_drawdown:0.1601391}},
  {name:'Leading contractions (industry RS ≥ 0)', result:{closed_trades:198, strategy_return:0.1442996, expectancy_r:0.1628798, profit_factor:1.2756859, max_drawdown:0.1455746}},
];

const recentSectorFloorRows = [
  {name:'No sector floor', result:{closed_trades:36, strategy_return:0.0103038, expectancy_r:-0.1312506, profit_factor:0.7601707, max_drawdown:0.0286471}},
  {name:'Leading contractions (industry RS ≥ 0)', result:{closed_trades:29, strategy_return:-0.0198341, expectancy_r:-0.1348714, profit_factor:0.7619847, max_drawdown:0.0282404}},
];

function ReplayTable({label,rows}) {
  return (
  <div className="scroller card-table">
    <table aria-label={label}>
      <thead><tr><th>Entry rules</th><th>Closed trades</th><th>Return</th><th>Expectancy</th><th>Profit factor</th><th>Max drawdown</th></tr></thead>
      <tbody>{rows.map(({name,result})=>{
        if (!result) return null;
        return <tr key={name}>
          <td data-label="Entry rules">{labels[name] ?? name}</td>
          <td data-label="Closed trades">{result.closed_trades}</td>
          <td data-label="Return">{percent(result.strategy_return)}</td>
          <td data-label="Expectancy">{result.expectancy_r==null?'—':result.expectancy_r.toFixed(3)+'R'}</td>
          <td data-label="Profit factor">{result.profit_factor==null?'—':result.profit_factor.toFixed(2)}</td>
          <td data-label="Max drawdown">{percent(result.max_drawdown)}</td>
        </tr>;
      })}</tbody>
    </table>
  </div>
  );
}

export function ResearchComparison() {
  const [windowIndex,setWindowIndex]=useState(0);
  const [exit,setExit]=useState('fixed');
  const window=windows[windowIndex];
  const available = Object.entries(modes).filter(([key]) => window.variants.some(row => row.exits[key]));
  const selectedExit = available.some(([key]) => key === exit) ? exit : 'fixed';
  const stage=window.variants.find(row=>row.name==='v2');
  return (
    <section className="panel" aria-labelledby="research-comparison-title">
      <h2 id="research-comparison-title">Research comparison</h2>
      <section aria-labelledby="sector-floor-title">
        <h3 id="sector-floor-title">Why Leading contractions is the default</h3>
        <p>1,000 NSE sessions · 24 Nov 2022 to 4 Dec 2026 · Risk-on Stage-2 contractions · Uncapped EMA20 exit with close-confirmed breakeven.</p>
        <ReplayTable label="1,000-session comparison with and without the sector floor" rows={sectorFloorRows} />
        <p>Requiring industries to match or beat the Nifty 50 improved return by 15.66 percentage points, improved closed-trade expectancy by 0.195R, and lowered max drawdown by 1.46 percentage points. This is why Swing Scan opens on Leading contractions. All setups is still one click away.</p>
        <p>Both runs used the same costs, risk limits and current constituent roster. Survivorship bias applies, and the filtered run’s approximate 95% expectancy range crosses zero. Nifty 50 price return was +40.68%.</p>
      </section>
      <section aria-labelledby="recent-sector-floor-title">
        <h3 id="recent-sector-floor-title">Latest 250-session sector-floor comparison</h3>
        <p>8 Dec 2025 to 10 Dec 2026 · Same Risk-on Stage-2 rules, EMA20 exit, costs and risk limits. Nifty 50 price return was −1.78%.</p>
        <ReplayTable label="250-session comparison with and without the sector floor" rows={recentSectorFloorRows} />
        <p>The sector floor reduced return by 3.01 percentage points. Closed-trade expectancy was slightly lower, and max drawdown improved by just 0.04 percentage points. Both runs lost money on closed trades. Open positions contributed ₹3,113.96 without the floor and −₹190.23 with it.</p>
        <p>This shorter window gives weaker support for the default. Both runs use the current constituent roster, and both approximate 95% expectancy ranges cross zero.</p>
      </section>
      <p>These dated research runs use the simulator version available when they were recorded. The short replay uses the current simulator and latest published snapshot.</p>
      <div className="controls">
        <label>Replay window
          <select value={windowIndex} onChange={event=>setWindowIndex(Number(event.target.value))}>
            {windows.map((row,index)=><option key={index} value={index}>{row.sessions} sessions · {row.adjusted ? "Stage-2, verified factors · " : ""}{row.dates[0]} to {row.dates[1]}</option>)}
          </select>
        </label>
        <label>Exit mode
          <select value={selectedExit} onChange={event=>setExit(event.target.value)}>
            {available.map(([key,label])=><option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      </div>
      <p>Nifty 50 price return {percent(window.benchmark_return)} · {window.dated_roster?'Dated constituent rosters':'Single current roster · Survivorship bias applies'}</p>
      <p>These runs do not apply historical earnings and surveillance blackouts.</p>
      <ReplayTable label="Matched research replay results" rows={window.variants.map(({name,exits})=>({name,result:exits[selectedExit]}))} />
      {window.variants.map(({name, exits}) => {
        const result = exits[selectedExit];
        if (!result?.by_setup) return null;
        return (
          <Disclosure key={name} label={labels[name]+' trade breakdown'}>
            {result.expectancy_iid_95 && (
              <p>Win rate {percent(result.win_rate)} | Avg. win {result.average_win_r?.toFixed(2)}R
                | Avg. loss {result.average_loss_r?.toFixed(2)}R | Longest losing streak {result.longest_loss_streak}
                | Avg. hold {result.holding_sessions_avg?.toFixed(1)} sessions
                | Approx. 95% expectancy range {result.expectancy_iid_95.map(value=>value.toFixed(3)+'R').join(' to ')}.
                The range assumes independent trades.</p>
            )}
            <TradeBreakdown stats={result.by_setup} title="Closed trades by setup" />
            <TradeBreakdown stats={result.by_reason} title="Closed trades by final exit reason" />
          </Disclosure>
        );
      })}
      {stage
        ? <p>Research v2 uses Stage-2 and tight setups, blocks Risk-off and unknown regimes, and requires nonnegative industry relative strength. The comparison includes variants with full and half risk in Choppy, where shown. {stage.exits[selectedExit]?.closed_trades===0 && ' With zero completed trades, expectancy is unavailable.'}</p>
        : null}
    </section>
  );
}
