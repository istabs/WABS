// Arranque e atualizações da aplicação instalável (index.html, sw.js, app/js/boot/sw-register.js, tools/stamp.js):
// - a página pede os scripts todos de uma vez (`defer`) e o service worker guarda todos os ficheiros dela;
// - o worker responde da cache da sua versão sem ir à rede, e só pede ao servidor o que essa cache não tem;
// - a impressão digital escrita em sw.js e build.js é a dos ficheiros (senão: `npm run stamp`);
// - o registo procura versões novas e só avisa a página quando o worker traz outra versão.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const os = require('node:os');
const stamp = require('../tools/stamp.js');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const html = read('index.html');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
const refs = [...html.matchAll(/<(?:script|link|img)\b[^>]*?(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
const cached = stamp.files();
const CACHE = 'wabs-' + stamp.written().sw;

/* ---------------- a página ---------------- */

test('os scripts da página são diferidos: pedidos de uma vez e executados pela ordem escrita', () => {
  assert.ok(scripts.length > 30);
  for (const [, attrs, body] of scripts) {
    assert.match(attrs, /^ src="[^"]+" defer$/, attrs);
    assert.equal(body.trim(), '', 'sem script inline');
  }
  assert.doesNotMatch(html, /<script\b[^>]*\basync\b/, 'async não mantém a ordem');
});

test('o service worker guarda todos os ficheiros da página e do manifesto, e só ficheiros que existem', () => {
  for (const ref of refs) assert.ok(cached.includes(ref), ref + ' não está na lista FILES de sw.js');
  for (const icon of JSON.parse(read('manifest.webmanifest')).icons) assert.ok(cached.includes(icon.src), icon.src);
  assert.deepEqual(cached.slice(0, 2), ['./', 'index.html']);
  for (const file of cached.slice(1)) assert.ok(fs.existsSync(path.join(ROOT, file)), file + ' não existe');
  assert.equal(new Set(cached).size, cached.length, 'sem repetidos');
});

test('todos os módulos de app/js são carregados pela página', () => {
  const walk = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(dir + '/' + e.name) : [dir + '/' + e.name]);
  const loaded = scripts.map(([, attrs]) => /src="([^"]+)"/.exec(attrs)[1]);
  for (const file of walk('app/js').filter((f) => f.endsWith('.js'))) assert.ok(loaded.includes(file), file + ' não é carregado por index.html');
  // a página sabe a sua versão antes de registar o worker, e o arranque vem depois de tudo o resto
  const at = (f) => loaded.indexOf(f);
  assert.ok(at('app/js/build.js') >= 0 && at('app/js/build.js') < at('app/js/boot/sw-register.js'));
  assert.equal(at('app/js/boot/sw-register.js'), loaded.length - 1);
  assert.equal(at('app/js/main.js'), loaded.length - 2);
});

test('o manifesto é uma aplicação autónoma que arranca da sua própria pasta', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.deepEqual([m.start_url, m.scope, m.display], ['./', './', 'standalone']);
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
});

/* ---------------- o service worker ---------------- */

// sw.js executado sobre um substituto do global do worker. `network`: true (responde OK), false (sem rede) ou os
// campos da resposta ({ ok: false, status: 404 }); `keys`: as caches que existem; `have`: os endereços que a cache
// da versão do worker tem (depois de instalado: todos os seus ficheiros).
function worker(network, keys, have) {
  const listeners = {}, stored = [], added = [], fetched = [], opened = [], deleted = [], calls = [], matched = [];
  const held = new Set(have || []);
  const cache = {
    put: (req) => { stored.push(req.url); held.add(req.url); return Promise.resolve(); },
    addAll: (reqs) => { added.push(...reqs); return Promise.resolve(); },
    match: (req, o) => { matched.push(o); const u = new URL(req.url); if (o && o.ignoreSearch) u.search = ''; return Promise.resolve(held.has(u.href) ? { from: 'cache', url: u.href } : undefined); }
  };
  class Request { constructor(url, init) { this.url = new URL(url, 'https://example.org/app/sw.js').href; Object.assign(this, init); } }
  const g = {
    location: { origin: 'https://example.org', href: 'https://example.org/app/sw.js' },
    URL, Request,
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: () => { calls.push('skipWaiting'); return Promise.resolve(); },
    clients: { claim: () => { calls.push('claim'); return Promise.resolve(); } },
    caches: {
      open: (name) => { opened.push(name); return Promise.resolve(cache); },
      match: () => Promise.resolve({ from: 'outra versão' }), // não é para usar: só a cache da própria versão
      keys: () => Promise.resolve(keys || []),
      delete: (k) => { deleted.push(k); return Promise.resolve(true); }
    },
    fetch: (req) => { fetched.push(req); return network ? Promise.resolve(Object.assign({ ok: true, from: 'network', url: req.url, clone() { return this; } }, typeof network === 'object' ? network : {})) : Promise.reject(new TypeError('offline')); }
  };
  g.self = g;
  vm.runInNewContext(read('sw.js'), g);
  const life = (type) => { let p = null; listeners[type]({ waitUntil: (x) => { p = x; } }); return p; };
  return {
    stored, added, fetched, opened, deleted, calls, matched,
    install: () => life('install'),
    activate: () => life('activate'),
    message(data, ports) { listeners.message({ data, ports }); },
    get(url, method) {
      let answer = null;
      listeners.fetch({ request: { url, method: method || 'GET' }, respondWith: (p) => { answer = p; } });
      return answer;
    }
  };
}

const ALL = ['', 'index.html', 'app/js/main.js'].map((f) => 'https://example.org/app/' + f);

test('o worker responde da cache da sua versão sem ir à rede, com ou sem rede', async () => {
  for (const network of [true, false]) {
    const w = worker(network, [], ALL);
    assert.equal((await w.get('https://example.org/app/app/js/main.js')).from, 'cache', 'rede ' + network);
    assert.equal((await w.get('https://example.org/app/')).from, 'cache', 'o endereço de arranque');
    assert.equal((await w.get('https://example.org/app/?demo')).from, 'cache', 'a demonstração: a query não faz parte do ficheiro');
    assert.equal((await w.get('https://example.org/app/index.html?demo=reset')).from, 'cache');
    assert.deepEqual(w.fetched, [], 'nenhum pedido ao servidor');
    assert.deepEqual([...new Set(w.opened)], [CACHE], 'só a cache da própria versão');
    assert.ok(w.matched.every((o) => o && o.ignoreSearch === true));
  }
});

test('um ficheiro que a cache não tem é pedido ao servidor e guardado; sem rede não há resposta', async () => {
  const up = worker(true, [], []);
  const res = await up.get('https://example.org/app/app/js/main.js');
  assert.equal(res.from, 'network');
  assert.deepEqual([up.fetched[0].url, up.fetched[0].cache], ['https://example.org/app/app/js/main.js', 'no-cache'], 'ao servidor, não à cache HTTP');
  assert.deepEqual(up.stored, ['https://example.org/app/app/js/main.js'], 'guardado para a vez seguinte');
  assert.equal((await up.get('https://example.org/app/app/js/main.js')).from, 'cache', 'a vez seguinte vem da cache');
  assert.equal(up.fetched.length, 1);
  const down = worker(false, [], []);
  await assert.rejects(down.get('https://example.org/app/index.html'), /offline/);
  assert.deepEqual(down.stored, []);
  // uma resposta que não é OK (um 404 de um site meio publicado) é entregue, mas não fica guardada
  const bad = worker({ ok: false, status: 404 }, [], []);
  assert.equal((await bad.get('https://example.org/app/app/js/main.js')).status, 404);
  assert.deepEqual(bad.stored, []);
});

test('o worker não toca no que não é ficheiro da aplicação: dados de exemplo, testes, outro site, um POST', () => {
  const w = worker(true);
  assert.equal(w.get('https://example.org/app/exemplo/users.toml'), null);
  assert.equal(w.get('https://example.org/app/tests/graph.html'), null);
  assert.equal(w.get('https://example.org/outra/index.html'), null, 'outra aplicação da mesma origem');
  assert.equal(w.get('https://outro.example/app/index.html'), null);
  assert.equal(w.get('https://example.org/app/index.html', 'POST'), null);
});

test('instalar guarda os ficheiros como o servidor os tem agora; ativar apaga só as caches desta aplicação', async () => {
  const w = worker(true, ['wf-v1', 'wabs-0000000000000000', CACHE, 'contractmgr-1234', 'outra']);
  await w.install();
  assert.deepEqual(w.opened, [CACHE]);
  assert.equal(w.added.length, cached.length);
  assert.ok(w.added.every((r) => r.cache === 'reload'), 'instalação: não vem da cache HTTP');
  assert.equal(w.added[1].url, 'https://example.org/app/index.html');
  await w.activate();
  assert.deepEqual(w.deleted, ['wf-v1', 'wabs-0000000000000000'], 'a cache antiga e as de outras versões; nunca as de outra aplicação da mesma origem');
  assert.deepEqual(w.calls, ['skipWaiting', 'claim'], 'o worker novo toma conta das páginas abertas de imediato');
});

test('o worker diz a sua versão à página que pergunta com uma porta, e nada mais a mais ninguém', () => {
  const w = worker(true), got = [];
  const port = { postMessage: (m) => got.push(m) };
  w.message('build', [port]);
  assert.deepEqual(got, [stamp.written().sw]);
  for (const [data, ports] of [['build', undefined], ['build', []], ['outra', [port]], [{ build: 1 }, [port]], [null, [port]]]) w.message(data, ports);
  assert.equal(got.length, 1);
});

/* ---------------- a impressão digital ---------------- */

test('a impressão digital em sw.js e em build.js é a dos ficheiros que o worker guarda (se falhar: npm run stamp)', () => {
  const now = stamp.fingerprint();
  assert.match(now, /^[0-9a-f]{16}$/);
  assert.deepEqual(stamp.written(), { sw: now, page: now }, 'desatualizada: correr `npm run stamp` (ou `npm run bump`)');
  assert.equal(require('../app/js/build.js'), now);
  assert.ok(cached.includes(stamp.BUILD_FILE), 'build.js fica guardado para uso sem rede');
});

// Uma aplicação mínima numa pasta própria: o sw.js guarda uma página, um script e uma imagem.
function tinyApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wabs-stamp-'));
  const put = (f, data) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), data); };
  put('sw.js', "var BUILD = '';\nvar FILES = [\n  './',\n  'index.html',\n  'app/js/build.js',\n  'app/js/a.js',\n  'icon.png'\n];\n");
  put('app/js/build.js', "(function () {\n  return '';\n});\n");
  put('index.html', '<!doctype html>\n<p>um</p>\n');
  put('app/js/a.js', 'var a = 1;\n');
  put('icon.png', Buffer.from([0x89, 0x50, 0x0d, 0x0a, 1, 2]));
  return { dir, put, read: (f) => fs.readFileSync(path.join(dir, f), 'utf8') };
}

test('stamp: escreve a mesma impressão nos dois ficheiros, uma vez; qualquer alteração, de conteúdo ou de nome, dá outra', () => {
  const app = tinyApp();
  const first = stamp.stamp(app.dir);
  assert.equal(first.changed, true);
  assert.deepEqual(stamp.written(app.dir), { sw: first.value, page: first.value });
  assert.match(app.read('sw.js'), new RegExp("^var BUILD = '" + first.value + "';\n"));
  assert.deepEqual(stamp.stamp(app.dir), { value: first.value, changed: false }, 'carimbar de novo não escreve nada');
  const seen = new Set([first.value]);
  const changes = [
    () => app.put('index.html', '<!doctype html>\n<p>dois</p>\n'),
    () => app.put('app/js/a.js', 'var a = 2;\n'),
    () => app.put('icon.png', Buffer.from([0x89, 0x50, 0x0d, 0x0a, 1, 3])),
    () => app.put('app/js/a.js', ''), // esvaziado
    () => { app.put('sw.js', app.read('sw.js').replace("'app/js/a.js'", "'app/js/b.js'")); app.put('app/js/b.js', ''); } // outro nome, mesmo conteúdo
  ];
  for (const change of changes) {
    change();
    const v = stamp.fingerprint(app.dir);
    assert.ok(!seen.has(v), 'uma alteração deu uma impressão já vista');
    seen.add(v);
  }
});

test('stamp: quem transporta a impressão e os fins de linha não a alteram; um ficheiro em falta ou sem lugar para escrever falha', () => {
  const app = tinyApp();
  const v = stamp.fingerprint(app.dir);
  app.put('sw.js', app.read('sw.js') + '// uma alteração ao próprio worker\n');
  app.put('app/js/build.js', "(function () {\n  return 'abc';\n});\n");
  assert.equal(stamp.fingerprint(app.dir), v, 'sw.js e build.js não fazem parte dela');
  app.put('index.html', '<!doctype html>\r\n<p>um</p>\r\n');
  assert.equal(stamp.fingerprint(app.dir), v, 'um checkout com CRLF de um ficheiro de texto');
  app.put('icon.png', Buffer.from([0x89, 0x50, 0x0a, 1, 2]));
  assert.notEqual(stamp.fingerprint(app.dir), v, 'uma imagem conta pelos seus bytes');
  fs.rmSync(path.join(app.dir, 'app/js/a.js'));
  assert.throws(() => stamp.fingerprint(app.dir), /ENOENT/);
  const bare = tinyApp();
  bare.put('app/js/build.js', 'nada para substituir\n');
  const before = bare.read('sw.js');
  assert.throws(() => stamp.stamp(bare.dir), /não tem impressão digital/);
  assert.equal(bare.read('sw.js'), before, 'nada foi escrito');
  const noList = tinyApp();
  noList.put('sw.js', "var BUILD = '';\n");
  assert.throws(() => stamp.stamp(noList.dir), /não tem a lista FILES/);
});

/* ---------------- o registo ---------------- */

// sw-register.js sobre um substituto da página: `running` é o WF.build da página; o controlador responde `brings`.
function registration(opts) {
  const o = Object.assign({ running: 'aaaa', controlled: true, protocol: 'https:' }, opts);
  const swListeners = {}, docListeners = {}, events = [], updates = [], intervals = [], registered = [];
  let brings = o.brings, updateFails = false;
  class MessageChannel {
    constructor() {
      const self = this;
      this.port1 = { onmessage: null };
      this.port2 = { postMessage: (m) => { if (self.port1.onmessage) self.port1.onmessage({ data: m }); } };
    }
  }
  const controller = () => ({ postMessage: (m, ports) => { if (m === 'build') ports[0].postMessage(brings); } });
  const sw = {
    controller: o.controlled ? controller() : null,
    addEventListener: (t, fn) => { swListeners[t] = fn; },
    register: (url, options) => {
      registered.push([url, JSON.parse(JSON.stringify(options))]);
      return Promise.resolve({ update: () => { updates.push(1); return updateFails ? Promise.reject(new TypeError('offline')) : Promise.resolve(); } });
    }
  };
  const document = {
    visibilityState: 'visible',
    addEventListener: (t, fn) => { docListeners[t] = fn; },
    dispatchEvent: (e) => { events.push([e.type, JSON.parse(JSON.stringify(e.detail))]); return true; }
  };
  const g = {
    window: { WF: o.running === null ? undefined : { build: o.running } }, document, navigator: o.noWorker ? {} : { serviceWorker: sw }, location: { protocol: o.protocol },
    MessageChannel, CustomEvent, setInterval: (fn, ms) => { intervals.push([fn, ms]); }
  };
  vm.runInNewContext(read('app/js/boot/sw-register.js'), g);
  return {
    events, updates, intervals, registered,
    takeOver(build) { brings = build; sw.controller = sw.controller || controller(); swListeners.controllerchange(); },
    visible(state) { document.visibilityState = state; docListeners.visibilitychange(); },
    offline() { updateFails = true; },
    settle: () => new Promise((r) => setImmediate(r))
  };
}

test('registo: o worker é pedido ao servidor, e procura-se uma versão nova quando a página fica visível e de hora a hora', async () => {
  const r = registration();
  await r.settle();
  assert.deepEqual(r.registered, [['sw.js', { updateViaCache: 'none' }]]);
  assert.deepEqual(r.intervals.map(([, ms]) => ms), [60 * 60 * 1000]);
  r.visible('hidden');
  assert.equal(r.updates.length, 0, 'escondida: não procura');
  r.visible('visible');
  r.intervals[0][0]();
  assert.equal(r.updates.length, 2);
  r.offline();
  r.visible('visible');
  await r.settle();
  assert.equal(r.updates.length, 3, 'sem rede: a falha é engolida e a verificação seguinte tenta de novo');
  assert.deepEqual(registration({ protocol: 'file:' }).registered, [], 'não em file://');
  assert.deepEqual(registration({ noWorker: true }).registered, [], 'nem num browser sem service workers');
});

test('registo: a página é avisada uma vez, e só quando o worker que toma conta dela traz outra versão', async () => {
  // outra versão: avisada, uma vez, com a versão trazida; depois deixa de procurar
  const r = registration({ running: 'aaaa' });
  await r.settle();
  r.takeOver('bbbb');
  assert.deepEqual(r.events, [['wf-update', { build: 'bbbb' }]]);
  r.takeOver('cccc');
  assert.equal(r.events.length, 1, 'avisada uma vez');
  r.visible('visible');
  assert.equal(r.updates.length, 0, 'depois de avisada, deixa de perguntar ao servidor');
  // a versão que a página já corre (foi lida da rede antes de o worker ser substituído): nada
  const same = registration({ running: 'aaaa' });
  same.takeOver('aaaa');
  assert.deepEqual(same.events, []);
  // o primeiro worker de uma página que não tinha nenhum: nada; um seguinte com outra versão avisa
  const first = registration({ controlled: false });
  first.takeOver('bbbb');
  assert.deepEqual(first.events, []);
  first.takeOver('cccc');
  assert.deepEqual(first.events, [['wf-update', { build: 'cccc' }]]);
  // uma resposta que não é uma versão: nada
  for (const odd of ['', null, 42, { build: 'x' }]) {
    const x = registration();
    x.takeOver(odd);
    assert.deepEqual(x.events, [], String(odd));
  }
  // uma página sem versão (build.js em falta): qualquer versão é outra
  const none = registration({ running: null });
  none.takeOver('bbbb');
  assert.equal(none.events.length, 1);
});
