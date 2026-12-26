/* Regista o service worker (só em http/https: em file:// não há), para a aplicação abrir sem rede e poder ser instalada.
 * Atualizações: o browser compara o sw.js com o do servidor quando a página abre; este script pede-lhe também que o
 * faça quando a página volta a ficar visível e de hora a hora, para que uma aplicação instalada e deixada aberta saiba
 * de uma versão nova. Um sw.js novo toma conta da página aberta de imediato (skipWaiting, clients.claim); se a versão
 * que traz (BUILD) não for a que esta página corre (WF.build), a página é avisada com o evento `wf-update` no
 * documento, uma só vez, e o main.js propõe recarregar. A página arranca da cache do worker, por isso depois de uma
 * publicação a primeira abertura ainda corre a versão anterior e é avisada logo a seguir. O primeiro worker de uma
 * página, ou um que traga a versão que a página já corre (foi lida do servidor antes de haver worker), não diz nada. */
(function () {
  'use strict';
  if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
  var sw = navigator.serviceWorker, running = (window.WF && window.WF.build) || '', controlled = !!sw.controller, told = false;
  var HOUR = 60 * 60 * 1000;

  function ask(worker) {
    if (!worker || told || typeof MessageChannel !== 'function') return;
    var channel = new MessageChannel();
    channel.port1.onmessage = function (e) {
      if (told || typeof e.data !== 'string' || !e.data || e.data === running) return;
      told = true;
      document.dispatchEvent(new CustomEvent('wf-update', { detail: { build: e.data } }));
    };
    worker.postMessage('build', [channel.port2]);
  }
  sw.addEventListener('controllerchange', function () {
    if (!controlled) { controlled = true; return; } // o primeiro worker desta página: não traz outra versão
    ask(sw.controller);
  });

  sw.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
    function check() { if (!told) reg.update().catch(function () { /* sem rede: fica para a próxima */ }); }
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') check(); });
    setInterval(check, HOUR);
  }).catch(function () { /* não é instalável aqui; a página funciona como antes */ });
})();
