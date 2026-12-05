const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parseIntraday,replaySession}=require('./intraday.js');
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
