import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {GET} from './api/intraday.mjs';

const preview = new URL('./dev-preview/index.html',import.meta.url);
const published = new URL('./public/index.html',import.meta.url);

export const server = createServer(async (request,response)=>{
  try {
    const url = new URL(request.url,'http://localhost');
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405).end();
      return;
    }
    if (url.pathname === '/api/intraday') {
      const result=await GET(new Request(url));
      response.writeHead(result.status,Object.fromEntries(result.headers));
      response.end(request.method==='HEAD'?undefined:Buffer.from(await result.arrayBuffer()));
    } else if (url.pathname === '/' || url.pathname === '/index.html') {
      const body=await readFile(preview).catch(error=>{
        if (error.code!=='ENOENT') throw error;
        return readFile(published);
      });
      response.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
      response.end(request.method==='HEAD'?undefined:body);
    } else {
      response.writeHead(404).end();
    }
  } catch {
    response.writeHead(500).end('Swing Desk could not serve this request.');
  }
});
const port = 8904;
server.listen(port,'127.0.0.1',()=>console.log('Swing Desk at http://127.0.0.1:'+port+'/'));
