// Escreve a impressão digital dos ficheiros da aplicação em sw.js (BUILD) e app/js/build.js (WF.build): npm run stamp
//
// A impressão é o SHA-256 de todos os ficheiros que o service worker guarda (a lista FILES de sw.js), por nome e
// conteúdo, exceto sw.js e build.js, que a transportam. Alterar qualquer um dá outra impressão e, com ela, outro
// sw.js: o browser instala o novo worker e a página aberta é avisada de que há uma versão nova.
// tests/pwa.test.js falha enquanto a impressão escrita não for a dos ficheiros; `npm run bump` carimba depois de
// subir a versão. Os ficheiros de texto são lidos com fins de linha LF, para um checkout com CRLF dar o mesmo valor.
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const BUILD_FILE = 'app/js/build.js';
const TEXT = /\.(html|js|css|svg|webmanifest|json|toml)$/;
const BUILD_RE = /var BUILD = '[0-9a-f]*';/;
const WF_BUILD_RE = /return '[0-9a-f]*';/;

// Os ficheiros que o sw.js guarda, como estão na lista FILES.
function files(root) {
  root = root || ROOT;
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const list = sw.split('var FILES = [')[1];
  if (!list) throw new Error('sw.js não tem a lista FILES');
  return [...list.split('];')[0].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

function fingerprint(root) {
  root = root || ROOT;
  const hash = crypto.createHash('sha256');
  const names = files(root).filter((f) => f !== './' && f !== BUILD_FILE).sort();
  for (const name of names) {
    let data = fs.readFileSync(path.join(root, name));
    if (TEXT.test(name)) data = Buffer.from(data.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
    hash.update(name + '\0' + data.length + '\0');
    hash.update(data);
  }
  return hash.digest('hex').slice(0, 16);
}

// As impressões escritas em sw.js e em build.js.
function written(root) {
  root = root || ROOT;
  const sw = /var BUILD = '([0-9a-f]*)';/.exec(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'));
  const page = /return '([0-9a-f]*)';/.exec(fs.readFileSync(path.join(root, BUILD_FILE), 'utf8'));
  return { sw: sw ? sw[1] : null, page: page ? page[1] : null };
}

// Escreve a impressão dos ficheiros nos dois; devolve-a, e se alguma coisa mudou.
function stamp(root) {
  root = root || ROOT;
  const value = fingerprint(root), swFile = path.join(root, 'sw.js'), pageFile = path.join(root, BUILD_FILE);
  const sw = fs.readFileSync(swFile, 'utf8'), page = fs.readFileSync(pageFile, 'utf8');
  if (!BUILD_RE.test(sw) || !WF_BUILD_RE.test(page)) throw new Error('sw.js ou ' + BUILD_FILE + ' não tem impressão digital para substituir');
  const sw2 = sw.replace(BUILD_RE, "var BUILD = '" + value + "';"), page2 = page.replace(WF_BUILD_RE, "return '" + value + "';");
  if (sw2 !== sw) fs.writeFileSync(swFile, sw2);
  if (page2 !== page) fs.writeFileSync(pageFile, page2);
  return { value, changed: sw2 !== sw || page2 !== page };
}

module.exports = { files, fingerprint, written, stamp, BUILD_FILE };

if (require.main === module) {
  const r = stamp();
  console.log(r.changed ? 'Impressão digital: ' + r.value : 'Já estava: ' + r.value);
}
