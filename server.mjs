// server.mjs — zero-dependency static server for local preview, phone testing and E2E tests.
//   node server.mjs [port]      (default 5173, binds 0.0.0.0 so a phone on the same Wi-Fi can open it)
//   import { startServer } from './server.mjs'   (tests: startServer({ port: 0 }) picks a free port)
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';

const ROOT = fileURLToPath(new URL('.', import.meta.url));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

export function createStaticServer(root = ROOT) {
  const base = resolve(root);
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('400 Bad Request');
      }
      if (pathname.endsWith('/')) pathname += 'index.html';
      const file = resolve(base, '.' + pathname);
      if (!(file === base || file.startsWith(base + sep))) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('403 Forbidden');
      }
      const st = await stat(file).catch(() => null);
      if (!st || !st.isFile()) {
        // Browsers request /favicon.ico automatically; a silent 204 keeps the console clean.
        if (pathname === '/favicon.ico') {
          res.writeHead(204);
          return res.end();
        }
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('404 Not Found: ' + pathname);
      }
      const body = await readFile(file);
      res.writeHead(200, {
        'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'Content-Length': body.length,
      });
      res.end(body);
    } catch {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('500 Internal Server Error');
    }
  });
}

export function startServer({ port = 0, host = '127.0.0.1', root } = {}) {
  const server = createStaticServer(root);
  return new Promise((resolvePromise, rejectPromise) => {
    server.once('error', rejectPromise);
    server.listen(port, host, () => {
      const actualPort = server.address().port;
      resolvePromise({
        server,
        port: actualPort,
        url: `http://${host}:${actualPort}`,
        close: () =>
          new Promise((done) => {
            server.closeAllConnections?.();
            server.close(() => done());
          }),
      });
    });
  });
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.argv[2] || process.env.PORT || 5173);
  const s = await startServer({ port, host: '0.0.0.0' });
  console.log(`QingJi (lightweight ledger) is running.`);
  console.log(`  local : http://127.0.0.1:${s.port}/`);
  for (const [name, addrs] of Object.entries(networkInterfaces())) {
    for (const a of addrs) if (a.family === 'IPv4' && !a.internal) console.log(`  phone : http://${a.address}:${s.port}/   (${name}, same Wi-Fi)`);
  }
  console.log('Press Ctrl+C to stop.');
}
