const test=require('node:test');
const assert=require('node:assert/strict');
const {normalizeJournal,journalCsv}=require('./desk.js');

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
