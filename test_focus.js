const {test}=require('node:test');
const assert=require('node:assert/strict');
const {cashFee,focusSizing,vwapThrough,sameSlotRvol,replayFocus,settleCarry}=require('./focus.mjs');
const rules={capital:100000,riskRate:.005,allocation:.2,dp:20,slippage:.0005,hold:true};
const bar=(open,high,low,close,volume=100)=>({open,high,low,close,volume});

test('delivery includes a sell-side DP charge and sizing respects cash and risk',()=>{
 assert.ok(cashFee(20000,'sell','delivery')>cashFee(20000,'buy','delivery'));
 const size=focusSizing(100,99,rules,'mis');
 assert.ok(size.positionValue<=20000 && size.stopRisk<=500);
 assert.ok(size.feeHeavy);
});

test('relative volume uses only the same slot from prior sessions',()=>{
 const session={date:'2026-12-04',symbol:'TEST',bars:new Map([[570,bar(100,103,100,103,200)]])};
 const previous=Array.from({length:15},(_,i)=>({date:'2026-11-'+String(i+1).padStart(2,'0'), symbol:'TEST',bars:new Map([[570,bar(100,101,99,100)]])}));
 assert.equal(sameSlotRvol(session,570,[...previous,session]),2);
 assert.equal(sameSlotRvol(session,570,previous.slice(1)),null);
 assert.equal(vwapThrough(session,570),null);
});

test('focus waits for complete benchmark and relative volume data',()=>{
 const bars=new Map([[555,bar(100,101,99,100)],[560,bar(100,101,99,100)],
 [565,bar(100,101,99,100)],[570,bar(100,103,100,102,200)]]);
 const plan={ticker:'TEST',trigger:100,stop:98,atr:3,max_chase:103};
 const session={symbol:'TEST',date:'2026-12-04',bars};
 assert.match(replayFocus(session,plan,[],null,rules).status,/missing VWAP/);
 assert.match(replayFocus(session,{...plan,max_chase:100.5},[],null,rules).status,/Too extended/);
});

test('qualified carry takes partial at target then respects next-day breakeven gap',()=>{
 const trade={date:'2026-12-04',symbol:'TEST',markedPrice:103,fill:100,stop:96,target:106,shares:20,stopRisk:90};
 const candles=[{date:'2026-12-04',open:100,high:103,low:98,close:103},
 {date:'2026-12-07',open:103,high:107,low:102,close:106},
 {date:'2026-12-08',open:99,high:103,low:98,close:101}];
 const result=settleCarry(trade,candles,rules);
 assert.equal(result.status,'Daily gap stop');
 assert.equal(result.exit,99);
 assert.ok(result.pnl<50);
 assert.equal(settleCarry(trade,[],rules).status,'Carry open · later daily bars required');
});

test('extended opening range can recover into a VWAP pullback and hit the MIS target',()=>{
 const opening=[[555,bar(99,103,98,99)],[560,bar(99,100,98,99)],[565,bar(99,100,98,99)]];
 const bars=new Map([...opening,[570,bar(99.5,101.2,99,101,200)],[575,bar(101,105,100.8,104)]]);
 const session={symbol:'TEST',date:'2026-12-04',bars};
 const benchmark={bars:new Map([...opening,[570,bar(100,103,100,103)]])};
 const history=Array.from({length:15},(_,i)=>({symbol:'TEST',date:'2026-11-'+String(i+1).padStart(2,'0'),
   bars:new Map([[570,bar(100,101,99,100)]])}));
 const plan={ticker:'TEST',trigger:100,stop:98,atr:2,max_chase:102};
 const result=replayFocus(session,plan,history,benchmark,{...rules,hold:false});
 assert.equal(result.entrySetup,'VWAP pullback');
 assert.equal(result.status,'Intraday target');
 assert.equal(result.entryMinute,575);
 assert.equal(result.exit,result.target);
 const delivery=replayFocus(session,plan,history,benchmark,{...rules,hold:true,dp:0,slippage:0});
 assert.ok(delivery.shares>0 && delivery.shares<result.shares);
 assert.equal(delivery.stop,97.7);
 assert.equal(result.stop,98.7);
 const ambiguous={...session,bars:new Map([...bars,[575,bar(101,105,98,104)]])};
 assert.equal(replayFocus(ambiguous,plan,history,benchmark,{...rules,hold:false}).status,'Stop');
 const expensive=replayFocus(session,plan,history,benchmark,{...rules,dp:150});
 assert.equal(expensive.shares,0);
 assert.ok(expensive.feeHeavy);
});

test('EMA20 carry stays open beyond the legacy target and honors close-confirmed breakeven',()=>{
 const trade={date:'2026-12-04',symbol:'TEST',markedPrice:103,fill:100,stop:96,target:106,
   shares:20,stopRisk:90,carryTrail:'ema20'};
 const candles=[{date:'2026-12-04',open:100,high:103,low:98,close:103},
 {date:'2026-12-07',open:103,high:107,low:102,close:104},
 {date:'2026-12-08',open:99,high:111,low:98,close:110},
 {date:'2026-12-09',open:110,high:111,low:104,close:104},
 {date:'2026-12-10',open:111,high:115,low:110,close:112}];
 const result=settleCarry(trade,candles,rules);
 assert.equal(result.status,'Carry open \u00b7 later daily bars required');
 assert.equal(result.shares,20);
 const gap={date:'2026-12-11',open:99,high:105,low:98,close:103};
 const resolved=settleCarry(trade,[...candles,gap],rules);
 assert.equal(resolved.status,'Daily gap stop');
 assert.equal(resolved.exit,99);
});
