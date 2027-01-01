/* Service worker: os ficheiros da própria aplicação vêm da cache desta versão; a rede só é consultada para um
 * ficheiro que essa cache não tenha. Assim a página arranca sem esperar pela rede, e também sem rede.
 * Só guarda os ficheiros da lista FILES (tests/pwa.test.js compara-a com index.html); nunca nada da pasta de dados.
 * BUILD é a impressão digital desses ficheiros (`npm run stamp`, tools/stamp.js; tests/pwa.test.js falha enquanto
 * estiver desatualizada): alterar qualquer ficheiro altera este, por isso o browser instala o novo worker, que
 * substitui a cache antiga, e a página aberta é avisada de que há uma nova versão (app/js/boot/sw-register.js). */
var BUILD = 'd06ba084e6e99d3b';
var PREFIX = 'wabs-';
var CACHE = PREFIX + BUILD;
var LEGACY = ['wf-v1']; // cache das versões até à 3.14.0 (rede primeiro)
var FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'assets/icon-192.png',
  'assets/icon-512.png',
  'assets/icon-maskable-512.png',
  'vendor/bpmn-js/assets/diagram-js.css',
  'vendor/bpmn-js/assets/bpmn-js.css',
  'vendor/bpmn-js/assets/bpmn-font/css/bpmn-embedded.css',
  'app/css/app.css',
  'vendor/bpmn-js/bpmn-navigated-viewer.production.min.js',
  'app/js/boot/alias-viewer.js',
  'vendor/bpmn-js/bpmn-modeler.production.min.js',
  'app/js/boot/alias-modeler.js',
  'vendor/smol-toml/smol-toml.js',
  'app/js/version.js',
  'app/js/build.js',
  'app/js/i18n.js',
  'app/js/i18n/engine.js',
  'app/js/i18n/app.js',
  'app/js/i18n/pages.js',
  'app/js/i18n/instance.js',
  'app/js/i18n/people.js',
  'app/js/util.js',
  'app/js/toml-io.js',
  'app/js/formula.js',
  'app/js/model.js',
  'app/js/bpmn-graph.js',
  'app/js/engine.js',
  'app/js/exemplo.js',
  'app/js/storage.js',
  'app/js/contractmgr.js',
  'app/js/repo.js',
  'app/js/ui/dialog.js',
  'app/js/ui/preview.js',
  'app/js/ui/docs.js',
  'app/js/ui/journal.js',
  'app/js/ui/router.js',
  'app/js/ui/people.js',
  'app/js/ui/users.js',
  'app/js/ui/tasks.js',
  'app/js/ui/home.js',
  'app/js/ui/table.js',
  'app/js/ui/instances.js',
  'app/js/ui/workflow.js',
  'app/js/ui/designer.js',
  'app/js/ui/replay.js',
  'app/js/ui/instance.js',
  'app/js/main.js',
  'app/js/boot/sw-register.js'
];

// Os ficheiros pedem-se ao servidor e não à cache HTTP do browser (um site publicado deixa-a guardá-los durante
// minutos): o que fica guardado é o que o servidor tem agora, e nunca uma mistura de duas versões.
function fresh(url, mode) { return new Request(url, { cache: mode, credentials: 'same-origin' }); }

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE)
    .then(function (c) { return c.addAll(FILES.map(function (f) { return fresh(f, 'reload'); })); })
    .then(function () { return self.skipWaiting(); }));
});
// Apaga só as caches desta aplicação (outras versões e a antiga): a origem pode ser partilhada com outras
// aplicações (no GitHub Pages, todos os repositórios de um utilizador), e as caches delas não são nossas.
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys()
    .then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE && (k.indexOf(PREFIX) === 0 || LEGACY.indexOf(k) >= 0); })
        .map(function (k) { return caches.delete(k); }));
    })
    .then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  var path = url.pathname.slice(new URL('./', location.href).pathname.length);
  if (FILES.indexOf(path || './') < 0) return;
  // só a cache desta versão: nunca um ficheiro de outra, para a página correr uma versão inteira
  e.respondWith(caches.open(CACHE).then(function (c) {
    return c.match(req, { ignoreSearch: true }).then(function (hit) {
      return hit || fetch(fresh(req.url, 'no-cache')).then(function (res) {
        if (res.ok) c.put(req, res.clone());
        return res;
      });
    });
  }));
});
// A página pergunta que versão este worker traz (app/js/boot/sw-register.js): a resposta é BUILD, e nada mais.
self.addEventListener('message', function (e) {
  if (e.data === 'build' && e.ports && e.ports[0]) e.ports[0].postMessage(BUILD);
});
