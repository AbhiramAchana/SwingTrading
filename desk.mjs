'use strict';

function drawDeskChart(container, label, bars, overlays, levels) {
  if (!bars.length) {
    container.textContent = 'Chart data unavailable for this snapshot.';
    return;
  }
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 720 235');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  function shape(tag, attributes, content) {
    const node = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    if (content != null) node.textContent = content;
    svg.append(node);
    return node;
  }
  const prices = bars.flatMap(bar => [bar.high, bar.low]).concat(
    overlays.flatMap(line => line.values), levels.map(line => line.value)
  ).filter(Number.isFinite);
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const range = high - low || 1;
  const step = 640 / bars.length;
  const x = index => 10 + (index + .5) * step;
  const y = price => 165 - 150 * (price - low) / range;
  const volume = Math.max(1, ...bars.map(bar => bar.volume || 0));
  const legend = document.createElement('p');
  legend.className = 'chart-legend';
  const mark = (name, color) => {
    const key = document.createElement('span');
    key.style.color = color;
    key.textContent = name;
    legend.append(key);
  };
  for (let i = 0; i <= 4; i++) {
    const price = low + range * i / 4;
    const top = y(price);
    shape('line', {x1:10,x2:650,y1:top,y2:top,stroke:'currentColor',opacity:.15});
    shape('text',{x:655,y:top+4,fill:'currentColor','font-size':11},price.toFixed(2));
  }
  const maxRvol=Math.max(1.8,...bars.map(bar=>bar.rvol??0));
  if(bars.some(bar=>bar.rvol!=null)) mark('Same-slot RVOL (purple, reference 1.8×)','#d9a4ff');
  bars.forEach((bar, index) => {
    const color = bar.close >= bar.open ? '#36b987' : '#ee746e';
    const left = x(index) - step * .3;
    const body = shape('rect',{x:left,y:Math.min(y(bar.open),y(bar.close)),
      width:step*.6,height:Math.max(1,Math.abs(y(bar.open)-y(bar.close))),fill:color});
    const tooltip = document.createElementNS(ns, 'title');
    tooltip.textContent = bar.label + ' · O ' + bar.open + ' · H ' + bar.high + ' · L ' + bar.low +
      ' · C ' + bar.close + ' · Volume ' + bar.volume + (bar.rvol == null ? '' : ' · RVOL '+bar.rvol.toFixed(2)+'×');
    body.append(tooltip);
    shape('line',{x1:x(index),x2:x(index),y1:y(bar.high),y2:y(bar.low),stroke:color});
    const height = 33 * (bar.volume || 0) / volume;
    shape('rect',{x:left,y:211-height,width:step*.3,height,fill:color,opacity:.65});
    if(bar.rvol!=null){
      const rvolHeight=33*bar.rvol/maxRvol;
      shape('rect',{x:left+step*.3,y:211-rvolHeight,width:step*.3,height:rvolHeight,fill:'#d9a4ff',opacity:.7});
    }
  });
  for (const line of overlays) {
    let path = '';
    let started = false;
    for (const [index, price] of line.values.entries()) {
      if (!Number.isFinite(price)) { started = false; continue; }
      path += (started ? 'L' : 'M') + x(index) + ' ' + y(price) + ' ';
      started = true;
    }
    if (path) {
      shape('path',{d:path,fill:'none',stroke:line.color,'stroke-width':1.4});
      mark(line.label,line.color);
    }
  }
  for (const level of levels.filter(item => Number.isFinite(item.value))) {
    shape('line',{x1:10,x2:650,y1:y(level.value),y2:y(level.value),
      stroke:level.color,'stroke-dasharray':'5 4'});
    mark(level.label+' '+level.value.toFixed(2),level.color);
  }
  shape('text',{x:10,y:229,fill:'currentColor','font-size':11},bars[0].label);
  shape('text',{x:650,y:229,fill:'currentColor','font-size':11,'text-anchor':'end'},bars.at(-1).label);
  container.replaceChildren(svg, legend);
}

function chartEma(bars, period) {
  const weight = 2 / (period + 1);
  return bars.map((_, index) => {
    const window = bars.slice(Math.max(0, index + 1 - 3*period), index + 1);
    if (window.length < period) return null;
    let value = window.slice(0, period).reduce((sum, bar) => sum + bar.close, 0) / period;
    for (const bar of window.slice(period)) value += (bar.close - value)*weight;
    return value;
  });
}

function normalizeJournal(payload) {
  const rows = Array.isArray(payload) ? payload : payload?.version === 1 ? payload.entries : null;
  if (!Array.isArray(rows) || rows.length > 5000) throw new Error('Use a journal backup with up to 5,000 fills.');
  return rows.map(row => {
    const {date,symbol,mode,shares,entry,exit,pnl,r,plannedEntry,plannedExit,stop,modeledPnl,adherence,setup,regime,proceeds,settledOn} = row || {};
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        typeof symbol !== 'string' || !/^[A-Z0-9][A-Z0-9&_-]{0,27}$/.test(symbol) ||
        !['mis','delivery'].includes(mode) || !Number.isSafeInteger(shares) || shares < 1 ||
        ![entry,exit,pnl,r].every(Number.isFinite) || entry <= 0 || exit <= 0 ||
        (proceeds!=null && !Number.isFinite(proceeds)) ||
        (settledOn!=null && (typeof settledOn!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(settledOn)||settledOn<date)) ||
        (modeledPnl!=null && !Number.isFinite(modeledPnl)) ||
        [adherence,setup,regime].some(value=>value!=null && (typeof value!=='string'||value.length>80)) ||
        [plannedEntry,plannedExit,stop].some(value => value != null && (!Number.isFinite(value) || value <= 0))) {
      throw new Error('The backup contains an invalid fill. Journal kept unchanged.');
    }
    return {date,symbol,mode,shares,entry,exit,pnl,r,plannedEntry:plannedEntry??null,plannedExit:plannedExit??null,
      stop:stop??null,modeledPnl:modeledPnl??null,adherence:adherence??'',setup:setup??'',regime:regime??'',proceeds:proceeds??null,settledOn:settledOn??null};
  });
}

function normalizePaperBackup(payload) {
  if (payload?.version !== 2) return {journal:normalizeJournal(payload)};
  const journal=normalizeJournal(payload.journal);
  if (!payload.tracked || Array.isArray(payload.tracked) || typeof payload.tracked!=='object') {
    throw new Error('Paper account backup has no position list.');
  }
  const tracked=Object.fromEntries(Object.entries(payload.tracked).map(([ticker,row])=>{
    const validPrice=value=>Number.isFinite(value)&&value>0;
    if (!/^[A-Z0-9][A-Z0-9&_-]{0,27}$/.test(ticker) || !row ||
        !Number.isSafeInteger(row.shares) || row.shares<1 || !Number.isFinite(row.risk) || row.risk<0 ||
        (row.entry!=null && (![row.entry,row.stop,row.target,row.target2].every(validPrice) || row.stop>=row.entry)) ||
        (row.confirmed && (!validPrice(row.entry)||!Number.isFinite(row.rate)||row.rate<0||row.rate>=1||
          !Number.isFinite(row.dp)||row.dp<0)) || (row.mark!=null&&!validPrice(row.mark))) {
      throw new Error('Paper account backup contains an invalid position.');
    }
    return [ticker,row];
  }));
  return {journal,tracked};
}

function journalCsv(rows) {
  const fields=['date','symbol','mode','shares','entry','exit','stop','pnl','r','plannedEntry','plannedExit','modeledPnl','adherence','setup','regime','proceeds','settledOn'];
  function quote(value) {
    if(value==null) return '';
    if(typeof value==='number') return String(value);
    const cleaned=/^[\s]*[=+@-]/.test(value)?"'"+value:value;
    return '"'+cleaned.replaceAll('"','""')+'"';
  }
  return [fields.join(','),...rows.map(row=>fields.map(key=>quote(row[key])).join(','))].join('\r\n')+'\r\n';
}

function closePaperShares(position, shares, exit, date, symbol, dpPaid=false) {
  if (!position.confirmed || !Number.isSafeInteger(shares) || shares < 1 || shares > position.shares ||
      !Number.isFinite(exit) || exit <= 0) throw new Error('Use whole shares within the open quantity and a positive exit price.');
  const {entry,stop,rate,dp,setup,regime}=position;
  const sellDp=dpPaid?0:dp;
  const pnl=shares*(exit-entry-(entry+exit)*rate/2)-sellDp;
  const initialRisk=shares*(entry-stop+(entry+stop)*rate/2)+sellDp;
  const remaining=position.shares-shares;
  return {
    position:remaining?{...position,shares:remaining,risk:remaining*(entry-stop+(entry+stop)*rate/2)+dp}:null,
    fill:{date,symbol,mode:'delivery',shares,entry,exit,stop,pnl,r:pnl/initialRisk,
      plannedEntry:entry,setup,regime,proceeds:shares*exit*(1-rate/2)-sellDp}
  };
}

function paperMark(position, market, session) {
  if (!position.confirmed) return null;
  const manual=Number.isFinite(position.mark);
  const basisDate=position.markDate || position.confirmedDate;
  if (market && session>basisDate && market[1]<=basisDate && Number.isFinite(market[0]) && market[0]>0) {
    return {price:market[0],date:session,source:'NSE close'};
  }
  return manual?{price:position.mark,date:position.markDate,source:'Manual mark'}:null;
}

function paperRisk(positions,journal,capital) {
  const confirmed=positions.filter(row=>row.confirmed);
  const used=confirmed.reduce((sum,row)=>sum+row.shares*row.entry*(1+row.rate/2),0);
  const fills=journal.filter(row=>row.proceeds!=null);
  let realized=0;
  let peak=0;
  let unsettled=0;
  for (const row of fills) {
    realized+=row.pnl;
    peak=Math.max(peak,realized);
    if (!row.settledOn) unsettled+=Math.max(0,row.proceeds);
  }
  const fullyMarked=confirmed.every(row=>Number.isFinite(row.mark));
  const openPnl=fullyMarked?confirmed.reduce((sum,row)=>
    sum+row.shares*(row.mark-row.entry-(row.mark+row.entry)*row.rate/2)-row.dp,0):null;
  const drawdown=capital>0?Math.max(0,(peak-realized-(openPnl??0))/(capital+peak)):null;
  return {fullyMarked,cash:Math.max(0,capital+realized-used-unsettled),unsettled,drawdown,
    scale:drawdown>=.08?0:drawdown>=.04?.5:1};
}

function sizePaperPlan({entry,stop,resistance,riskBudget,cash,liquidityCap,rate,dp}) {
  const lossPerShare=entry-stop+(entry+stop)*rate/2;
  const shares=Math.max(0,Math.floor(Math.min((riskBudget-dp)/lossPerShare,
    cash/(entry*(1+rate/2)),liquidityCap/entry)));
  const stopRisk=shares*lossPerShare+(shares?dp:0);
  const netRoom=shares && resistance!=null
    ? ((resistance-entry-(entry+resistance)*rate/2)*shares-dp)/stopRisk : null;
  return {shares,stopRisk,netRoom};
}

export { sizePaperPlan, chartEma, normalizeJournal, journalCsv, closePaperShares, normalizePaperBackup, paperRisk, paperMark, drawDeskChart };
