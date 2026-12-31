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
  var SWEEP_MS = 5000;    // pausa extra numa atividade, na proporção do tempo que ela ocupou
  var ACTIVITY_SLOW = 2;  // o tempo nas atividades corre a metade da velocidade da deslocação do token
  var LANES = 5;          // linhas da linha temporal (atividades em paralelo)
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

  // Datas de um passo do percurso (ms); null se o elemento não tem data própria (fica com a do anterior)
  function stepTimes(s) {
    var arrive = Date.parse(s.arrive || ''), leave = Date.parse(s.leave || '');
    if (isNaN(arrive)) return { arrive: null, leave: null };
    return { arrive: arrive, leave: isNaN(leave) ? arrive : Math.max(arrive, leave) };
  }

  /* As barras das atividades (todas as passagens) e o intervalo total (ms). */
  function times(opts) {
    var inst = opts.inst, now = Date.now();
    var ms = function (iso) { var v = Date.parse(iso || ''); return isNaN(v) ? null : v; };
    var tl = WF.engine.timeline(opts.graph, opts.wf, inst, WF.util.nowIso(), opts.called);
    var bars = [], all = [ms(inst.created)];
    tl.rows.forEach(function (r) {
      r.segments.forEach(function (g) {
        var a = ms(g.start), b = g.end ? ms(g.end) : now;
        if (a === null || b === null) return;
        bars.push({ id: r.id, name: r.name, pass: g.pass, start: a, end: Math.max(a, b) });
        all.push(a, b);
      });
    });
    opts.route.steps.forEach(function (s) { var x = stepTimes(s); all.push(x.arrive, x.leave); });
    all = all.filter(function (v) { return v !== null; });
    var t0 = all.length ? Math.min.apply(null, all) : now, t1 = all.length ? Math.max.apply(null, all) : now;
    if (opts.route.current.length) t1 = Math.max(t1, now);
    return { bars: bars.sort(function (a, b) { return a.start - b.start; }), t0: t0, t1: Math.max(t1, t0 + 1) };
  }

  /* A linha temporal, à largura do diagrama. Tudo em percentagens: acompanha a janela e o painel sem recalcular. */
  function timeBar(host, time, onClose) {
    var h = WF.util.h, t = WF.i18n.t;
    var day = function (ms) { return ui.fmtDay(WF.util.localDate(new Date(ms).toISOString())); };
    var pct = function (ms) { return Math.max(0, Math.min(100, (ms - time.t0) / (time.t1 - time.t0) * 100)); };
    var ends = [], els = [];
    var bars = time.bars.map(function (b) {
      var lane = 0;
      while (lane < ends.length && ends[lane] > b.start) lane++;
      lane = Math.min(lane, LANES - 1);
      ends[lane] = b.end;
      var el = h('div', { class: 'replay-bar', title: b.name + ': ' + day(b.start) + ' – ' + day(b.end),
        style: 'left:' + pct(b.start) + '%;width:' + (pct(b.end) - pct(b.start)) + '%;top:' + (lane * 8) + 'px' });
      els.push({ id: b.id, pass: b.pass, el: el });
      return el;
    });
    var done = h('div', { class: 'replay-done' }), cursor = h('div', { class: 'replay-cursor' });
    var label = h('span', { class: 'replay-label' }), date = h('b'), name = h('span');
    label.append(date, ' ', name);
    var track = h('div', { class: 'replay-track', style: 'height:' + Math.max(1, ends.length) * 8 + 'px' }, done, bars, cursor);
    var box = h('div', { class: 'replay-timeline' },
      h('div', { class: 'replay-head' }, label),
      track,
      h('div', { class: 'replay-axis' }, [0, 0.25, 0.5, 0.75, 1].map(function (f) {
        return h('span', { style: 'left:' + f * 100 + '%;transform:translateX(' + -f * 100 + '%)' }, day(time.t0 + f * (time.t1 - time.t0)));
      })),
      h('button', { type: 'button', class: 'link replay-close', title: t('Fechar'), 'aria-label': t('Fechar'), onclick: onClose }, '×'));
    host.appendChild(box);
    var lastDate = null;
    return {
      height: function () { return box.offsetHeight; },
      // pass: a passagem do passo; as barras de outra passagem da mesma atividade não se acendem
      show: function (ms, id, pass, text) {
        var p = pct(ms), d = day(ms);
        cursor.style.left = done.style.width = p + '%';
        label.style.left = p + '%';
        label.style.transform = 'translateX(' + -p + '%)';   // nunca sai pelas bordas
        if (d !== lastDate) date.textContent = lastDate = d;
        if (name.textContent !== text) name.textContent = text;
        els.forEach(function (b) {
          var mine = b.id === id && (b.pass === undefined || b.pass === pass);
          b.el.classList.toggle('now', mine);
          if (mine) b.el.classList.add('on');
        });
      },
      remove: function () { box.remove(); }
    };
  }

  /*
   * Começa a reproduzir. opts: { graph, wf, inst, called, host, route: {steps, current}, onEnd } — onEnd é chamado uma vez,
   * ao chegar ou ao parar. `host` recebe a linha temporal.
   * -> { stop } (stop também tira o token e a linha temporal, que no fim ficam à vista)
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
        var covered = (bar.height() + 56) / vb.scale;   // a linha temporal tapa o fundo do diagrama
        var dx = axis(vb.x, vb.width, vb.inner.x, vb.inner.width, p.x), dy = axis(vb.y, Math.max(1, vb.height - covered), vb.inner.y, vb.inner.height, p.y);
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
    var legs = [], prev = '', seen = {};   // seen: as datas da última passagem do token por cada elemento
    steps.forEach(function (s) {
      var when = stepTimes(s), pass = s.pass;
      if (!prev) { legs.push({ to: s.to, pts: [rest(s.to)], ms: 0, hold: HOLD_MS, at: when, pass: pass }); prev = s.to; seen[s.to] = when; return; }
      if (s.from !== prev && s.via !== 'jump' && registry.get(s.from)) {
        legs.push({ from: prev, to: s.from, pts: [rest(prev), rest(s.from)], split: true, hold: 0, at: seen[s.from] || { arrive: null, leave: null }, pass: pass });
        prev = s.from;
      }
      var edge = s.via === 'flow' && prev === s.from && registry.get(s.flow);
      var walk = edge || s.via === 'boundary';
      legs.push({ from: prev, to: s.to, pts: [rest(prev)].concat(edge && edge.waypoints || [], [rest(s.to)]), walk: walk, split: s.via === 'jump', exit: s.via === 'exit',
        hold: graph.nodes[s.to].kind === 'activity' ? HOLD_MS : 0, at: when, pass: pass });
      prev = s.to;
      seen[s.to] = when;
    });
    var time = times(opts), span = time.t1 - time.t0, clock = time.t0;
    var total = 0;   // sem o abrandamento das atividades, para este não acelerar a deslocação nos percursos longos
    legs.forEach(function (l) {
      var at = l.at, back = l.split;
      // datas do passo: from→arrive enquanto anda, arrive→leave durante a pausa
      l.fromT = clock;
      l.arriveT = (back ? at.leave : at.arrive);
      if (l.arriveT === null) l.arriveT = clock;
      l.leaveT = at.leave === null ? l.arriveT : at.leave;
      clock = l.leaveT;
      if (l.hold) l.hold += SWEEP_MS * Math.max(0, Math.min(1, (l.leaveT - l.arriveT) / span));
      l.len = pathLength(l.pts);
      if (l.walk) l.ms = l.len / PACE * 1000;
      else if (l.from) l.ms = FLY_MS;
      total += l.ms + l.hold;
      if (!l.split && graph.nodes[l.to].kind === 'activity') l.hold *= ACTIVITY_SLOW;
    });
    var rate = Math.min(MAX_FASTER, Math.max(1, total / MAX_MS));

    var stopped = false, ended = false, index = -1, spent = 0, leg = null, before = 0;
    var bar = timeBar(opts.host, time, function () { stop(); });
    function finish() { if (!ended) { ended = true; following = false; opts.onEnd(); } }
    function stop() {
      if (stopped) return;
      stopped = true;
      eventBus.off('root.set', onRoot);
      group.remove();
      bar.remove();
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
    }
    // Data e nome correspondentes à posição atual do token
    function showTime(moved) {
      var ms;
      if (spent < leg.ms) ms = leg.fromT + (leg.arriveT - leg.fromT) * moved;
      else ms = leg.arriveT + (leg.leaveT - leg.arriveT) * (leg.hold ? Math.min(1, (spent - leg.ms) / leg.hold) : 1);
      var id = spent < leg.ms ? '' : leg.to;
      // no fim de um percurso com atividades em curso, a data é a de hoje
      if (index === legs.length - 1 && spent >= leg.ms + leg.hold && current[leg.to]) ms = time.t1;
      var name = id && graph.nodes[id].name || '';
      if (opts.inst.passes) name = [WF.i18n.t('{n}.ª passagem', { n: leg.pass }), name].filter(Boolean).join(' · ');
      bar.show(ms, id, leg.pass, name);
    }
    function frame(now) {
      if (stopped) return;
      if (!canvas.getContainer().isConnected) { stop(); return; }
      var dt = Math.min(100, before ? now - before : 0), at;   // num separador escondido o tempo não conta
      before = now;
      if (!ended) {
        spent += dt * rate * speed;
        while (!leg || spent >= leg.ms + leg.hold) {
          if (index === legs.length - 1) {
            follow(leg.pts[leg.pts.length - 1]);
            showTime(1);
            arrive();
            break;
          }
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
      if (!ended) showTime(s);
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
