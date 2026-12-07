import {defineConfig,loadEnv} from 'vite';
import react from '@vitejs/plugin-react';
import {viteSingleFile} from 'vite-plugin-singlefile';
import {loadIntraday} from './api/intraday.mjs';
import {readFile} from 'node:fs/promises';

function localDesk(config) {
  function mount(server) {
    server.middlewares.use(async (request, response, next) => {
      const url = new URL(request.url, 'http://127.0.0.1');
      try {
        if (url.pathname === '/snapshot.json') {
          const snapshot = await readFile(new URL('./dev-preview/snapshot.json',import.meta.url))
            .catch(error => { if (error.code !== 'ENOENT') throw error; });
          if (snapshot) {
            response.writeHead(200, {'Content-Type':'application/json','Cache-Control':'no-store'});
            response.end(snapshot);
            return;
          }
        }
        if (url.pathname !== '/api/intraday') return next();
        const result = await loadIntraday(new Request(url),fetch,config);
        response.writeHead(result.status, Object.fromEntries(result.headers));
        response.end(Buffer.from(await result.arrayBuffer()));
      } catch (error) {
        next(error);
      }
    });
  }
  return {name:'local-swing-desk',configureServer:mount,configurePreviewServer:mount};
}

export default defineConfig(({mode})=>({
  plugins:[react(), localDesk({...loadEnv(mode,process.cwd(),''),...process.env}), viteSingleFile()],
  server:{host:'127.0.0.1',port:8904},
  preview:{host:'127.0.0.1',port:8905},
}));
