const IST_OFFSET_MS = 330 * 60_000;
const FIVE_MINUTES_MS = 300_000;
const HOSTS = ['query1.finance.yahoo.com','query2.finance.yahoo.com'];
const CSV_HEADER = 'symbol,timestamp,open,high,low,close,volume';

export function getNseSymbol(value) {
  const symbol = String(value ?? '').trim().toUpperCase().replace(/\.NS$/, '');
  return /^[A-Z0-9][A-Z0-9&_-]{0,24}$/.test(symbol) ? symbol : null;
}

export function normalizeChart(payload, symbol, now = Date.now()) {
  const result = payload?.chart?.result?.[0];
  const meta = result?.meta;
  const quotes = result?.indicators?.quote?.[0];
  if (meta?.symbol !== symbol+'.NS' || meta.exchangeTimezoneName !== 'Asia/Kolkata' ||
      meta.dataGranularity !== '5m' || !Array.isArray(result.timestamp) || !quotes) return [];
  const rows = new Map();
  for (const [index, epoch] of result.timestamp.entries()) {
    if (!Number.isSafeInteger(epoch) || epoch <= 0 || epoch*1000+FIVE_MINUTES_MS > now) continue;
    const prices = ['open','high','low','close','volume'].map(field=>quotes[field]?.[index]);
    const [open,high,low,close,volume] = prices;
    if (!prices.every(Number.isFinite) || low<=0 || low>Math.min(open,close) ||
        high<Math.max(open,close) || volume<0 || epoch%300) continue;
    const local = new Date(epoch*1000+IST_OFFSET_MS).toISOString().slice(0,19);
    const minute = Number(local.slice(11,13))*60+Number(local.slice(14,16));
    if (minute<555 || minute>925 || (minute-555)%5) continue;
    rows.set(epoch,[symbol,local+'+05:30',...prices].join(','));
  }
  return [...rows].sort(([a],[b])=>a-b);
}

export function GET(request) {
  return loadIntraday(request, fetch);
}

export async function loadIntraday(request, loader) {
  const params = new URL(request.url).searchParams;
  const symbol = getNseSymbol(params.get('symbol'));
  const range = params.get('history') === 'rvol' ? '1mo' : '5d';
  if (!symbol) return Response.json({error:'Enter one NSE cash-equity ticker.'},{status:400});
  let missing = true;
  for (const host of HOSTS) {
    try {
      const url = 'https://'+host+'/v8/finance/chart/'+encodeURIComponent(symbol+'.NS')+'?range='+range+'&interval=5m';
      const response = await loader(url,{headers:{'User-Agent':'Mozilla/5.0','Accept':'application/json'},
        signal:AbortSignal.timeout(5500)});
      if (response.status===404) continue;
      missing=false;
      if (!response.ok) continue;
      const rows = normalizeChart(await response.json(),symbol);
      if (!rows.length) continue;
      return new Response([CSV_HEADER,...rows.map(([,row])=>row)].join('\n'),{headers:{
        'Content-Type':'text/csv; charset=utf-8','Cache-Control':'public, max-age=30, s-maxage=60',
        'X-Market-Data-Source':'Yahoo Finance',
        'X-Latest-Bar-Open':new Date(rows.at(-1)[0]*1000).toISOString(),
      }});
    } catch {
      missing=false;
    }
  }
  const error=missing ? 'No five-minute NSE data found for this ticker.' :
    'The intraday provider returned no usable bars. Retry later or use a CSV export.';
  return Response.json({error},{status:missing?404:503,headers:{'Cache-Control':'no-store'}});
}
