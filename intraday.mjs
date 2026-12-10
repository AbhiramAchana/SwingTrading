'use strict';

const NSE_OPEN = 555;
const NSE_CLOSE = 930;
const BAR_MINUTES = 5;
const FLAT_BY = 920;
const LAST_CONFIRMATION = 840;
const IST_OFFSET = '+05:30';

function parseIntraday(csv, now = Date.now()) {
  const lines = csv.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  if (lines.shift()?.trim().toLowerCase() !== 'symbol,timestamp,open,high,low,close,volume') {
    throw new Error('Use CSV columns symbol,timestamp,open,high,low,close,volume.');
  }
  if (!lines.length || lines.length > 200000) throw new Error('Supply 1–200,000 five-minute bars.');
  const sessions = new Map();
  for (const [index,line] of lines.entries()) {
    const fields = line.split(',').map(value => value.trim());
    const [symbol, timestamp, ...numberStrings] = fields;
    const clock = /^(\d{4}-\d\d-\d\d)[T ](\d\d):(\d\d)(?::00)?(?:\+05:30)?$/.exec(timestamp);
    const [open,high,low,close,volume] = numberStrings.map(Number);
    if (fields.length !== 7 || !/^[A-Z0-9][A-Z0-9&_-]{0,24}$/.test(symbol) ||
        !clock || numberStrings.some(value => !value) ||
        ![open,high,low,close,volume].every(Number.isFinite) ||
        low <= 0 || low > Math.min(open,close) || high < Math.max(open,close) || volume < 0) {
      throw new Error('Invalid bar on CSV row '+(index+2)+'.');
    }
    const [,date,hh,mm] = clock;
    const minute = Number(hh)*60+Number(mm);
    const start = Date.parse(date+'T'+hh+':'+mm+':00'+IST_OFFSET);
    if (!Number.isFinite(start) || new Date(date+'T00:00:00Z').toISOString().slice(0,10) !== date ||
        Number(mm) >= 60 || minute < NSE_OPEN || minute+BAR_MINUTES > NSE_CLOSE ||
        (minute-NSE_OPEN)%BAR_MINUTES) throw new Error('Invalid NSE five-minute bar time on row '+(index+2)+'.');
    if (start+BAR_MINUTES*60000 > now) continue;
    const key = symbol+' '+date;
    if (!sessions.has(key)) sessions.set(key,{symbol,date,bars:new Map()});
    const bars = sessions.get(key).bars;
    if (bars.has(minute)) throw new Error('Duplicate bar for '+key+' at '+hh+':'+mm+'.');
    bars.set(minute,{minute,open,high,low,close,volume});
  }
  return [...sessions.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.symbol.localeCompare(b.symbol));
}

function replaySession(session, settings) {
  const opening = [NSE_OPEN,NSE_OPEN+5,NSE_OPEN+10].map(t=>session.bars.get(t));
  const result = {symbol:session.symbol,date:session.date,status:'Opening range incomplete'};
  if (opening.some(bar=>!bar)) return result;
  const trigger = Math.max(...opening.map(bar=>bar.high));
  const rangeLow = Math.min(...opening.map(bar=>bar.low));
  const stop = (trigger+rangeLow)/2;
  const averageVolume = opening.reduce((total,bar)=>total+bar.volume,0)/opening.length;
  Object.assign(result,{trigger,stop,status:'Waiting for a confirmed breakout'});
  let confirmation, fill, target, shares, stopRisk, exit;
  const latest = Math.max(...session.bars.keys());
  for (let t=NSE_OPEN+15;t<=Math.min(latest,FLAT_BY);t+=BAR_MINUTES) {
    const bar = session.bars.get(t);
    if (!bar) return {...result,status:'Incomplete data before decision', incomplete:true};
    if (fill == null && confirmation != null) {
      fill = bar.open;
      const risk = fill-stop;
      const maxChase = trigger + (trigger-stop)*.35;
      if (fill < trigger) {
        confirmation=undefined;
        fill=undefined;
        delete result.confirmation;
        result.status='Waiting for fresh confirmation after a fill below trigger';
      } else {
        if (fill > maxChase || risk <= 0) return {...result,status:'Skipped · fill outside entry range', fill};
        target = fill+settings.reward*risk;
        const lossPerShare = risk+(fill+stop)*settings.rate/2;
        const cap = Math.min(settings.capital,settings.positionCap);
        shares = Math.max(0,Math.floor(Math.min((settings.risk-settings.flat)/lossPerShare,cap/(fill*(1+settings.rate/2)))));
        if (!shares) return {...result,status:'Skipped · risk or cash cap',fill,target,shares};
        stopRisk = shares*lossPerShare+settings.flat;
        Object.assign(result,{confirmation, entryMinute:t,fill,target,shares,stopRisk});
      }
    }
    if (fill != null) {
      if (bar.open <= stop) exit = {price:bar.open,reason:'Gap through stop'};
      else if (t === FLAT_BY) exit = {price:bar.open,reason:'Flat by 15:20'};
      else if (bar.low <= stop) exit = {price:stop,reason:'Stop'};
      else if (bar.high >= target) exit = {price:target,reason:'Target'};
      if (exit) {
        const pnl = shares*(exit.price-fill-(exit.price+fill)*settings.rate/2)-settings.flat;
        return {...result,status:exit.reason,exit:exit.price,exitMinute:t,pnl,r:pnl/stopRisk};
      }
    } else if (t+BAR_MINUTES <= LAST_CONFIRMATION && bar.close > trigger &&
        (settings.volumeMultiple === 0 || (averageVolume > 0 && bar.volume >= averageVolume*settings.volumeMultiple))) {
      confirmation = t+BAR_MINUTES;
      Object.assign(result,{confirmation,status:'Confirmed · awaiting next bar'});
    } else if (t+BAR_MINUTES >= LAST_CONFIRMATION) {
      return {...result,status:'Entry window expired'};
    }
  }
  if (fill != null) result.status = 'Open in supplied bars';
  return result;
}

function labelMinute(value) {
  if (value == null) return '—';
  return String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
}

export { parseIntraday,replaySession,labelMinute };
