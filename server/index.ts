import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { createClient } from './openf1.ts';
import { createStore } from './store.ts';

const ROOT = resolve(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');
const PORT = Number(process.env.PORT ?? 5180);
const DEV = process.argv.includes('--dev');
const FILES = new Set(['race.json', 'positions.bin', 'telemetry.bin']);
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.bin': 'application/octet-stream', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.woff2': 'font/woff2',
};

const store = createStore({ dir: join(ROOT, 'data'), api: createClient() });

function json(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body));
}

async function sendFile(req: IncomingMessage, res: ServerResponse, file: string, cache: string) {
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return json(res, 404, { error: '파일이 없습니다' });
  const gzip = extname(file) !== '.jpg' && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': cache, ...(gzip ? { 'content-encoding': 'gzip' } : {}) });
  // 받는 쪽이 중간에 끊는 것은 정상이다.
  await (gzip ? pipeline(createReadStream(file), createGzip({ level: 4 }), res) : pipeline(createReadStream(file), res)).catch(() => {});
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname === '/data/index.json') { json(res, 200, await store.races()); return true; }
  const data = /^\/data\/(\d+)\/([\w.]+)$/.exec(url.pathname);
  if (data) {
    if (FILES.has(data[2])) await sendFile(req, res, store.path(Number(data[1]), data[2]), 'no-cache');
    else json(res, 404, { error: '없는 파일입니다' });
    return true;
  }
  const api = /^\/api\/races\/(\d+)$/.exec(url.pathname);
  if (api) {
    const key = Number(api[1]);
    if (req.method === 'POST') {
      if (!(await store.races()).some(r => r.sessionKey === key)) json(res, 404, { error: '없는 경기입니다' });
      else json(res, 202, await store.prepare(key));
    } else json(res, 200, await store.status(key));
    return true;
  }
  return false;
}

let fallback: (req: IncomingMessage, res: ServerResponse) => unknown = (req, res) => {
  const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  const file = resolve(DIST, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!file.startsWith(DIST + sep)) return json(res, 404, { error: '없는 파일입니다' });
  return sendFile(req, res, file, pathname.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache');
};

const server = createServer((req, res) => {
  handle(req, res).then(done => done || fallback(req, res)).catch(e => {
    console.error(e);
    if (!res.headersSent) json(res, 502, { error: e instanceof Error ? e.message : '서버 오류' });
    else res.destroy();
  });
});

if (DEV) {
  const { createServer: createVite } = await import('vite');
  const vite = await createVite({ root: ROOT, server: { middlewareMode: true, hmr: { server } } });
  fallback = (req, res) => vite.middlewares(req, res);
}

server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `포트 ${PORT}을 이미 쓰고 있습니다. PORT 환경 변수로 다른 포트를 지정해 주세요.` : e);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => console.log(`F1 리플레이: http://localhost:${PORT}`));
