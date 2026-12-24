import {useState} from 'react';
import {Disclosure} from './Disclosure.jsx';
import {TradeBreakdown} from './Results.jsx';
import {money} from './format.mjs';
import windows from './research-comparison.json';

const modes = {
  'close-ema20':'Uncapped EMA20, close-confirmed breakeven',
  'close-ema20-higher-risk':'Uncapped EMA20, 0.75% risk and 5% portfolio heat',
  fixed:'Fixed exit', hybrid:'Hybrid exit', 'single-trail':'Single-exit EMA trail', 'uncapped-trail':'Uncapped EMA trail',
};
const labels = {
  'swing-v1':'Swing v1 audit candidate',
  'stage2-no-sector-floor':'No sector floor',
  'stage2-sector-floor-zero':'Leading contractions (industry RS ≥ 0)',
  'wide-risk-on-contraction':'Wider stops, Risk-on contractions',
  'wide-half-choppy-contraction':'Wider stops, contractions with half risk in Choppy',
  'baseline-risk-on-contraction':'Baseline pullbacks and tight consolidations, Risk-on only',
  'baseline-half-choppy-contraction':'Baseline pullbacks and tight consolidations, half risk in Choppy',
  'v2-risk-on-contraction':'Stage-2 pullbacks and tight consolidations, Risk-on only',
  'v2-half-choppy-contraction':'Stage-2 pullbacks and tight consolidations, half risk in Choppy',
  baseline:'Baseline', 'risk-off-block':'Risk-off blocked', 'industry-rs':'Industry strength only', 'choppy-half':'Half risk in Choppy', v2:'Research v2', 'v2-riskoff-soft':'Stage-2 without industry floor, full Choppy risk', 'v2-soft':'Stage-2 without industry floor, half Choppy risk', 'v2-minus-2':'Stage-2 with −2 pp industry floor',
};
const percent = value => (100*value).toFixed(2)+'%';

const sectorFloorNames=['stage2-no-sector-floor','stage2-sector-floor-zero'];
const sectorFloorWindows=windows.filter(window=>sectorFloorNames.every(name=>
  window.variants.some(variant=>variant.name===name && variant.exits['close-ema20'])))
  .sort((first,second)=>second.sessions-first.sessions);
const signed = (value, digits=2) => (value>0?'+':'')+value.toFixed(digits);
const crossesZero = result => result.expectancy_iid_95?.[0]<=0 && result.expectancy_iid_95?.[1]>=0;

function SectorFloorComparison({window}) {
  const rows=sectorFloorNames.map(name=>({name,result:window.variants.find(variant=>variant.name===name).exits['close-ema20']}));
  const [unfiltered,filtered]=rows.map(row=>row.result);
  const returnDelta=100*(filtered.strategy_return-unfiltered.strategy_return);
  const expectancyDelta=filtered.expectancy_r==null||unfiltered.expectancy_r==null?null:filtered.expectancy_r-unfiltered.expectancy_r;
  const drawdownDelta=100*(filtered.max_drawdown-unfiltered.max_drawdown);
  const title=window.sessions.toLocaleString('en-IN')+'-session sector-floor comparison';
  const dateRange=window.dates.join(' to ');
  const id='sector-floor-'+window.dates[1]+'-'+window.sessions;
  return (
    <section aria-labelledby={id}>
      <h3 id={id}>{title}</h3>
      <p>{dateRange} · Risk-on Stage-2 contractions · Uncapped EMA20 exit with close-confirmed breakeven.
        Nifty 50 price return {percent(window.benchmark_return)}.</p>
      <ReplayTable label={title} rows={rows} />
      <p>With the sector floor, the change in return was {signed(returnDelta)} percentage points,
        {expectancyDelta==null?' closed-trade expectancy was unavailable': ' expectancy changed by '+signed(expectancyDelta,3)+'R'},
        and max drawdown changed by {signed(drawdownDelta)} percentage points.</p>
      {Number.isFinite(unfiltered.open_mtm)&&Number.isFinite(filtered.open_mtm)&&
        <p>Open-position mark-to-market: {money(unfiltered.open_mtm)} without the floor and {money(filtered.open_mtm)} with it.</p>}
      <p>Both runs used matching costs and risk limits. {window.dated_roster?'Dated constituent rosters were used.':'Single current constituent roster · Survivorship bias applies.'}
        {crossesZero(unfiltered)&&crossesZero(filtered)&&' Both approximate 95% closed-trade expectancy ranges cross zero.'}
        {crossesZero(filtered)&&!crossesZero(unfiltered)&&' The filtered run’s approximate 95% expectancy range crosses zero.'}</p>
    </section>
  );
}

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
      {sectorFloorWindows.map(window=><SectorFloorComparison key={window.dates.join(':')} window={window} />)}
      <p>Swing Scan opens on Plan ready across industries. Choose Leading contractions to apply the sector floor or All setups to clear the filters.</p>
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
