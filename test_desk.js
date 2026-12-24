const test=require('node:test');
const assert=require('node:assert/strict');
const {normalizeJournal,journalCsv}=require('./desk.mjs');

const fill={date:'2026-12-04',symbol:'M&M',mode:'delivery',shares:2,entry:100,exit:105,pnl:8,r:.5};
test('journal roundtrips legacy fills and preserves modeled execution fields',()=>{
  const legacy=normalizeJournal([fill]);
  assert.equal(legacy[0].plannedEntry,null);
  const current={...fill,plannedEntry:99,plannedExit:106,stop:95,modeledPnl:12,adherence:'Followed plan'};
  const backup={version:1,entries:[current]};
  const entries=normalizeJournal(JSON.parse(JSON.stringify(backup)));
  assert.equal(entries[0].modeledPnl,12);
  assert.equal(entries[0].stop,95);
  assert.equal(entries[0].adherence,'Followed plan');
  assert.throws(()=>normalizeJournal({version:1,entries:[{...fill,shares:1.1}]}),/invalid fill/);
});

test('journal CSV neutralizes formula-like strings and escapes quotes',()=>{
  assert.match(journalCsv([{...fill,adherence:'=2+2',setup:'A, "B"'}]),/"'=2\+2","A, ""B"""/);
});

test('paper exits keep residual stop risk and journal the realized fill',()=>{
  const {closePaperShares}=require('./desk.mjs');
  const position={confirmed:true,shares:10,entry:100,stop:90,rate:0,dp:20,target:120};
  const partial=closePaperShares(position,4,120,'2026-12-06','TEST');
  assert.equal(partial.position.shares,6);
  assert.equal(partial.position.risk,80);
  assert.equal(partial.fill.pnl,60);
  assert.equal(partial.fill.r,1);
  const final=closePaperShares(partial.position,6,110,'2026-12-06','TEST',true);
  assert.equal(final.position,null);
  assert.equal(final.fill.proceeds,660);
  assert.equal(final.fill.pnl,60);
  assert.equal(closePaperShares(partial.position,6,110,'2026-12-07','TEST').fill.pnl,40);
  assert.throws(()=>closePaperShares(partial.position,7,110,'2026-12-06','TEST'),/open quantity/);
});

test('account backup restores positions and cash metadata while retaining legacy support',()=>{
  const {normalizePaperBackup}=require('./desk.mjs');
  const journal=[{date:'2026-12-04',symbol:'TEST',mode:'delivery',shares:1,entry:100,exit:102,pnl:2,r:.2,proceeds:102}];
  const tracked={TEST:{shares:2,risk:20,entry:100,stop:90,target:120,target2:130,confirmed:true,rate:0,dp:0}};
  assert.equal(normalizePaperBackup({version:2,journal,tracked}).journal[0].proceeds,102);
  assert.equal(normalizePaperBackup({version:2,journal,tracked}).tracked.TEST.shares,2);
  assert.equal(normalizePaperBackup({version:1,entries:journal}).tracked,undefined);
  assert.throws(()=>normalizePaperBackup({version:2,journal,tracked:{TEST:{shares:-1,risk:20}}}),/invalid position/);
});

test('paper cash excludes unsettled proceeds and drawdown gates sizing',()=>{
  const {paperRisk}=require('./desk.mjs');
  const loss={pnl:-500,proceeds:500};
  assert.equal(paperRisk([], [loss], 10000).cash,9000);
  assert.equal(paperRisk([], [{...loss,settledOn:'2026-12-07'}], 10000).cash,9500);
  assert.equal(paperRisk([], [loss], 10000).scale,.5);
  assert.equal(paperRisk([], [loss,loss], 10000).scale,0);
});

test('paper marks prefer newer compatible NSE closes and preserve manual marks across basis breaks',()=>{
  const {paperMark}=require('./desk.mjs');
  const position={confirmed:true,confirmedDate:'2026-12-01',mark:105,markDate:'2026-12-02'};
  assert.deepEqual(paperMark(position,[110,'2026-12-01'],'2026-12-03'),
    {price:110,date:'2026-12-03',source:'NSE close'});
  assert.deepEqual(paperMark(position,[55,'2026-12-03'],'2026-12-03'),
    {price:105,date:'2026-12-02',source:'Manual mark'});
  assert.equal(paperMark({confirmed:true,confirmedDate:'2026-12-03'},[55,'2026-12-03'],'2026-12-03'),null);
});


test('paper overhead room uses the actual risk-sized quantity',()=>{
  const {sizePaperPlan}=require('./desk.mjs');
  const plan={entry:100,stop:95,resistance:108.6,cash:100000,liquidityCap:100000,rate:.0035,dp:20};
  const small=sizePaperPlan({...plan,riskBudget:1100});
  const large=sizePaperPlan({...plan,riskBudget:2800});
  assert.ok(small.shares>0 && small.netRoom<1.5);
  assert.ok(large.shares>small.shares && large.netRoom>=1.5);
  assert.equal(sizePaperPlan({...plan,riskBudget:10}).netRoom,null);
  assert.equal(sizePaperPlan({...plan,riskBudget:2800,resistance:null}).netRoom,null);
  assert.ok(sizePaperPlan({...plan,riskBudget:2800,liquidityCap:20000}).netRoom<1.5);
});
