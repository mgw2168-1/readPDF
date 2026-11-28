/* Local simulation of the Netlify deployment: static app + /api/tts function. */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = '/Users/mgw/Desktop/readPDF';
const APP = path.join(ROOT, 'app');
const PORT = 8126;
const { handler: ttsHandler } = await import(path.join(ROOT, 'netlify/functions/tts.mjs'));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wasm': 'application/wasm',
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://lvh.me:${PORT}`);
    if (url.pathname === '/api/tts' || url.pathname.startsWith('/api/tts/')) {
      const event = {
        httpMethod: req.method,
        queryStringParameters: Object.fromEntries(url.searchParams),
        headers: req.headers,
      };
      const result = await ttsHandler(event, {});
      const body = result.isBase64Encoded ? Buffer.from(result.body, 'base64') : Buffer.from(result.body || '');
      res.writeHead(result.statusCode, result.headers || {});
      res.end(body);
      return;
    }

    let pathname = decodeURIComponent(url.pathname);
    if (pathname === '/') pathname = '/index.html';
    const file = path.join(APP, pathname);
    if (!file.startsWith(APP)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) {
        // SPA-ish fallback for extensionless routes
        if (!path.extname(pathname)) {
          fs.readFile(path.join(APP, 'index.html'), (e2, d2) => {
            if (e2) { res.writeHead(404); res.end('not found'); return; }
            res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
            res.end(d2);
          });
          return;
        }
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      res.end(data);
    });
  } catch (e) {
    console.error('devserver error', e);
    res.writeHead(500); res.end('error');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`dev server at http://lvh.me:${PORT}/`);
});
