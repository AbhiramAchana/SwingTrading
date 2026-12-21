'use strict';

import {readFile,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import * as intraday from './intraday.mjs';
import * as focus from './focus.mjs';

const [intradayDirectory, planFile, dailyFile, output='dev-preview/focus-research.json']=process.argv.slice(2);
if(!intradayDirectory||!planFile||!dailyFile) {
  console.error('Usage: node focus_research.mjs FIVE_MIN_CSV_DIR DATED_PLANS.json DAILY_BARS.json [REPORT.json]');
  process.exitCode=2;
} else {
  const planData=JSON.parse(await readFile(planFile,'utf8'));
  const plans=Array.isArray(planData)?planData:planData.replay_plans;
  const daily=JSON.parse(await readFile(dailyFile,'utf8'));
  const series=new Map();
  for(const name of (await readdir(intradayDirectory)).filter(name=>name.toLowerCase().endsWith('.csv'))){
    for(const session of intraday.parseIntraday(await readFile(join(intradayDirectory,name),'utf8'))){
      if(!series.has(session.symbol)) series.set(session.symbol,new Map());
      const symbol=series.get(session.symbol);
      if(symbol.has(session.date)) throw Error('Duplicate symbol/session across input files: '+session.symbol+' '+session.date);
      symbol.set(session.date,session);
    }
  }
  const benchmark=series.get('NIFTYBEES');
  if(!benchmark?.size||!Array.isArray(plans)||!plans.length) throw Error('Dated plans and NIFTYBEES five-minute bars are required.');
  const marketDates=[...benchmark.keys()].sort();
  const exchangeDates=Array.isArray(daily.__sessions)?daily.__sessions:marketDates;
  const ordered=plans.slice().sort((a,b)=>a.session.localeCompare(b.session));
  const reports={};
  for(const hold of [false,true]){
    const settings={capital:100000,riskRate:.005,allocation:.2,dp:20,slippage:.0005,hold};
    const candidates=[];
    const coverage={planned:0,missing:0,signals:0,completed:0,excludedForCapital:0,blockedByFees:0,blockedByFlags:0,unresolved:0,zeroVolumeFills:0,statuses:{}};
    for(const plan of ordered){
      if(!['Risk-on','Choppy'].includes(plan.regime)||plan.quality!=='Plan ready') continue;
      coverage.planned++;
      const asofIndex=exchangeDates.indexOf(plan.session);
      if(asofIndex<0||asofIndex+1>=exchangeDates.length){coverage.missing++;continue;}
      const date=exchangeDates[asofIndex+1];
      const byDate=series.get(plan.ticker);
      if(!byDate?.has(date)||!benchmark.has(date)){coverage.missing++;continue;}
      const outcome=focus.replayFocus(byDate.get(date),plan,[...byDate.values()],benchmark.get(date),settings);
      if(outcome.feeHeavy) coverage.blockedByFees++;
      if(plan.flags?.length) coverage.blockedByFlags++;
      coverage.statuses[outcome.status]=(coverage.statuses[outcome.status]||0)+1;
      if(!outcome.shares) continue;
      coverage.signals++;
      const zeroVolume=[outcome.entryMinute,outcome.exitMinute].some(minute=>byDate.get(date).bars.get(minute)?.volume===0);
      let resolved=outcome;
      if(zeroVolume){
        coverage.zeroVolumeFills++;
        resolved={...outcome,pnl:null,r:null,status:'Unresolved · zero-volume execution'};
      }else if(hold && outcome.markedPrice!=null){
        let bars=daily[plan.ticker]||[];
        const breaks=daily.__basisBreaks?.[plan.ticker];
        if(Array.isArray(breaks)){
          const prior=breaks.filter(day=>day<=date).at(-1);
          const later=breaks.find(day=>day>date);
          bars=bars.filter(bar=>(!prior||bar.date>=prior)&&(!later||bar.date<later));
          if(bars.filter(bar=>bar.date<=date).length<60){
            resolved={...outcome,status:'Unresolved · insufficient continuous daily EMA20 history'};
            bars=[];
          }
        }
        if(bars.length)resolved=focus.settleCarry(outcome,bars,settings);
      }
      if(!Number.isFinite(resolved.pnl))coverage.unresolved++;
      candidates.push({...resolved,industry:plan.industry||''});
    }
    candidates.sort((a,b)=>a.date.localeCompare(b.date)||a.entryMinute-b.entryMinute);
    let cash=settings.capital,peak=cash,drawdown=0;
    const closed=[],open=[],curve=[];
    function settle(date,minute) {
      for (const trade of [...open].sort((a,b)=>a.exitDateKey.localeCompare(b.exitDateKey)||a.exitTime-b.exitTime)) {
        if(trade.pnl==null||trade.exitDateKey>date||(trade.exitDateKey===date&&trade.exitTime>=minute)) continue;
        cash+=trade.reserved+trade.pnl;
        closed.push(trade);
        open.splice(open.indexOf(trade),1);
        const equity=cash+open.reduce((sum,row)=>sum+row.reserved,0);
        peak=Math.max(peak,equity);drawdown=Math.max(drawdown,1-equity/peak);
        curve.push([trade.exitDateKey,equity]);
      }
    }
    for(const trade of candidates){
      settle(trade.date,trade.entryMinute);
      const reserved=trade.positionValue+focus.cashFee(trade.positionValue,'buy',hold?'delivery':'mis',settings.dp,settings.slippage);
      const equity=cash+open.reduce((sum,row)=>sum+row.reserved,0);
      const openRisk=open.reduce((sum,row)=>sum+row.stopRisk,0);
      if(reserved>cash||open.length>=6||openRisk+trade.stopRisk>equity*.03||
          open.some(row=>row.symbol===trade.symbol)||
          (trade.industry&&open.filter(row=>row.industry===trade.industry).length>=2)){
        coverage.excludedForCapital++;continue;
      }
      cash-=reserved;
      open.push({...trade,reserved,exitDateKey:trade.exitDate||trade.date,
        exitTime:trade.exitDate?925:trade.exitMinute??Infinity});
    }
    settle('9999-12-31',Infinity);
    coverage.completed=closed.length;
    const wins=closed.filter(row=>row.pnl>0);
    const gain=wins.reduce((sum,row)=>sum+row.pnl,0);
    const loss=-closed.filter(row=>row.pnl<0).reduce((sum,row)=>sum+row.pnl,0);
    reports[hold?'hybrid':'intraday']={coverage,open:open.length,winRate:closed.length?wins.length/closed.length:null,
      expectancyR:closed.length?closed.reduce((sum,row)=>sum+row.r,0)/closed.length:null,
      profitFactor:loss?gain/loss:null,realizedEquityCurve:curve,realizedDrawdown:drawdown,trades:closed};
  }
  await writeFile(output,JSON.stringify({note:'Realized equity only. Open positions held at cost. Requires point-in-time plans and later daily bars for carry.',marketCoverage:{firstSession:marketDates[0],lastSession:marketDates.at(-1),sessions:marketDates.length},reports},null,2));
  console.log(output);
}
