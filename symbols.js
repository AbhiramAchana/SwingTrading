'use strict';

function tickerQuery(value) {
  return value.trim().toUpperCase().replace(/\.NS$/, '');
}

function findCompanies(catalog, value, limit = 8) {
  const query = tickerQuery(value);
  if (!query) return [];
  const terms = query.split(/\s+/);
  const results = [];
  for (const [symbol,name] of catalog) {
    const company = name.toUpperCase();
    const combined = symbol+' '+company;
    if (!terms.every(term=>combined.includes(term))) continue;
    const rank = symbol===query ? 0 : symbol.startsWith(query) ? 1 : company.startsWith(query) ? 2 : 3;
    results.push({symbol,name,rank});
  }
  return results.sort((a,b)=>a.rank-b.rank || a.symbol.localeCompare(b.symbol)).slice(0,limit);
}

if (typeof module !== 'undefined') module.exports = {tickerQuery,findCompanies};
