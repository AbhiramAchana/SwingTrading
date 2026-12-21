const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parseIntraday,replaySession}=require('./intraday.mjs');
const header='symbol,timestamp,open,high,low,close,volume';
const line=(minute,prices)=>'TEST,2026-12-04T'+minute+':00+05:30,'+prices;
const range=[line('09:15','100,101,99,100,100'),line('09:20','100,102,100,101,100'),line('09:25','101,102,100,101,100')];
const confirmed=line('09:30','101,103,101,103,150');
const rules={capital:10000,positionCap:5000,risk:100,reward:2,volumeMultiple:1.2,rate:0,flat:0};
const read=(rows,now=Infinity)=>parseIntraday([header,...rows].join('\n'),now)[0];

test('a completed breakout enters at the next open and sizes against the midpoint stop',()=>{
 const result=replaySession(read([...range,confirmed,line('09:35','102.25,106,102,104,110')]),rules);
 assert.equal(result.confirmation,575);
 assert.equal(result.fill,102.25);
 assert.equal(result.stop,100.5);
 assert.equal(result.status,'Target');
 assert.equal(result.r,2);
});

test('a fill below trigger can re-confirm and enter at a later open',()=>{
 const result=replaySession(read([...range,confirmed,line('09:35','101.95,103,101,103,150'),
  line('09:40','102.25,106,102,104,110')]),rules);
 assert.equal(result.confirmation,580);
 assert.equal(result.entryMinute,580);
 assert.equal(result.status,'Target');
});

test('gap chase and missing bars block the scenario',()=>{
 assert.match(replaySession(read([...range,confirmed,line('09:35','104,105,103,104,110')]),rules).status,/outside entry/);
 assert.equal(replaySession(read([...range,confirmed,line('09:40','102.25,106,102,104,110')]),rules).incomplete,true);
});

test('the stop takes precedence over the target on an ambiguous bar',()=>{
 const result=replaySession(read([...range,confirmed,line('09:35','102.25,107,99,103,110')]),rules);
 assert.equal(result.status,'Stop');
 assert.equal(result.r,-1);
});

test('future and unfinished bars cannot trigger an entry',()=>{
 const result=replaySession(read([...range,confirmed],Date.parse('2026-12-04T09:34:59+05:30')),rules);
 assert.equal(result.status,'Waiting for a confirmed breakout');
});

test('non-IST and duplicate timestamps are rejected',()=>{
 assert.throws(()=>read([...range,range[0]]),/Duplicate/);
 assert.throws(()=>read([...range,'TEST,2026-12-04T09:30:00Z,101,103,101,103,150']),/Invalid bar/);
});

test('market API rejects unsafe ticker inputs without an upstream call',async()=>{
 const {loadIntraday}=await import('./api/intraday.mjs');
 const result=await loadIntraday(new Request('http://localhost/api/intraday?symbol=../../other'),()=>{
  throw new Error('Unexpected upstream request');
 });
 assert.equal(result.status,400);
});

test('market API retries the alternate feed and returns completed IST CSV bars',async()=>{
 const {loadIntraday}=await import('./api/intraday.mjs');
 const epochs=['09:10','09:15'].map(t=>Date.parse('2026-12-04T'+t+':00+05:30')/1000);
 const chart={chart:{result:[{meta:{symbol:'TEST.NS',exchangeTimezoneName:'Asia/Kolkata',dataGranularity:'5m'},
  timestamp:epochs,indicators:{quote:[{open:[100,100],high:[101,101],low:[99,99],close:[100,100],volume:[100,100]}]}}]}};
 const hosts=[];
 const result=await loadIntraday(new Request('http://localhost/api/intraday?symbol=test.ns'),async url=>{
  hosts.push(new URL(url).hostname);
  return hosts.length===1?new Response('',{status:429}):Response.json(chart);
 });
 assert.deepEqual(hosts,['query1.finance.yahoo.com','query2.finance.yahoo.com']);
 assert.equal(result.status,200);
 assert.equal(result.headers.get('x-market-data-source'),'Yahoo Finance');
 const rows=parseIntraday(await result.text(),Infinity);
 assert.equal(rows[0].bars.size,1);
 assert.ok(rows[0].bars.has(555));
});

test('Dhan mode normalizes completed NSE candles and never falls back to Yahoo',async()=>{
  const {loadIntraday}=await import('./api/intraday.mjs');
  const now=Date.parse('2026-12-04T09:23:00+05:30');
  const epoch=Date.parse('2026-12-04T09:15:00+05:30')/1000;
  const cfg={INTRADAY_PROVIDER:'dhan',DHAN_ACCESS_TOKEN:'fixture',DHAN_NSE_SECURITY_IDS:'{"NIFTYBEES":"123"}'};
  const req=new Request('http://localhost/api/intraday?symbol=NIFTYBEES&history=rvol');
  let calls=0;
  const response=await loadIntraday(req,async(url,options)=>{
    calls++;
    assert.equal(url,'https://api.dhan.co/v2/charts/intraday');
    assert.equal(JSON.parse(options.body).securityId,'123');
    assert.equal(JSON.parse(options.body).interval,5);
    return Response.json({timestamp:[epoch,epoch+300],open:[100,100],high:[101,101],low:[99,99],close:[100,100],volume:[42,42]});
  },cfg,now);
  assert.equal(calls,1);
  assert.equal(response.headers.get('x-market-data-source'),'DhanHQ');
  assert.equal((await response.text()).split('\n').length,2);
  const failed=await loadIntraday(req,async()=>{calls++;return new Response(null,{status:401});},cfg,now);
  assert.equal(failed.status,503);
  assert.equal(calls,2);
  const unconfigured=await loadIntraday(req,async()=>{throw new Error('Unexpected call');},{INTRADAY_PROVIDER:'dhan'},now);
  assert.equal(unconfigured.status,503);
});

test('Breeze uses the configured cash stock code and splits RVOL history within the candle cap',async()=>{
  const {loadIntraday}=await import('./api/intraday.mjs');
  const now=Date.parse('2026-12-04T09:23:00+05:30');
  const cfg={INTRADAY_PROVIDER:'breeze',BREEZE_API_KEY:'test',BREEZE_SESSION_TOKEN:'fixture',
    BREEZE_NSE_STOCK_CODES:'{"NIFTYBEES":"FIXTURE"}'};
  const req=new Request('http://localhost/api/intraday?symbol=NIFTYBEES&history=rvol');
  let calls=0;
  const ranges=[];
  const response=await loadIntraday(req,async(url,options)=>{
    calls++;
    const request=new URL(url);
    assert.equal(request.origin,'https://breezeapi.icicidirect.com');
    assert.equal(request.searchParams.get('stock_code'),'FIXTURE');
    assert.equal(request.searchParams.get('interval'),'5minute');
    assert.equal(options.redirect,'error');
    ranges.push([request.searchParams.get('from_date'),request.searchParams.get('to_date')]);
    const bar={datetime:'2026-12-04 09:15:00',stock_code:'FIXTURE',exchange_code:'NSE',
      open:'100',high:'101',low:'99',close:'100',volume:'42'};
    return Response.json({Status:200,Success:[bar,{...bar,datetime:'2026-12-04 09:20:00'},{...bar,stock_code:'WRONG'}]});
  },cfg,now);
  assert.equal(calls,3);
  assert.deepEqual(ranges,[
    ['2026-10-30 09:23:00','2026-11-11 09:22:59'],
    ['2026-11-11 09:23:00','2026-11-23 09:22:59'],
    ['2026-11-23 09:23:00','2026-12-04 09:23:00'],
  ]);
  assert.equal(response.headers.get('X-Market-Data-Source'),'ICICI Direct Breeze');
  assert.equal((await response.text()).split('\n').length,2);
});
