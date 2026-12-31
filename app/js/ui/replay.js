/*
 * Reprodução do percurso de uma instância: um token anda pelo diagrama, do arranque à atividade atual, e a vista
 * acompanha-o. O percurso vem de WF.engine.route; aqui só se desenha. O token fica numa camada própria por cima do
 * diagrama e pousa na borda de cima das atividades, para não tapar o nome.
 */
(function () {
  var ui = WF.ui;
  var SPEEDS = [0.5, 1, 2, 4], SPEED_KEY = 'wabs.replaySpeed';
  var PACE = 420;          // unidades do diagrama por segundo
  var MAX_MS = 40000;     // um percurso mais longo do que isto acelera…
  var MAX_FASTER = 3;     // …mas só até aqui, para ainda se conseguir seguir
  var HOLD_MS = 350;      // pausa em cada atividade
  var FLY_MS = 600;       // regresso ao ponto de onde parte outro ramo
  var PLANE_MS = 450;     // pausa ao mudar de plano (interior de um sub-processo)
  var CAMERA_MS = 220;    // atraso da vista em relação ao token
  var END_MS = 4000;      // tempo que o token fica à vista depois de chegar
  var PAD = 40;           // margem (px) à volta do diagrama na deslocação da vista
  var NS = 'http://www.w3.org/2000/svg';

  function svg(name, attrs) {
    var e = document.createElementNS(NS, name);
    Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    return e;
  }
  function dist(a, b) { return Math.hypot(b.x - a.x, b.y - a.y); }
  function pathLength(pts) {
    var len = 0;
    for (var i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]);
    return len;
  }
  function pointAt(pts, s) {
    for (var i = 1; i < pts.length; i++) {
      var l = dist(pts[i - 1], pts[i]);
      if (s <= l && l) return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * s / l, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * s / l };
      s -= l;
    }
    return pts[pts.length - 1];
  }

  // Velocidade escolhida pelo utilizador (multiplicador), guardada entre visitas
  var speed = 1;
  try { var saved = +localStorage.getItem(SPEED_KEY); if (SPEEDS.indexOf(saved) >= 0) speed = saved; } catch (e) { /* sem armazenamento */ }

  /* Seletor da velocidade; muda também a de uma reprodução em curso. */
  ui.replaySpeed = function () {
    var label = WF.i18n.t('Velocidade da reprodução');
    return WF.util.h('select', { class: 'replay-speed', title: label, 'aria-label': label,
      onchange: function (e) {
        speed = +e.target.value;
        try { localStorage.setItem(SPEED_KEY, speed); } catch (err) { /* ignora */ }
      } }, SPEEDS.map(function (v) { return WF.util.h('option', { value: v, selected: v === speed }, v.toLocaleString(WF.i18n.locale()) + '×'); }));
  };

  /*
   * Começa a reproduzir. opts: { graph, route: {steps, current}, onEnd } — onEnd é chamado uma vez, ao chegar ou ao parar.
   * -> { stop } (stop também tira o token que tenha ficado à vista no fim)
   */
  ui.replay = function (viewer, opts) {
    var canvas = viewer.get('canvas'), registry = viewer.get('elementRegistry'), eventBus = viewer.get('eventBus');
    var graph = opts.graph, still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var current = {};
    opts.route.current.forEach(function (id) { current[id] = true; });

    function rest(id) {
      var e = registry.get(id);
      return { x: e.x + e.width / 2, y: graph.nodes[id].kind === 'activity' ? e.y : e.y + e.height / 2 };
    }
    function rootOf(id) { return canvas.findRoot(registry.get(id)); }

    /* ---------- tokens ---------- */
    var layer = canvas.getLayer('wf-token', 1000);
    var group = svg('g', { class: 'wf-tokens' });
    layer.appendChild(group);
    function makeToken(cls) {
      var g = svg('g', { class: 'wf-token ' + cls });
      g.appendChild(svg('circle', { class: 'halo', r: 9 }));
      g.appendChild(svg('circle', { class: 'dot', r: 9 }));
      group.appendChild(g);
      return g;
    }
    // com o diagrama afastado o token mantém o tamanho no ecrã
    function place(g, p) { g.setAttribute('transform', 'translate(' + p.x + ' ' + p.y + ') scale(' + Math.max(1, 1 / canvas.zoom()) + ')'); }
    var token = makeToken('lead'), left = {};   // left: tokens deixados onde o fluxo está parado {id: elemento}
    function leave(id) { if (!left[id]) left[id] = makeToken('left'); }
    function pick(id) { if (left[id]) { left[id].remove(); delete left[id]; } }
    function drawLeft() {
      Object.keys(left).forEach(function (id) {
        left[id].style.display = rootOf(id) === canvas.getRootElement() ? '' : 'none';
        place(left[id], rest(id));
      });
    }

    /* ---------- vista ---------- */
    var following = true, last = null, switching = false;
    // Aproxima a vista do token sem passar os limites do diagrama. Se o utilizador a arrastar, deixa de o seguir.
    function follow(p, dt) {
      var vb = canvas.viewbox();
      if (last && vb.scale === last.scale && (Math.abs(vb.x - last.x) > 0.5 || Math.abs(vb.y - last.y) > 0.5)) following = false;
      if (following && vb.inner && vb.inner.width) {
        var k = dt == null || still ? 1 : 1 - Math.exp(-dt / CAMERA_MS), pad = PAD / vb.scale;
        var axis = function (pos, size, from, length, at) {
          var a = from - pad, b = from + length + pad - size;
          var want = a > b ? pos : at - size / 2;   // cabe todo: só se mexe se não estiver à vista
          return (Math.min(Math.max(a, b), Math.max(Math.min(a, b), want)) - pos) * k;
        };
        var dx = axis(vb.x, vb.width, vb.inner.x, vb.inner.width, p.x), dy = axis(vb.y, vb.height, vb.inner.y, vb.inner.height, p.y);
        if (Math.abs(dx) * vb.scale > 0.05 || Math.abs(dy) * vb.scale > 0.05) canvas.scroll({ dx: -dx * vb.scale, dy: -dy * vb.scale });
      }
      last = canvas.viewbox();
    }
    function showRoot(root) {
      if (root === canvas.getRootElement()) return false;
      switching = true;
      canvas.setRootElement(root);
      switching = false;
      last = null;
      return true;
    }
    // Mudar de plano à mão (migalhas do diagrama, escolha de um elemento) termina a reprodução
    function onRoot() { if (!switching) stop(); }

    /* ---------- percurso ---------- */
    // Um elemento sem forma no diagrama não se consegue mostrar: o passo é saltado
    var steps = opts.route.steps.filter(function (s) { return registry.get(s.to); });
    var legs = [], prev = '';
    steps.forEach(function (s) {
      if (!prev) { legs.push({ to: s.to, pts: [rest(s.to)], ms: 0, hold: HOLD_MS }); prev = s.to; return; }
      if (s.from !== prev && s.via !== 'jump' && registry.get(s.from)) {
        legs.push({ from: prev, to: s.from, pts: [rest(prev), rest(s.from)], split: true, hold: 0 });
        prev = s.from;
      }
      var edge = s.via === 'flow' && prev === s.from && registry.get(s.flow);
      var walk = edge || s.via === 'boundary';
      legs.push({ from: prev, to: s.to, pts: [rest(prev)].concat(edge && edge.waypoints || [], [rest(s.to)]), walk: walk, split: s.via === 'jump',
        hold: graph.nodes[s.to].kind === 'activity' ? HOLD_MS : 0 });
      prev = s.to;
    });
    var total = 0;
    legs.forEach(function (l) {
      l.len = pathLength(l.pts);
      if (l.walk) l.ms = l.len / PACE * 1000;
      else if (l.from) l.ms = FLY_MS;
      total += l.ms + l.hold;
    });
    var rate = Math.min(MAX_FASTER, Math.max(1, total / MAX_MS));

    var stopped = false, ended = false, timer = 0, index = -1, spent = 0, leg = null, before = 0;
    function finish() { if (!ended) { ended = true; eventBus.off('root.set', onRoot); opts.onEnd(); } }
    function stop() {
      if (stopped) return;
      stopped = true;
      clearTimeout(timer);
      group.remove();
      finish();
    }
    function begin(l) {
      if (l.from) {
        // ao partir para outro ramo, fica um token onde o fluxo está parado ou à espera dos outros ramos
        if (current[l.from] || (l.split && graph.nodes[l.from].kind === 'and')) leave(l.from);
        else pick(l.from);
      }
      if (showRoot(rootOf(l.to))) { l.pts = [rest(l.to)]; l.len = 0; l.ms = PLANE_MS; l.snap = true; }
      token.classList.toggle('flying', !!l.from && !l.walk);
    }
    function arrive() {
      pick(leg.to);
      token.classList.remove('flying');
      opts.route.current.forEach(function (id) { if (id !== leg.to && registry.get(id)) leave(id); });
      group.classList.add('arrived');
      finish();
      timer = setTimeout(stop, END_MS);
    }
    function frame(now) {
      if (stopped) return;
      if (!canvas.getContainer().isConnected) { stop(); return; }
      var dt = Math.min(100, before ? now - before : 0), at;   // num separador escondido o tempo não conta
      before = now;
      if (!ended) {
        spent += dt * rate * speed;
        while (!leg || spent >= leg.ms + leg.hold) {
          if (index === legs.length - 1) { arrive(); break; }
          if (leg) spent -= leg.ms + leg.hold;
          leg = legs[++index];
          begin(leg);
          if (stopped) return;
          if (leg.snap || index === 0) follow(leg.pts[0]);
        }
      }
      var s = leg.ms ? Math.min(1, spent / leg.ms) : 1;
      if (still) s = 1;
      else if (!leg.walk) s = s * s * (3 - 2 * s);
      at = pointAt(leg.pts, leg.len * s);
      follow(at, dt * speed);   // mais depressa, a vista também tem de acompanhar mais depressa
      place(token, at);
      drawLeft();
      requestAnimationFrame(frame);
    }

    canvas.wfPan = null;   // uma deslocação a meio não disputa a vista
    eventBus.on('root.set', onRoot);
    requestAnimationFrame(frame);
    return { stop: stop };
  };
})();
