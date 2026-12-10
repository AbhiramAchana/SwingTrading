import { money, quantity } from './format.mjs';
import {parseIntraday,replaySession,labelMinute} from '../intraday.mjs';
import {tickerQuery,findCompanies} from '../symbols.mjs';
import {cashFee,vwapThrough,sameSlotRvol,replayFocus} from '../focus.mjs';
import {chartEma,normalizeJournal,journalCsv,closePaperShares,normalizePaperBackup,paperRisk,paperMark} from '../desk.mjs';

export function mountDesk(root, data, present) {
  const lifecycle = new AbortController();
  const listen = (target,event,handler) => target.addEventListener(event,handler,{signal:lifecycle.signal});
  const el = id => root.querySelector('#'+id);
  const views = [...root.querySelectorAll('[data-view]')];
  const navigation = [...root.querySelectorAll('nav a')];
  function showView(id, focus = false) {
    const active = views.find(view=>view.id===id) || views[0];
    for (const view of views) view.hidden=view!==active;
    for (const link of navigation) {
      if (link.hash==='#'+active.id) link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }
    if (focus) {
      const title=active.querySelector('h1');
      title.tabIndex=-1;
      title.focus({preventScroll:true});
      window.scrollTo(0,0);
    }
  }
  function selectView(id) {
    if (location.hash !== '#'+id) history.pushState(null,'','#'+id);
    showView(id,true);
  }
  navigation.forEach(link=>listen(link,'click',event=>{
    if (event.button!==0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    selectView(link.hash.slice(1));
  }));
  listen(window,'hashchange',()=>showView(location.hash.slice(1),true));
  showView(location.hash.slice(1));
  const catalog = data?.ticker_catalog || [];
  const companyNames = new Map(catalog);
  const swingCandidates=new Map((data?.candidates || []).map(row=>[row.ticker,row]));
  const pageSize = 5;
  let page = 0;
  let ascending=false;
  const num = value => value == null ? '—' : value.toFixed(2);
  let selected;
  let eligible = false;
  const paperStorage='swing-desk-paper-account-v1';
  let tracked = {};
  let journal=[];
  let savedPaper;
  try{savedPaper=JSON.parse(localStorage.getItem(paperStorage));}catch{}
  try {
    const saved=savedPaper?.tracked ?? JSON.parse(localStorage.getItem("swing-desk-dev-tracked") || "{}");
    tracked=Object.fromEntries(Object.entries(saved||{}).filter(([,row])=>
      row && Number.isFinite(row.risk) && row.risk>=0 && Number.isSafeInteger(row.shares) && row.shares>0));
  } catch {}
  const pct = n => n == null ? 'Unavailable' : num(100*n)+'%';
  function currentPaperMark(ticker,row){
    return paperMark(row,data?.closing_marks?.[ticker],data?.session);
  }
  function markedPaperPositions(){
    return Object.entries(tracked).map(([ticker,row])=>({...row,mark:currentPaperMark(ticker,row)?.price}));
  }
  const heatLimit=()=>Math.min(5,Math.max(0,Number(el('portfolio-heat').value)))/100;
  function dailyStopPause() {
    const date=istDate();
    const exits=journal.filter(row=>row.date===date && row.proceeds!=null).slice(-3);
    return exits.length===3 && exits.every(row=>row.pnl<0 && row.exit<=row.stop);
  }
  function heat() {
    const positions = markedPaperPositions();
    const total = positions.reduce((sum,row)=>sum+row.risk,0);
    const capital=Number(el('capital').value);
    const account=paperRisk(positions,journal,capital);
    el('book-cash').textContent='Available paper cash '+money(account.cash)+' · Unsettled proceeds '+money(account.unsettled)+
      (account.drawdown==null?'':
        ' · '+(account.fullyMarked?'Marked':'Realized-only')+' drawdown '+pct(account.drawdown)+(account.scale===0?' · New paper risk paused':account.scale===.5?' · New paper risk halved':''));
    const sectors={};
    positions.forEach(row=>{if(row.industry) sectors[row.industry]=(sectors[row.industry]||0)+1;});
    const breached = Object.entries(sectors).filter(([,count])=>count>2).map(([name])=>name);
    const marked=positions.filter(row=>row.confirmed && Number.isFinite(row.mark));
    const openNet=marked.reduce((sum,row)=>sum+row.shares*(row.mark-row.entry-(row.mark+row.entry)*row.rate/2)-row.dp,0);
    const confirmedCount=positions.filter(row=>row.confirmed).length;
    el('book-marks').textContent=marked.length+' of '+confirmedCount+
      ' open paper '+(confirmedCount===1?'position':'positions')+' marked'+(marked.length?' · Estimated unrealized net '+money(openNet):'');
    el('heat').textContent=positions.length+(positions.length===1?' tracked simulation · ':' tracked simulations · ')+money(total)+' total modeled stop risk'+(capital>0?' ('+pct(total/capital)+' of account)':'')+(total>capital*heatLimit() || breached.length || positions.length>6?' · Heat limit exceeded':'')+(breached.length?' · Concentration: '+breached.join(', '):'');
    el('reset-paper-account').disabled=!positions.length&&!journal.length;
    const book=el('paper-book');
    present('paper-book',{
      positions:Object.entries(tracked).map(([ticker,row])=>({
        ticker,row,current:swingCandidates.get(ticker),mark:currentPaperMark(ticker,row)
      })),
      onRemove:ticker=>{delete tracked[ticker];saveTracked();},
      onConfirm:confirmPaperEntry,onUpdate:updatePaperPosition,onPlan:showPlan
    });
    book.hidden=!positions.length;
    el('journal-export').disabled=!journal.length&&!positions.length;
  }
  function confirmPaperEntry(ticker,row) {
    const capital=Number(el('capital').value);
    const account=paperRisk(markedPaperPositions(),journal,capital);
    const others=Object.entries(tracked).filter(([symbol,position])=>symbol!==ticker && position.confirmed).map(([,position])=>position);
    const regime=data?.context?.regime;
    const regimeScale=data?.regime_gate ? (data.context?.risk_scale ?? 0) : 1;
    const paused=data?.rules==='stage2-contraction' &&
      (regime!=='Risk-on' || data.extended_history_available===false);
    if(paused || regimeScale===0){
      el('book-status').textContent='The current scan pauses new paper entries.';
      return;
    }
    const marketSlots=regimeScale===0.5 ? 3 : 6;
    const slots=Math.min(row.slots ?? 6, marketSlots);
    if(others.length>=slots ||
       (row.industry && others.filter(position=>position.industry===row.industry).length>=2) ||
       others.reduce((total,position)=>total+position.risk,row.risk)>capital*heatLimit()){
      el('book-status').textContent='This entry would exceed portfolio heat, position slots or the two-per-industry limit.';
      return;
    }
    if(dailyStopPause() || account.scale===0 || row.shares*row.entry*(1+row.rate/2)>account.cash ||
       row.risk>capital*Number(el('risk-pct').value)/100*account.scale*regimeScale){
      el('book-status').textContent='Current cash or risk limits are below this saved plan. Resize it before confirming.';
      return;
    }
    tracked[ticker]={...row,confirmed:true,confirmedDate:istDate()};
    saveTracked();
  }
  function updatePaperPosition(ticker,row,action,value,shares) {
    try {
      if(!Number.isFinite(value)||value<=0) throw new Error('Use a positive price.');
      const date=istDate();
      if(action==='mark'){
        tracked[ticker]={...row,mark:value,markDate:date};
      }else{
        if(journal.length>=5000) throw new Error('The journal holds up to 5,000 fills.');
        const dpPaid=journal.some(fill=>fill.symbol===ticker && fill.date===date && fill.mode==='delivery' && fill.proceeds!=null);
        const result=closePaperShares(row,shares,value,date,ticker,dpPaid);
        if(result.position) tracked[ticker]=result.position;
        else delete tracked[ticker];
        journal.push(result.fill);
        displayJournal();
      }
      saveTracked();
    }catch(error){el('book-status').textContent=error.message;}
  }
  function istDate(){
    return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata'}).format(new Date());
  }
  function persistPaper(){
    localStorage.setItem(paperStorage,JSON.stringify({tracked,journal}));
  }
  function size() {
    heat();
    if (!selected) return;
    const r = selected;
    const entry = Number(el('fill').value);
    const capital = Math.max(0, Number(el('capital').value));
    const account=paperRisk(markedPaperPositions(),journal,capital);
    const scale = ((data.regime_gate || data.rules==='swing-v1') ? r.risk_scale : 1)*account.scale;
    const riskRate=Math.min(100,Math.max(0,Number(el('risk-pct').value)))/100*scale;
    const riskBudget=capital*riskRate;
    el('effective-risk').textContent='Effective paper risk per trade '+pct(riskRate);
    const rate = Math.min(99.99, Math.max(0, Number(el('cost').value))) / 100;
    const dp = Math.max(0, Number(el('dp').value));
    const loss = entry-r.stop;
    const t1 = r.resistance == null ? entry+1.5*loss : Math.min(entry+1.5*loss, r.resistance);
    const t2 = entry+2.5*loss;
    const rr = loss>0 ? (t1-entry)/loss : 0;
    const exampleShares=r.resistance_cost_assumptions?.example_shares;
    const netRoom=r.resistance!=null && exampleShares && loss>0
      ? (r.resistance-entry-(r.resistance+entry)*rate/2-dp/exampleShares)/
        (loss+(entry+r.stop)*rate/2+dp/exampleShares)
      : null;
    let reason = '';
    if (r.warnings?.length) reason = r.warnings.join('. ') + '.';
    else if (r.quality==='Wait for room' || (netRoom!=null && netRoom<1.5)) reason = 'Overhead supply leaves less than 1.5R after modeled costs.';
    else if (r.status==='Extended' || entry>r.max_chase) reason = 'Extended or above the maximum chase price.';
    else if (entry<r.trigger || loss<=0) reason = 'Proposed fill is below the trigger or fails the stop check.';
    else if (rr<1.25) reason = 'Less than 1.25R of gross room to Target 1 at this fill.';
    else if (data.rules==='swing-v1' && !['Risk-on','Choppy'].includes(r.regime)) reason = 'Market regime pauses new paper risk.';
    else if (dailyStopPause()) reason = 'Three consecutive paper stop exits pause new entries for this session.';
    else if (account.scale===0) reason = 'The paper-account drawdown limit pauses new entries.';
    else if (scale===0) reason = 'The experimental regime gate blocks new risk.';
    const mode=el('exit-mode').value;
    const runner=mode==='close-ema20';
    const armPrice=entry+1.25*loss;
    const exitNote=runner
      ? 'Keep the initial stop until a daily close reaches '+money(armPrice)+' (+1.25R). Then protect fee-adjusted breakeven and exit at the next open after a close below EMA20. Time limit is 10 sessions unarmed or 60 sessions armed, measured from entry.'
      : '';
    el('exit-detail').textContent = runner ? exitNote : mode==='fixed' ? 'Fixed exit: close the full position at T2, invalidation, or session 10. T1 is a checkpoint.' : 'Hybrid exit: partial at T1, then exit the remainder at T2, a stop, a next-open EMA trail, or session 20.';
    el('track').disabled=true;
    el('track').textContent='Track simulated position';
    el('untrack').disabled=!tracked[r.ticker]||Boolean(tracked[r.ticker].confirmed);
    el('track-status').textContent=tracked[r.ticker]?.confirmed?
      'This entry is already confirmed. Use Tracked paper positions below to update it or record an exit.':'';
    eligible=false;
    el('ticket').hidden=true;
    if(reason){el('pnl').textContent='Sizing unavailable. '+reason; return;}
    const lossPerShare = loss + (entry+r.stop)*rate/2;
    const liquidityCap=r.max_position_value ?? (r.turnover>0?r.turnover*.01:Infinity);
    const shares = Math.max(0,Math.floor(Math.min((riskBudget-dp)/lossPerShare,
      account.cash/(entry*(1+rate/2)),liquidityCap/entry)));
    const stopRisk=shares*lossPerShare+(shares?dp:0);
    if(r.grade && shares && r.resistance!=null){
      const netRoom=((r.resistance-entry-(entry+r.resistance)*rate/2)*shares-dp)/stopRisk;
      if(netRoom<1.5){
        el('pnl').textContent='Sizing unavailable. Overhead room is '+num(netRoom)+'R net at this fill and quantity.';
        return;
      }
    }
    const pnl=(target, quantity)=>quantity*(target-entry-(entry+target)*rate/2)-(quantity?dp:0);
    const breakeven=(shares*entry*(1+rate/2)+dp)/(shares*(1-rate/2));
    el('pnl').textContent = runner
      ? quantity(shares,'share')+' | Modeled stop loss '+money(stopRisk)+(shares?' | Fee-adjusted breakeven '+money(breakeven):'')+' | Gaps may increase the loss.'
      : quantity(shares,'share')+' · T1 '+money(t1)+' · T2 '+money(t2)+' · '+num(rr)+'R gross at T1 · Net all-out T1 '+money(pnl(t1,shares))+' · Net all-out T2 '+money(pnl(t2,shares))+(mode==='hybrid' && shares>=2?' · Net half T1 / half T2 '+money(pnl(t1,Math.floor(shares/2))+pnl(t2,Math.ceil(shares/2))+dp):'')+' · Modeled stop loss '+money(stopRisk)+'. Gaps may increase the loss.';
    const others=Object.entries(tracked).filter(([ticker])=>ticker!==r.ticker).map(([,value])=>value);
    if(!tracked[r.ticker]?.confirmed && shares && others.length<(r.slots || 6) && others.filter(row=>r.industry && row.industry===r.industry).length<2 && others.reduce((sum,row)=>sum+row.risk,0)+stopRisk<=capital*heatLimit()){
      eligible={risk:stopRisk,shares,slots:r.slots,industry:r.industry,date:data.session,entry,stop:r.stop,target:t1,target2:t2,rate,dp,setup:r.setup,regime:r.regime,exitMode:mode};
      el('track').textContent=tracked[r.ticker]?'Update tracked simulation':'Track simulated position';
      el('track').disabled=false;
      el('ticket').hidden=false;
      el('ticket-body').textContent=[
        r.ticker+' · NSE cash delivery · Paper only',
        'Buy quantity: '+shares,
        'Entry trigger: '+money(r.trigger)+' · Proposed fill: '+money(entry)+' · Maximum chase: '+money(r.max_chase),
        'Protective stop: '+money(r.stop),
        runner ? null : 'Review levels: T1 '+money(t1)+' · T2 '+money(t2),
        'Estimated stop risk: '+money(stopRisk)
      ].filter(Boolean).join('\n');
    }
  }
  function saveTracked() {
    try{
      persistPaper();
      el('book-status').textContent='';
    }catch{el('book-status').textContent='Paper position changes are available for this page only.';}
    size();
  }
  el('track').onclick=()=>{if(selected && eligible){tracked[selected.ticker]=eligible;saveTracked();}};
  el('untrack').onclick=()=>{if(selected && !tracked[selected.ticker]?.confirmed){delete tracked[selected.ticker];saveTracked();}};
  function planChartLevels(trigger, stop, target, target2, chase) {
    return [{label:'Trigger',value:trigger,color:'#86d3ff'},{label:'Max chase',value:chase,color:'#ffc678'},{label:'Stop',value:stop,color:'#ff9a94'},
      {label:'T1',value:target,color:'#87e8c1'},{label:'T2',value:target2,color:'#b3e485'}];
  }
  function showPlan(r) {
    selected = r;
    el("day-plan").disabled = false;
    const bars = (r.daily_chart || []).map(bar=>Array.isArray(bar)
      ? {label:bar[0],high:bar[1],low:bar[2],close:bar[3],volume:bar[4],open:bar[5]}
      : {...bar,label:bar.date});
    el('daily-chart-panel').hidden = !bars.length;
    present('daily-chart',{
      label:r.ticker+' daily candles and volume',bars,
      overlays:[
        {label:'EMA20',color:'#72c4ff',values:chartEma(bars,20)},
        {label:'EMA50',color:'#d9a4ff',values:chartEma(bars,50)}
      ],
      levels:planChartLevels(r.trigger,r.stop,r.target,r.target2,r.max_chase)
    });
    el("company").href = "https://www.screener.in/company/" + encodeURIComponent(r.ticker) + "/";
    const instruction={Watch:'Wait for the trigger at',Triggered:'Triggered in the last completed session. Review the next open against',Extended:'Extended beyond'};
    el('levels').textContent = r.ticker+' | '+r.quality+(r.grade?' | Grade '+r.grade+' ('+r.rank_points+'/100)':'')+
      '. '+instruction[r.status]+' '+money(r.trigger)+'. Skip if the open exceeds '+money(r.max_chase)+
      '. Initial stop '+money(r.stop)+'. ATR(14) '+money(r.atr)+'. ';
    el('levels').textContent += r.resistance==null?'No overhead supply verified in available history. ':
      'Overhead supply '+money(r.resistance)+(r.resistance_source?' ('+r.resistance_source+')':'')+
      (r.resistance_r==null?'':', '+num(r.resistance_r)+'R gross, '+num(r.resistance_net_r)+'R modeled net'+(r.resistance_cost_assumptions ? ' at '+r.resistance_cost_assumptions.example_shares+' shares' : ''))+'. ';
    el('levels').textContent += 'Scenario T1 '+money(r.target)+' and T2 '+money(r.target2)+'.';
    const why=el('setup-checks');
    why.textContent='';
    if(r.points) {
      const pts=Object.entries(r.points).map(([key,value])=>key.replaceAll('_',' ')+' '+value).join(' | ');
      why.textContent='Grade points: '+pts+'. '+(r.warnings.length?r.warnings.join('. '):'No setup checks flagged.');
      const d=r.diagnostics;
      why.append(' EMA20 '+money(d.ema20)+' | EMA50 '+money(d.ema50)+' | 52-week high '+money(d.high_52w)+
        ' | 5-session range '+num(d.range_5d_pct)+'% | ADR20 '+num(d.adr20_pct)+'%.');
      why.append(d.delivery_pct==null?' Delivery data unavailable.':' NSE delivery '+num(d.delivery_pct)+'%.');
      const windows = Object.entries(r.relative_strength_windows ?? {});
      if(windows.length) why.append(' RS percentile '+windows.map(([span,row])=>
        span+' sessions '+num(row.percentile)+' (n='+row.coverage+')').join(' | ')+'.');
    }
    if (r.industry) el('levels').textContent += ' Industry '+r.industry+
      (r.sector_rs==null?'.':' · 20-session industry proxy return '+num(100*r.sector_rs)+' percentage points vs Nifty 50.');
    el('fill').value=num(r.entry);
    const coverage=[
      ['Earnings',data.nse_earnings_loaded],
      ['Trade-for-trade',data.nse_t2t_loaded],
      ...['ASM','GSM'].map(kind=>[kind,data.nse_surveillance_loaded?.includes(kind)])
    ];
    const sources=coverage.map(([name,loaded])=>name+' '+(loaded?'checked':'unavailable')).join(' · ');
    el('flags').textContent=(r.flags.length?r.flags.map(flag=>flag.type+' '+flag.date+' ('+flag.source+')').join(' · ')+' · ':'')+
      (data.flags_loaded?'Verified file checked · ':'')+sources;

    size();
    selectView('plan');
  }
  function render() {
    if (!data) { el('source').textContent = 'Run scan.py to load the latest completed session.'; return; }
    const c = data.coverage;
    const m=data.context;
    el('market-summary').textContent = m ? m.regime+' · NSE breadth '+m.coverage+' / '+data.universe+' · Above EMA20 '+pct(m.breadth20)+' · Above EMA50 '+pct(m.breadth50)+' · Net 20-day highs/lows '+pct(m.net_high_low) : 'Official index and breadth context unavailable.';
    if(m?.coverage200) el('market-summary').append(' | Above SMA200 '+pct(m.breadth200)+' (n='+m.coverage200+')');
    if(m?.advances!=null) el('market-summary').append(' | Advances '+m.advances+' / declines '+m.declines);
    if(m?.coverage252) el('market-summary').append(' | 52-week highs '+m.new_52w_highs+' / lows '+m.new_52w_lows+' (n='+m.coverage252+')');
    el('market-detail').textContent = m ? 'Nifty 50 '+num(m.nifty)+' (EMA20 '+num(m.nifty20)+', EMA50 '+num(m.nifty50)+') · Midcap 150 '+num(m.midcap)+' (EMA20 '+num(m.midcap20)+', EMA50 '+num(m.midcap50)+') · India VIX '+num(m.vix) : '';
    const industryLeaders=Object.entries(m?.sector_rs ?? {}).sort((a,b)=>b[1]-a[1]).slice(0,5);
    el('industry-summary').textContent=industryLeaders.length?'Leading industries vs Nifty 50 | '+
      industryLeaders.map(([industry,value])=>industry+' '+num(value*100)+' pp').join(' | '):'';
    el('rules-summary').textContent='Active model: '+data.rules+' · Regime sizing '+(data.risk_off_only?'Risk-off and unknown entries blocked':data.regime_gate?'enabled':'research only')+' · '+(data.adjustments_loaded?'Supplied corporate-action factors applied where available.':'Price-basis breaks excluded pending adjustment review.');
    present('exclusions',{entries:Object.entries(data.exclusions),flags:data.screening_flags});
    const ist = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
      timeZone:'Asia/Kolkata', year:'numeric', month:'2-digit', day:'2-digit',
      weekday:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23',
    }).formatToParts(new Date()).map(({type,value})=>[type,value]));
    const today = [ist.year,ist.month,ist.day].join('-');
    const pastRefresh = Number(ist.hour)*60 + Number(ist.minute) >= 16*60+30;
    const waiting = data.session < today && pastRefresh && !['Sat','Sun'].includes(ist.weekday);
    const source = el('source');
    source.textContent = 'Latest NSE session: ' + data.session + ' | ' + (m?.regime ?? 'Market regime unavailable');
    const missingCoverage = !data.nse_earnings_loaded || !data.nse_t2t_loaded ||
      !['ASM','GSM'].every(kind=>data.nse_surveillance_loaded?.includes(kind));
    source.classList.toggle('warn', missingCoverage || waiting || data.session !== data.expected_date);
    if (missingCoverage) source.append(' | Some earnings or surveillance feeds unavailable.');
    if (data.generated_at) source.append(' | Generated '+new Date(data.generated_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST');
    if (waiting) source.append(' | Today’s final scan has not been published. The shortlist is from the displayed session.');
    else if (data.session !== data.expected_date) source.append(' | Check the data date before using a plan.');
    el('scan-coverage').textContent = c.screened + ' / ' + data.universe + ' screened | ' + data.price_source +
      ' | Minimum turnover ' + data.min_turnover + ' crore | ' +
      (data.adjustments_latest_ex_date ? 'Latest verified split/bonus ex-date ' + data.adjustments_latest_ex_date :
        data.adjustments_loaded ? 'Verified factors loaded' : 'Verified factors unavailable');
    const metrics = [['Screened', c.screened + ' / ' + data.universe], ['Candidates', data.candidates.length], ['Missing or stale bars', c.stale + c.unavailable + c['no NSE bar']], ['Short history', c['short history']], ['Price-basis review', c['price-basis review']], ['Unattempted', data.universe - data.attempted]];
    present('metrics',{metrics});
    const query = tickerQuery(el('search').value);
    const matchesQuery = new Set(findCompanies(catalog,query,catalog.length).map(row=>row.symbol));
    const industry=el('industry-rs').value;
    const industryStrength=r=>r.industry_rs_pp ?? (r.sector_rs==null?null:r.sector_rs*100);
    const passingIndustry=r=>{
      const relative=industryStrength(r);
      return industry==='all'||(relative!=null && (industry==='leading'?relative>=0:relative<0));
    };
    const matching = data.candidates.filter(r => passingIndustry(r) && ['setup','status','quality'].every(k => el(k).value === 'All' || el(k).value === r[k] ||
      (k==='setup' && el(k).value==='Contractions' && ['Pullback','Tight consolidation'].includes(r.setup))) && (!query || matchesQuery.has(r.ticker) || r.ticker.includes(query)));
    const sort=el('sort').value;
    el('sort-direction').value=ascending?'asc':'desc';
    el('sort-direction').disabled=sort==='rank';
    for(const button of root.querySelectorAll('[data-sort]')){
      if(button.dataset.sort===sort) button.parentElement.setAttribute('aria-sort',ascending?'ascending':'descending');
      else button.parentElement.removeAttribute('aria-sort');
    }
    if(sort==='setup') matching.sort((a,b)=>(ascending?1:-1)*a.setup.localeCompare(b.setup)||a.ticker.localeCompare(b.ticker));
    else if(sort==='upside') matching.sort((a,b)=>(ascending?1:-1)*(a.target/a.entry-b.target/b.entry)||a.ticker.localeCompare(b.ticker));
    else if(sort!=='rank') {
      const field=row=>sort==='sector_rs'?industryStrength(row):sort==='rs'?(row.rs_pp??row.rs):row[sort];
      matching.sort((a,b)=>{
        const left=field(a), right=field(b);
        return left==null?Number(right!=null):right==null?-1:
          (ascending?1:-1)*(left-right)||a.ticker.localeCompare(b.ticker);
      });
    }
    const pages=Math.max(1,Math.ceil(matching.length/pageSize));
    page=Math.min(page,pages-1);
    const ready=data.candidates.filter(r=>r.quality==='Plan ready').length;
    el('contractions-only').setAttribute('aria-pressed', String(el('setup').value==='Contractions' && industry==='leading' && el('quality').value==='Plan ready'));
    el('reset-filters').setAttribute('aria-pressed', String(el('quality').value==='All' && el('setup').value==='All' && industry==='all' && !query && el('status').value==='All'));
    el('ready-only').setAttribute('aria-pressed', String(el('quality').value==='Plan ready'));
    el('filter-state').textContent = el('quality').value === 'Plan ready'
      ? matching.length + ' matching trade plans'
      : ready + ' plan-ready setups in this scan';
    el('empty').textContent = matching.length ? '' :
      data.rules==='stage2-contraction' && data.extended_history_available===false ? 'Stage-2 plans are paused while the NSE archive warm-up is incomplete.' :
      data.rules==='stage2-contraction' && m?.regime!=='Risk-on' ? 'Stage-2 contractions pause in this market regime.' :
      'No setups match. Use All setups or change the filters.';
    el('swing-table').hidden=!matching.length;
    el('pager').hidden=!matching.length;
    el('page-count').textContent=(page*pageSize+1)+'–'+Math.min((page+1)*pageSize,matching.length)+' of '+matching.length;
    el('previous').disabled=page===0;
    el('next').disabled=page===pages-1;
    present('rows',{rows:matching.slice(page*pageSize,(page+1)*pageSize),names:companyNames,onPlan:showPlan});
  }
  listen(el('swing-table'),'keydown',event=>{
    if (!['j','k'].includes(event.key) || !event.target.matches('#rows button')) return;
    const buttons=[...el('rows').querySelectorAll('button')];
    const index=buttons.indexOf(event.target);
    buttons.at(Math.max(0,Math.min(buttons.length-1,index+(event.key==='j'?1:-1))))?.focus();
    event.preventDefault();
  });
  ['setup','status','quality','search','sort','industry-rs'].forEach(id=>el(id).addEventListener('input',()=>{if(id==='sort') ascending=el('sort').value==='setup';page=0;render();}));
  listen(el('sort-direction'),'change',()=>{
    ascending=el('sort-direction').value==='asc';
    page=0;
    render();
  });
  for(const button of root.querySelectorAll('[data-sort]')) listen(button,'click',()=>{
    ascending=el('sort').value===button.dataset.sort && !ascending;
    el('sort').value=button.dataset.sort; page=0; render();
  });
  listen(el('previous'),'click',()=>{if(page>0){page-=1;render();}});
  listen(el('next'),'click',()=>{page+=1;render();});
  function resetFilters(quality='All') {
    for (const id of ['setup','status','quality']) el(id).value='All';
    el('quality').value=quality; el('search').value=''; el('industry-rs').value='all'; el('sort').value='rank'; ascending=false; page=0; render();
  }
  listen(el('reset-filters'),'click',()=>resetFilters());
  listen(el('ready-only'),'click',()=>resetFilters(el('ready-only').getAttribute('aria-pressed')==='true'?'All':'Plan ready'));
  listen(el('contractions-only'),'click',()=>{
    if(el('contractions-only').getAttribute('aria-pressed')==='true'){resetFilters();return;}
    el('status').value='All';
    el('search').value='';
    el('sort').value='rank';
    ascending=false;
    el('setup').value='Contractions';
    el('quality').value='Plan ready';
    el('industry-rs').value='leading';
    page=0;
    render();
  });
  listen(el('portfolio-heat'),'change',()=>{
    const input=el('portfolio-heat');
    if(Number(input.value)>5) input.value='5';
    if(Number(input.value)<0) input.value='0';
    size();
  });
  ['capital','risk-pct','portfolio-heat','cost','fill','dp','exit-mode'].forEach(id => el(id).addEventListener('input',size));
  let intradayRows;
  let pendingBars;
  let loadedSymbol;
  let dataRevision = 0;
  const daySource = el('day-source');
  const daySymbol = el('day-symbol');
  const dayRefresh = el('day-refresh');
  const suggestionList = el('day-suggestions');
  let suggestions = [];
  let activeSuggestion = -1;

  function closeSuggestions() {
    suggestionList.hidden=true;
    daySymbol.setAttribute('aria-expanded','false');
    daySymbol.removeAttribute('aria-activedescendant');
    activeSuggestion=-1;
  }

  function chooseTicker(symbol) {
    daySymbol.value=symbol;
    el('day-selected').textContent=companyNames.get(symbol) || '';
    closeSuggestions();
  }

  function activateSuggestion(index) {
    activeSuggestion=index;
    presentSuggestions();
    daySymbol.setAttribute('aria-activedescendant','ticker-option-'+index);
  }

  function presentSuggestions(){
    present('day-suggestions',{items:suggestions,active:activeSuggestion,onChoose:symbol=>{
      chooseTicker(symbol);
      daySymbol.focus();
    }});
  }
  function showSuggestions() {
    suggestions=findCompanies(catalog,daySymbol.value);
    closeSuggestions();
    presentSuggestions();
    if(suggestions.length){
      suggestionList.hidden=false;
      daySymbol.setAttribute('aria-expanded','true');
    }
  }
  listen(daySymbol,'input',()=>{
    el('day-selected').textContent='';
    showSuggestions();
  });
  listen(daySymbol,'blur',closeSuggestions);
  listen(daySymbol,'keydown',event=>{
    if(event.key==='Escape' && !suggestionList.hidden){
      event.preventDefault(); closeSuggestions(); return;
    }
    if(event.key==='ArrowDown' || event.key==='ArrowUp'){
      if(suggestionList.hidden) showSuggestions();
      if(!suggestions.length) return;
      event.preventDefault();
      const step=event.key==='ArrowDown'?1:-1;
      const start=activeSuggestion<0?(step>0?-1:0):activeSuggestion;
      activateSuggestion((start+step+suggestions.length)%suggestions.length);
    }
    if(event.key==='Enter' && !suggestionList.hidden && activeSuggestion>=0){
      event.preventDefault(); chooseTicker(suggestions[activeSuggestion].symbol);
    }
  });

  async function loadBars(symbol) {
    if (location.protocol === 'file:') {
      daySource.textContent = 'Open the localhost or Vercel dashboard to load market data.';
      return;
    }
    dataRevision += 1;
    pendingBars?.abort();
    const request = new AbortController();
    pendingBars = request;
    loadedSymbol = null;
    intradayRows = null;
    el('day-run').disabled = true;
    present('day-rows',{rows:[]});
    el('day-chart').hidden=true;
    daySource.textContent = 'Loading five-minute NSE bars…';
    el('day-status').textContent = '';
    try {
      const response = await fetch('/api/intraday?symbol='+encodeURIComponent(symbol),{signal:request.signal});
      if (pendingBars !== request) return;
      if (!response.ok) {
        const detail = await response.json().catch(()=>null);
        throw new Error(detail?.error || 'The market-data endpoint could not load bars.');
      }
      const source = response.headers.get('X-Market-Data-Source') || 'Market data';
      const last = new Date(response.headers.get('X-Latest-Bar-Open'));
      const parsed = parseIntraday(await response.text());
      if (pendingBars !== request) return;
      if (!parsed.length || !Number.isFinite(last.getTime())) throw new Error('No completed bars or timestamp available.');
      intradayRows = parsed;
      loadedSymbol = symbol;
      el('day-run').disabled = false;
      const date = new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',
        dateStyle:'medium',timeStyle:'short',hourCycle:'h23'}).format(last);
      const old = Date.now()-last.getTime()>20*60_000;
      daySource.textContent = source+' · Last bar opened '+date+' IST · May be delayed'+
        (old?' or from a previous session.':'.');
      runIntraday();
    } catch (error) {
      if (pendingBars === request && error.name !== 'AbortError') {
        loadedSymbol = symbol;
        daySource.textContent = error.message;
      }
    } finally {
      if (pendingBars === request) pendingBars = null;
    }
  }
  listen(el('day-symbol-form'),'submit',event=>{
    event.preventDefault();
    const symbol=tickerQuery(daySymbol.value);
    if (!companyNames.has(symbol)) {
      daySource.textContent='Select a company from the suggestions or enter an exact Nifty 500 ticker.';
      daySymbol.focus();
      return;
    }
    chooseTicker(symbol);
    loadBars(symbol);
  });
  listen(el('day-plan'),'click',()=>{
    if (!selected) return;
    chooseTicker(selected.ticker);
    selectView('intraday');
    loadBars(selected.ticker);
  });
  const interval1=setInterval(()=>{
    if (dayRefresh.checked && !document.hidden && !el('intraday').hidden &&
        loadedSymbol && !pendingBars && loadedSymbol === daySymbol.value.trim()) loadBars(loadedSymbol);
  },60_000);
  const intradayFile = el('intraday-file');
  listen(intradayFile,'change',async () => {
    const revision = ++dataRevision;
    pendingBars?.abort();
    pendingBars = null;
    loadedSymbol = null;
    daySource.textContent = 'Imported bars';
    const file = intradayFile.files[0];
    intradayRows = null;
    el('day-run').disabled = true;
    present('day-rows',{rows:[]});
    el('day-chart').hidden=true;
    if (!file) {el('day-status').textContent='Choose a CSV to begin.';return;}
    try {
      if (file.size > 20*1024*1024) throw new Error('CSV must be 20 MB or smaller.');
      const parsed = parseIntraday(await file.text());
      if (revision !== dataRevision || intradayFile.files[0] !== file) return;
      if (!parsed.length) throw new Error('No completed bars found.');
      intradayRows = parsed;
      el('day-run').disabled = false;
      el('day-status').textContent = parsed.length+' symbol-sessions loaded.';
    } catch (error) {
      if (revision === dataRevision && intradayFile.files[0] === file) el('day-status').textContent = error.message;
    }
  });
  function runIntraday() {
    if (!intradayRows) return;
    const read = id => el(id).value === '' ? NaN : Number(el(id).value);
    const settings = {capital:read('capital'), positionCap:read('day-cap'),risk:read('day-risk'),
      reward:read('day-r'),volumeMultiple:read('day-volume'),rate:read('cost')/100,flat:read('dp')};
    if (Object.values(settings).some(v=>!Number.isFinite(v) || v<0) || settings.reward<1 ||
        settings.positionCap<=0 || settings.risk<=0 || settings.capital<=0 || settings.rate>=1) {
      el('day-status').textContent='Check the lab inputs and the account and cost inputs in Trade plan.';
      present('day-rows',{rows:[]});
    el('day-chart').hidden=true;
      return;
    }
    const results = intradayRows.map(row=>replaySession(row,settings));
    const closed = results.filter(r=>r.pnl != null);
    el('day-status').textContent=results.length+' replayed · '+closed.length+' closed simulations'+
      (closed.length?' · Mean net R '+num(closed.reduce((sum,r)=>sum+r.r,0)/closed.length):'')+
      (results.length>1000?' · Showing first 1,000 rows.':'');
    present('day-rows',{rows:results.slice(0,1000)});
    const latest=intradayRows[0];
    const levels=results[0];
    el('day-chart').hidden=false;
    present('day-chart',{label:latest.symbol+' five-minute chart for '+latest.date,
      bars:[...latest.bars].sort(([a],[b])=>a-b).map(([minute,bar])=>({...bar,label:labelMinute(minute)})),
      overlays:[],levels:planChartLevels(levels.trigger,levels.stop,levels.target)});
  }
  listen(el('day-run'),'click',runIntraday);

  const focus = (data?.candidates || []).filter(row=>row.quality==='Plan ready' &&
    !row.flags?.length).slice(0,8);
  const focusCoverage = data?.nse_earnings_loaded && data.nse_t2t_loaded &&
    ['ASM','GSM'].every(kind=>data.nse_surveillance_loaded?.includes(kind));
  const focusBlocked = !data?.context || !['Risk-on','Choppy'].includes(data.context.regime);
  el('focus-summary').textContent = !data ? 'Load a swing scan first.' :
    data.session+' scan · '+data.context?.regime+' · '+focus.length+' focus candidates · '+data.rules+
    ' rules. '+(focusBlocked?'No new modeled longs for this regime.':focusCoverage?'NSE earnings and surveillance checked.':'Paper research with incomplete earnings or surveillance coverage.');
  el('focus-run').disabled = focusBlocked || !focus.length;

  async function fetchFocusBars(symbol) {
    const response=await fetch('/api/intraday?history=rvol&symbol='+encodeURIComponent(symbol));
    if(!response.ok) throw new Error(symbol+' data unavailable.');
    return {bars:parseIntraday(await response.text()),source:response.headers.get('X-Market-Data-Source')||'market-data provider'};
  }
  function focusSettings() {
    return {capital:Number(el('capital').value),riskRate:Number(el('risk-pct').value)/100,
      allocation:Number(el('focus-allocation').value)/100,dp:Number(el('dp').value),slippage:.0005,
      hold:el('focus-mode').value==='delivery'};
  }
  function focusCard(plan,result,current,history) {
    let chart;
    if(current?.bars.size){
      const bars=[...current.bars.values()].sort((a,b)=>a.minute-b.minute).map(bar=>({
        ...bar,label:labelMinute(bar.minute),rvol:sameSlotRvol(current,bar.minute,history)
      }));
      chart={
        label:plan.ticker+' five-minute candles, volume and session VWAP',bars,
        overlays:[{label:'Session VWAP',color:'#d9a4ff',values:bars.map(bar=>vwapThrough(current,bar.minute))}],
        levels:planChartLevels(plan.trigger,result.stop,result.target,null,result.maxChase??plan.max_chase)
      };
    }
    return {plan,result,chart};
  }
  present('focus-results',{cards:focus.map(plan=>focusCard(plan,
    {status:focusBlocked?'Regime gate blocks new longs':'On watchlist · awaiting next-session bars'}))});
  let focusLoaded=false;
  async function refreshFocus(){
    if(focusBlocked || !focus.length || el('focus-run').disabled) return;
    if(location.protocol==='file:'){el('focus-progress').textContent='Open the localhost or Vercel dashboard to load the watchlist.';return;}
    const settings=focusSettings();
    const valid=Object.entries(settings).every(([key,value])=>key==='hold'||Number.isFinite(value));
    if(!valid || settings.capital<=0 || settings.riskRate<=0 || settings.riskRate>1 || settings.allocation<=0 || settings.allocation>1 || settings.dp<0){
      el('focus-progress').textContent='Check the account, risk, allocation and DP inputs.';return;
    }
    focusLoaded=true;
    el('focus-run').disabled=true;
    present('focus-results',{cards:[]});
    el('focus-progress').textContent='Loading the watchlist and benchmark ETF…';
    try{
      const {bars:market,source}=await fetchFocusBars('NIFTYBEES');
      const session=market.filter(row=>row.date>data.session).at(-1);
      if(!session){
        el('focus-progress').textContent='Awaiting the first NSE session after '+data.session+'. Showing the watchlist from that scan.';
        present('focus-results',{cards:focus.map(plan=>focusCard(plan,replayFocus(null,plan,[],null,settings)))});
        return;
      }
      const collected=[];
      for(let i=0;i<focus.length;i+=3){
        const cards=await Promise.all(focus.slice(i,i+3).map(async plan=>{
          try{
            const {bars:history,source:stockSource}=await fetchFocusBars(plan.ticker);
            if(stockSource!==source) throw new Error('Market data sources do not match.');
            const current=history.find(row=>row.date===session.date);
            return focusCard(plan,current?replayFocus(current,plan,history,session,settings):
               {date:session.date,status:'No stock bars for the benchmark session'},current,history);
          } catch(error){return focusCard(plan,{date:session.date,status:error.message});}
        }));
        collected.push(...cards);
        present('focus-results',{cards:[...collected]});
      }
      el('focus-progress').textContent='Session '+session.date+' · Completed '+source+' bars · Nifty BeES used as the VWAP benchmark proxy.';
    } catch(error){el('focus-progress').textContent=error.message;}
    finally{el('focus-run').disabled=false;}
  }
  listen(el('focus-run'),'click',refreshFocus);
  function maybeLoadFocus(){
    if(!el('intraday').hidden && !focusLoaded && location.protocol!=='file:') refreshFocus();
  }
  for(const link of navigation) if(link.hash==='#intraday') listen(link,'click',maybeLoadFocus);
  listen(el('day-plan'),'click',maybeLoadFocus);
  listen(window,'hashchange',maybeLoadFocus);
  maybeLoadFocus();
  const interval2=setInterval(()=>{
    if(el('focus-refresh').checked && !document.hidden && !el('intraday').hidden) refreshFocus();
  },60_000);

  try{
    const saved=savedPaper?.journal ?? JSON.parse(localStorage.getItem('swing-desk-paper-journal') || '[]');
    journal=normalizeJournal(saved);
  }catch{}
  function saveJournal(message) {
    try{
      persistPaper();
      el('journal-status').textContent=message;
    }catch{el('journal-status').textContent='Journal changed for this page only. Browser storage is unavailable.';}
    displayJournal();
  }
  function displayJournal(){
    const total=journal.reduce((sum,row)=>sum+row.pnl,0);
    const comparable=journal.filter(row=>row.plannedEntry!=null && row.plannedExit!=null);
    const modeled=journal.filter(row=>Number.isFinite(row.modeledPnl));
    const modelDelta=modeled.reduce((sum,row)=>sum+(row.pnl-row.modeledPnl),0);
    const drag=comparable.reduce((sum,row)=>sum+((row.entry-row.plannedEntry)+(row.plannedExit-row.exit))*row.shares,0);
    el('journal-summary').textContent=journal.length ?
      journal.length+(journal.length===1?' fill · Net ':' fills · Net ')+money(total)+' · Average '+num(journal.reduce((sum,row)=>sum+row.r,0)/journal.length)+'R · Win rate '+pct(journal.filter(row=>row.pnl>0).length/journal.length)+
      (comparable.length?' · Gross execution drag '+money(drag)+' across '+quantity(comparable.length,'fill')+' with planned prices.':'')+(modeled.length?' · Actual less modeled net P&L '+money(modelDelta)+' across '+quantity(modeled.length,'fill')+'.':'') :
      'No fills recorded on this device.';
    el('journal-export').disabled=!journal.length&&!Object.keys(tracked).length;
    el('journal-csv').disabled=!journal.length;
    el('journal-clear-intraday').disabled=!journal.some(row=>row.mode==='mis' && row.proceeds==null);
    present('journal-entries',{rows:journal.slice().reverse(),onSettle:row=>{
      const date=istDate();
      if(date<row.date){el('journal-status').textContent='Settlement cannot precede the recorded exit.';return;}
      row.settledOn=date;
      saveJournal('Paper sale proceeds marked settled.');
      size();
    }});
  }
  listen(el('journal-clear-intraday'),'click',()=>{
    if(!window.confirm('Clear manually logged intraday fills from this device?')) return;
    journal=journal.filter(row=>row.mode!=='mis' || row.proceeds!=null);
    saveJournal('Intraday fills cleared.');
    size();
  });
  listen(el('journal-form'),'submit',event=>{
    event.preventDefault();
    const symbol=tickerQuery(el('journal-symbol').value);
    const mode=el('journal-mode').value;
    const shares=Number(el('journal-shares').value);
    const entry=Number(el('journal-entry').value);
    const exit=Number(el('journal-exit').value);
    const stop=Number(el('journal-stop').value);
    const dp=Number(el('dp').value);
    if(!companyNames.has(symbol)||!Number.isSafeInteger(shares)||shares<=0||
       ![entry,exit,stop,dp].every(Number.isFinite)||stop<=0||entry<=stop||exit<=0||dp<0){
      el('journal-status').textContent='Use a listed ticker, positive whole shares and a stop below entry.';return;
    }
    const entryFee=cashFee(entry*shares,'buy',mode,dp,0);
    const pnl=(exit-entry)*shares-entryFee-cashFee(exit*shares,'sell',mode,dp,0);
    const risk=(entry-stop)*shares+entryFee+cashFee(stop*shares,'sell',mode,dp,0);
    const plannedEntry=el('journal-planned-entry').valueAsNumber || null;
    const plannedExit=el('journal-planned-exit').valueAsNumber || null;
    if(journal.length>=5000){el('journal-status').textContent='The journal holds up to 5,000 fills.';return;}
    const date=istDate();
    const matchingPlan=selected?.ticker===symbol?selected:null;
    const modeledPnl=plannedEntry>stop && plannedExit!=null?
      (plannedExit-plannedEntry)*shares-cashFee(plannedEntry*shares,'buy',mode,dp,0)-
      cashFee(plannedExit*shares,'sell',mode,dp,0):null;
    journal.push({date,symbol,mode,shares,entry,exit,pnl,r:pnl/risk,plannedEntry,plannedExit,stop,
      modeledPnl,adherence:el('journal-adherence').value,setup:matchingPlan?.setup,regime:matchingPlan?.regime});
    saveJournal('Paper fill saved on this device.');
    el('journal-form').reset();
  });
  function downloadJournal(content,type,extension){
    const link=document.createElement('a');
    const url=URL.createObjectURL(new Blob([content],{type}));
    link.href=url;
    link.download='swing-desk-journal.'+extension;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  el('journal-export').onclick=()=>downloadJournal(JSON.stringify({version:2,journal,tracked},null,2),'application/json','json');
  el('journal-csv').onclick=()=>downloadJournal(journalCsv(journal),'text/csv;charset=utf-8','csv');
  el('journal-file').onchange=()=>{el('journal-restore').disabled=!el('journal-file').files.length;};
  el('journal-restore').onclick=async()=>{
    const input=el('journal-file');
    const file=input.files[0];
    if(!file) return;
    el('journal-restore').disabled=true;
    input.disabled=true;
    try{
      if(file.size>2_000_000) throw new Error('Journal backup exceeds 2 MB.');
      const restored=normalizePaperBackup(JSON.parse(await file.text()));
      if(!restored.tracked && journal.some(row=>row.proceeds!=null)){
        throw new Error('Use a full paper account backup when the cash ledger contains exit fills.');
      }
      journal=restored.journal;
      if(restored.tracked) tracked=restored.tracked;
      saveJournal(restored.tracked?'Paper positions and journal restored.':'Journal restored from backup.');
      size();
      input.value='';
    }catch(error){
      el('journal-status').textContent='Backup could not be restored. '+error.message;
    }finally{
      input.disabled=false;
      el('journal-restore').disabled=!input.files.length;
    }
  };
  listen(el('reset-paper-account'),'click',()=>{
    if(!window.confirm('Reset the paper account on this device? Open positions and journal fills will be cleared.')) return;
    try {
      localStorage.setItem(paperStorage,JSON.stringify({tracked:{},journal:[]}));
    } catch {
      el('book-status').textContent='The paper account could not be reset because browser storage is unavailable.';
      return;
    }
    tracked={};
    journal=[];
    displayJournal();
    size();
    el('book-status').textContent='Paper account reset on this device.';
  });
  displayJournal();
  heat();

  render();
  return () => {
    lifecycle.abort();
    clearInterval(interval1);
    clearInterval(interval2);
    pendingBars?.abort();
  };
}
