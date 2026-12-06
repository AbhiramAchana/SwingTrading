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
  return normalizeBars(result.timestamp, quotes, symbol, now);
}

function normalizeBars(timestamps, quotes, symbol, now) {
  const rows = new Map();
  for (const [index, epoch] of timestamps.entries()) {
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

function providerError(error,status=503) {
  return Response.json({error},{status,headers:{'Cache-Control':'no-store'}});
}

function csvResponse(rows,source,cache) {
  return new Response([CSV_HEADER,...rows.map(([,row])=>row)].join('\n'),{headers:{
    'Content-Type':'text/csv; charset=utf-8','Cache-Control':cache,
    'X-Market-Data-Source':source,
    'X-Latest-Bar-Open':new Date(rows.at(-1)[0]*1000).toISOString(),
  }});
}

async function dhanBars(symbol, extended, loader, config, now) {
  if (!config.DHAN_ACCESS_TOKEN || !config.DHAN_NSE_SECURITY_IDS) {
    return providerError('Dhan market data is selected but its server configuration is incomplete.');
  }
  try {
    const instruments=JSON.parse(config.DHAN_NSE_SECURITY_IDS);
    const securityId=instruments && Object.hasOwn(instruments,symbol) && String(instruments[symbol]);
    if (!securityId || !/^\d{1,12}$/.test(securityId)) {
      return providerError('This ticker is missing from the configured Dhan NSE instrument map.',404);
    }
    const istDate=epoch=>new Date(epoch+IST_OFFSET_MS).toISOString().slice(0,19).replace('T',' ');
    const response=await loader('https://api.dhan.co/v2/charts/intraday',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{'Content-Type':'application/json','Accept':'application/json','access-token':config.DHAN_ACCESS_TOKEN},
      body:JSON.stringify({securityId,exchangeSegment:'NSE_EQ',instrument:'EQUITY',interval:5,oi:false,
        fromDate:istDate(now-(extended?35:9)*86400000).slice(0,10)+' 09:15:00',toDate:istDate(now)}),
    });
    if (!response.ok) return providerError('Dhan could not supply five-minute candles. Check server-side market-data access.');
    const payload=await response.json();
    const rows=Array.isArray(payload?.timestamp)?normalizeBars(payload.timestamp,payload,symbol,now):[];
    if (!rows.length) return providerError('Dhan returned no completed five-minute NSE candles.');
    return csvResponse(rows,'DhanHQ','private, max-age=25');
  } catch {
    return providerError('Dhan market data is currently unavailable.');
  }
}

export async function loadIntraday(request, loader, config=process.env, now=Date.now()) {
  const params = new URL(request.url).searchParams;
  const symbol = getNseSymbol(params.get('symbol'));
  const range = params.get('history') === 'rvol' ? '1mo' : '5d';
  if (!symbol) return Response.json({error:'Enter one NSE cash-equity ticker.'},{status:400});
  const provider=config.INTRADAY_PROVIDER || 'yahoo';
  if(provider==='dhan') return dhanBars(symbol,range==='1mo',loader,config,now);
  if(provider!=='yahoo') return providerError('The intraday provider is not supported.');
  let missing = true;
  for (const host of HOSTS) {
    try {
      const url = 'https://'+host+'/v8/finance/chart/'+encodeURIComponent(symbol+'.NS')+'?range='+range+'&interval=5m';
      const response = await loader(url,{headers:{'User-Agent':'Mozilla/5.0','Accept':'application/json'},
        signal:AbortSignal.timeout(5500)});
      if (response.status===404) continue;
      missing=false;
      if (!response.ok) continue;
      const rows = normalizeChart(await response.json(),symbol,now);
      if (!rows.length) continue;
      return csvResponse(rows,'Yahoo Finance','public, max-age=30, s-maxage=60');
    } catch {
      missing=false;
    }
  }
  const error=missing ? 'No five-minute NSE data found for this ticker.' :
    'The intraday provider returned no usable bars. Retry later or use a CSV export.';
  return Response.json({error},{status:missing?404:503,headers:{'Cache-Control':'no-store'}});
}
