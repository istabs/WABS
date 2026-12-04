#!/usr/bin/env node
/* Servidor estático local, sem dependências: `node serve.js [porta]`.
 * Serve esta pasta em http://localhost:<porta> (contexto seguro: a escrita em pastas e a
 * instalação como app precisam de localhost ou HTTPS) e abre o browser. */
const http = require('http'), fs = require('fs'), path = require('path'), { exec } = require('child_process');
const root = __dirname, port = Number(process.argv[2] || process.env.PORT || 8000);
const PUBLIC = new Set(['', 'index.html', 'manifest.webmanifest', 'sw.js', 'app', 'vendor', 'assets', 'exemplo']);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.toml': 'text/plain; charset=utf-8', '.bpmn': 'application/xml', '.xml': 'application/xml', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
http.createServer((req, res) => {
  // Só GET/HEAD, e só para o próprio host local (defesa contra DNS rebinding: um site externo que aponte o seu
  // domínio para 127.0.0.1 não consegue ler nada daqui)
  const hostOk = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host || '');
  if (!hostOk) { res.writeHead(421).end('421'); return; }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }).end('405'); return; }
  let p;
  try { p = decodeURIComponent(req.url.split('?')[0]); } catch (e) { res.writeHead(400).end('400'); return; }
  if (p.includes('\0')) { res.writeHead(400).end('400'); return; }
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(root, p));
  if (!file.startsWith(root + path.sep) && file !== root) { res.writeHead(403).end('403'); return; }
  // só serve a própria app (não tests/, tools/, .git, node_modules, package.json…)
  const rel = path.relative(root, file).split(path.sep);
  if (!PUBLIC.has(rel[0]) || rel.some(s => s[0] === '.')) { res.writeHead(403).end('403'); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('404'); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "frame-ancestors 'none'" });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}).listen(port, '127.0.0.1', () => {
  const url = 'http://localhost:' + port + '/';
  console.log('Workflows BPMN em ' + url + '  (Ctrl+C para terminar)');
  if (!process.env.NO_OPEN) exec((process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start ""' : 'xdg-open') + ' ' + url);
}).on('error', e => { console.error(e.code === 'EADDRINUSE' ? 'Porta ' + port + ' ocupada: use `node serve.js <outra porta>`' : e.message); process.exit(1); });
