const {test}=require('node:test');
const assert=require('node:assert/strict');
const {tickerQuery,findCompanies}=require('./symbols.mjs');
const catalog=[['HDFC','HDFC Ltd.'],['HDFCBANK','HDFC Bank Ltd.'],['SBIN','State Bank of India'],['BAJAJ-AUTO','Bajaj Auto Ltd.']];

test('company search matches multiple words and returns the listed ticker',()=>{
 assert.equal(findCompanies(catalog,'state india')[0].symbol,'SBIN');
 assert.equal(findCompanies(catalog,'hdfc bank')[0].symbol,'HDFCBANK');
 assert.equal(findCompanies(catalog,'bajaj auto')[0].symbol,'BAJAJ-AUTO');
});

test('exact exchange ticker ranks ahead of related names',()=>{
 assert.equal(findCompanies(catalog,'hdfc.ns')[0].symbol,'HDFC');
 assert.equal(tickerQuery(' hdfcbank.ns '),'HDFCBANK');
 assert.deepEqual(findCompanies(catalog,'unlisted name'),[]);
 assert.equal(findCompanies(catalog,'hdfc',1).length,1);
});
