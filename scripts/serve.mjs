// A tiny web server: node scripts/serve.mjs [port]
// Only this computer can reach it, unless HOST says otherwise: HOST=0.0.0.0 opens it to the network. PORT works too.
// DATA=FOLDER keeps opened games and progress there, shared by every browser. systemd names one in STATE_DIRECTORY.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';

const root = normalize(fileURLToPath(new URL('..', import.meta.url)));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.quest': 'text/plain; charset=utf-8' };
const port = +process.argv[2] || +process.env.PORT || 8080, host = process.env.HOST || '127.0.0.1';
const data = process.env.DATA || process.env.STATE_DIRECTORY, store = data && openStore(resolve(data));
createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x'), path = decodeURIComponent(url.pathname);
    if (store && path.startsWith('/api/')) return await store(req, res, url);
    const file = normalize(join(root, path === '/' ? 'index.html' : path));
    if (!file.startsWith(root) || file.includes(sep + '.')) throw new Error('outside');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
  } catch { res.writeHead(404).end('Not found'); }
}).listen(port, host, () => {
  console.log(`Play at http://localhost:${port}${host === '127.0.0.1' ? '' : `, listening on ${host}`}`);
  if (store) console.log(`Keeping games and progress in ${resolve(data)}`);
});
