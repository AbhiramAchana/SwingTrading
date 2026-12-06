import {useState} from 'react';
import windows from './research-comparison.json';

const modes = {
  fixed:'Fixed exit', hybrid:'Hybrid exit', 'single-trail':'Single-exit EMA trail',
};
const labels = {
  baseline:'Baseline', 'risk-off-block':'Risk-off blocked', 'industry-rs':'Industry strength only', v2:'Research v2',
};
const percent = value => (100*value).toFixed(2)+'%';

export function ResearchComparison() {
  const [windowIndex,setWindowIndex]=useState(0);
  const [exit,setExit]=useState('fixed');
  const window=windows[windowIndex];
  const stage=window.variants.find(row=>row.name==='v2');
  return (
    <section className="panel" aria-labelledby="research-comparison-title">
      <h2 id="research-comparison-title">Research comparison</h2>
      <div className="controls">
        <label>Replay window
          <select value={windowIndex} onChange={event=>setWindowIndex(Number(event.target.value))}>
            {windows.map((row,index)=><option key={row.sessions} value={index}>{row.sessions} sessions · {row.dates[0]} to {row.dates[1]}</option>)}
          </select>
        </label>
        <label>Exit mode
          <select value={exit} onChange={event=>setExit(event.target.value)}>
            {Object.entries(modes).map(([key,label])=><option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      </div>
      <p>Nifty 50 price return {percent(window.benchmark_return)} · {window.dated_roster?'Dated constituent rosters':'Single current roster · Survivorship bias applies'}</p>
      <div className="scroller card-table">
        <table aria-label="Matched research replay results">
          <thead><tr><th>Entry rules</th><th>Closed trades</th><th>Return</th><th>Expectancy</th><th>Profit factor</th><th>Max drawdown</th></tr></thead>
          <tbody>{window.variants.map(({name,exits})=>{
            const result=exits[exit];
            return <tr key={name}>
              <td data-label="Entry rules">{labels[name]}</td>
              <td data-label="Closed trades">{result.closed_trades}</td>
              <td data-label="Return">{percent(result.strategy_return)}</td>
              <td data-label="Expectancy">{result.expectancy_r==null?'—':result.expectancy_r.toFixed(3)+'R'}</td>
              <td data-label="Profit factor">{result.profit_factor==null?'—':result.profit_factor.toFixed(2)}</td>
              <td data-label="Max drawdown">{percent(result.max_drawdown)}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      {stage
        ? <p>Research v2 uses Stage-2 and tight setups, blocks Risk-off and unknown regimes, and requires nonnegative industry relative strength. {stage.exits[exit].closed_trades===0 && ' With zero completed trades, expectancy is unavailable.'}</p>
        : <p>The full Stage-2 variant needs a longer continuous warm-up. Use the 20-session window for its matched baseline comparison.</p>}
    </section>
  );
}
