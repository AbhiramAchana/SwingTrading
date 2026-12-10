'use strict';

// Editable estimates follow the published Zerodha NSE equity schedule.
function cashFee(value, side, mode, dp = 20, slippage = .0005) {
  const delivery=mode==='delivery';
  const brokerage = delivery ? 0 : Math.min(20,value*.0003);
  const exchange = value*.0000307;
  const sebi = value*.000001;
  const stt = delivery ? value*.001 : side==='sell' ? value*.00025 : 0;
  const stamp = side==='buy' ? value*(delivery?.00015:.00003) : 0;
  return brokerage+exchange+sebi+(brokerage+exchange+sebi)*.18+stt+stamp+
    (delivery && side==='sell'?dp:0)+value*slippage;
}

function focusSizing(fill,stop,settings,mode) {
  const capital=settings.capital;
  const riskBudget=capital*settings.riskRate;
  const holdingCap=capital*settings.allocation;
  const slippage=settings.slippage;
  const fees=(price,count)=>cashFee(fill*count,'buy',mode,settings.dp,slippage)+cashFee(price*count,'sell',mode,settings.dp,slippage);
  let low=0,high=Math.floor(holdingCap/fill);
  while(low<high){
    const mid=Math.ceil((low+high)/2);
    const risk=(fill-stop)*mid+fees(stop,mid);
    const cash=fill*mid+cashFee(fill*mid,'buy',mode,settings.dp,slippage);
    if(risk<=riskBudget && cash<=holdingCap) low=mid;
    else high=mid-1;
  }
  const grossRisk=(fill-stop)*low;
  const cost=low?fees(stop,low):0;
  return {shares:low,riskBudget,positionValue:fill*low,stopRisk:grossRisk+cost,
    fees:cost,feeHeavy:low>0 && cost>grossRisk*.1};
}

function vwapThrough(session, minute) {
  let traded=0, volume=0;
  for(let m=555;m<=minute;m+=5){
    const bar=session?.bars.get(m);
    if(!bar) return null;
    traded+=(bar.high+bar.low+bar.close)/3*bar.volume;
    volume+=bar.volume;
  }
  return volume?traded/volume:null;
}

function sameSlotRvol(session, minute, history) {
  const previous=history.filter(row=>row.symbol===session.symbol && row.date<session.date)
    .sort((a,b)=>b.date.localeCompare(a.date)).slice(0,20);
  const volume=previous.map(row=>row.bars.get(minute)?.volume).filter(value=>value!=null);
  if(volume.length<15) return null;
  const mean=volume.reduce((sum,value)=>sum+value,0)/volume.length;
  return mean>0?session.bars.get(minute).volume/mean:null;
}

function replayFocus(session,plan,history,benchmark,settings) {
  const result={symbol:plan.ticker,date:session?.date,status:'Waiting for next session'};
  if(!session) return result;
  if(plan.flags?.length) return {...result,status:'Skipped: known event or surveillance flag'};
  const mode=settings.hold?'delivery':'mis';
  const opening=[555,560,565].map(minute=>session.bars.get(minute));
  if(opening.some(bar=>!bar)) return {...result,status:'Opening range incomplete'};
  const rangeHigh=Math.max(plan.trigger,...opening.map(bar=>bar.high));
  const maxChase=plan.max_chase;
  const rangeLow=Math.min(...opening.map(bar=>bar.low));
  const pullback=rangeHigh>maxChase;
  const trigger=pullback?plan.trigger:rangeHigh;
  Object.assign(result,{trigger,maxChase,entrySetup:pullback?'VWAP pullback':'Opening-range breakout',
    status:pullback?'Too extended: watching for a VWAP pullback':'Waiting for confirmation'});
  let confirmed,fill;
  const latest=Math.max(...session.bars.keys());
  for(let minute=570;minute<=Math.min(latest,920);minute+=5){
    const bar=session.bars.get(minute);
    if(!bar) return {...result,status:'Incomplete five-minute data'};
    if(confirmed && fill==null){
      fill=bar.open;
      const structureLow=pullback ? (settings.hold ? Math.min(confirmed.low,plan.stop) : confirmed.low)
        : Math.min(rangeLow,confirmed.low,plan.stop);
      const stop=structureLow-.15*plan.atr;
      if(fill<trigger){
        fill=undefined;
        confirmed=undefined;
        result.status='Waiting for fresh confirmation after a fill below trigger';
      } else {
        if(fill>maxChase || stop<=0 || fill<=stop){
          return {...result,fill,stop,status:'Skipped · fill outside planned range'};
        }
        const unitRisk=fill-stop;
        const target=Math.min(fill+1.5*unitRisk,plan.resistance??Infinity);
        if((target-fill)/unitRisk<1.25) return {...result,fill,stop,target,status:'Skipped · insufficient room'};
        const sizing=focusSizing(fill,stop,settings,mode);
        Object.assign(result,sizing,{fill,stop,target,entryMinute:minute,target2:fill+2.5*unitRisk});
        if(!result.shares) return {...result,status:'Skipped · risk or cash limit'};
        if(result.feeHeavy) return {...result,shares:0,status:'Skipped · fees exceed 10% of gross stop risk'};
        result.status='Active in supplied bars';
      }
    }
    if(fill!=null){
      let exit, reason;
      const priorVwap=settings.hold && minute>result.entryMinute?vwapThrough(session,minute-5):null;
      if(bar.open<=result.stop) {exit=bar.open;reason='Gap through stop';}
      else if(settings.hold && priorVwap!=null && session.bars.get(minute-5).close<priorVwap) {exit=bar.open;reason='VWAP exit';}
      else if(minute===920){
        const previous=session.bars.get(915);
        const vwap=vwapThrough(session,915);
        if(settings.hold && ["Pullback","Tight consolidation"].includes(plan.setup) &&
           vwap!=null && previous.close>plan.trigger && previous.close>vwap){
          return {...result,status:'Carry qualified · daily follow-up pending',markedPrice:bar.open,carryTrail:'ema20'};
        }
        exit=bar.open;reason='15:20 exit';
      } else if(bar.low<=result.stop) {exit=result.stop;reason='Stop';}
      else if(!settings.hold && bar.high>=result.target) {exit=result.target;reason='Intraday target';}
      if(exit!=null){
        const pnl=(exit-fill)*result.shares-cashFee(fill*result.shares,'buy',mode,settings.dp,settings.slippage)-
          cashFee(exit*result.shares,'sell',mode,settings.dp,settings.slippage);
        return {...result,status:reason,exit,exitMinute:minute,pnl,r:pnl/result.stopRisk};
      }
      continue;
    }
    const closeMinute=minute+5;
    if(minute>885){ result.status='Entry windows expired';continue; }
    if(pullback && closeMinute>690){ result.status='VWAP pullback window expired';continue; }
    if(!((minute>=570 && closeMinute<=690)||(minute>=810 && closeMinute<=885)) || bar.close<=trigger) continue;
    if(pullback && (bar.low>maxChase || bar.close<=bar.open || bar.close<=session.bars.get(minute-5).close)) continue;
    if(bar.close>maxChase){result.status='Too extended · waiting for valid close';continue;}
    const relative=sameSlotRvol(session,minute,history);
    const marketVwap=vwapThrough(benchmark,minute);
    const stockVwap=vwapThrough(session,minute);
    if(relative==null || marketVwap==null || stockVwap==null){
      result.status='Waiting · missing VWAP or 15 prior RVOL slots';
      continue;
    }
    const closingRange=bar.high>bar.low?(bar.close-bar.low)/(bar.high-bar.low):0;
    if(relative<1.8 || closingRange<.65 || bar.close<=stockVwap || benchmark.bars.get(minute).close<=marketVwap){
      result.status='Waiting · breakout filters not met';continue;
    }
    confirmed=bar;
    Object.assign(result,{confirmation:closeMinute,rvol:relative,status:'Confirmed · next open pending'});
  }
  return result;
}

// Later daily bars are supplied in chronological exchange-session order.
function settleCarry(trade, dailyBars, settings) {
  if(trade.markedPrice==null || !trade.shares) return trade;
  const uncapped=trade.carryTrail==='ema20';
  const alpha=2/(uncapped?21:11);
  const size=trade.shares;
  const fee=(price,shares,side)=>cashFee(price*shares,side,'delivery',settings.dp,settings.slippage);
  const buyCost=trade.fill*size+fee(trade.fill,size,'buy');
  let shares=size, remainingCost=0, stop=trade.stop, partial=false;
  let ema=null, count=0, trailNext=false, armed=false;
  for(const bar of dailyBars){
    if(bar.date<=trade.date){
      ema=ema==null?bar.close:ema+(bar.close-ema)*alpha;
      continue;
    }
    count+=1;
    let exit, reason, soldToday=false;
    if(trailNext || bar.open<=stop){exit=bar.open;reason=trailNext?(uncapped?'EMA20 trail':'EMA10 trail'):'Daily gap stop';}
    else if(bar.low<=stop){exit=stop;reason='Daily stop';}
    else if(!uncapped && !partial && shares>=2 && bar.high>=trade.target){
      const sold=Math.floor(shares/2);
      remainingCost+=trade.target*sold-fee(trade.target,sold,'sell');
      shares-=sold;
      partial=true; soldToday=true;
      stop=trade.fill;
    }
    if(exit==null && count>=(uncapped && armed?60:10)){exit=bar.close;reason='Swing time exit';}
    if(exit!=null){
      // DP charge applies once per ISIN per day in this estimate.
      const previousSaleToday=soldToday;
      const proceeds=remainingCost+exit*shares-fee(exit,shares,'sell')+(previousSaleToday?settings.dp:0);
      const pnl=proceeds-buyCost;
      return {...trade,status:reason,exit,exitDate:bar.date,pnl,r:pnl/trade.stopRisk};
    }
    ema=ema==null?bar.close:ema+(bar.close-ema)*alpha;
    if(uncapped && !armed && bar.close>=trade.fill+1.25*(trade.fill-trade.stop)){
      const proportionalSellFee=fee(1,1,'sell')-settings.dp;
      stop=(buyCost+settings.dp)/(shares*(1-proportionalSellFee));
      armed=true;
    }
    if((partial || armed) && bar.close<ema) trailNext=true;
  }
  return {...trade,status:'Carry open · later daily bars required'};
}

export { cashFee,focusSizing,vwapThrough,sameSlotRvol,replayFocus,settleCarry };
