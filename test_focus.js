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
