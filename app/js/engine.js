/*
 * Motor: deriva o estado de uma instância a partir de (grafo do workflow + configuração + factos da instância)
 * e aplica ações (redutores puros que devolvem uma nova instância).
 * A instância nunca guarda "posição atual": só factos (concluída, marcada, decisão).
 *
 * Sub-processo seguido (nó com `follow`, ver bpmn-graph.scope): entra-se no interior ao alcançá-lo e a
 * conclusão é derivada (`auto`) quando nada lá dentro está em curso. Um facto `done` no próprio
 * sub-processo (forçado, saltado, interrompido, ou anterior a ser seguido) fecha o interior (`closedBy`).
 */
(function (root, factory) {
  var node = typeof require === 'function' && typeof module === 'object';
  var api = factory(node ? require('./model.js') : root.WF.model, node ? require('./util.js') : root.WF.util, node ? require('./i18n.js') : root.WF.i18n, node ? require('./formula.js') : root.WF.formula);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.WF = root.WF || {}).engine = api;
})(typeof self !== 'undefined' ? self : globalThis, function (model, util, i18n, F) {
  var t = i18n.t;

  /* ------------------------------ condições ------------------------------ */

  // Concluível quando todos os entregáveis obrigatórios estão marcados
  function ruleOk(reqChecked, reqTotal) { return reqChecked >= reqTotal; }

  function ruleText(reqChecked, reqTotal) {
    return reqTotal ? t('Obrigatórios: {checked}/{total} marcados', { checked: reqChecked, total: reqTotal }) : t('Sem entregáveis obrigatórios');
  }

  /*
   * Valores calculados por fórmula: {atividade: {entregável: valor canónico}}.
   * Uma variável vale o valor registado (se houver) ou, senão, o resultado da sua fórmula;
   * por isso as fórmulas podem encadear-se. Ciclos e variáveis em falta dão "sem valor calculado".
   */
  function computeCalc(graph, wfActs, facts, created) {
    var today = created ? util.localDate(created) : '';
    var entries = [], byVar = {};
    Object.keys(graph.nodes).forEach(function (aid) {
      var n = graph.nodes[aid];
      if (n.kind !== 'activity' || n.follow || callOf(n, wfActs[aid])) return;
      model.effectiveInputs(wfActs[aid], n.dataInputs).forEach(function (i) {
        if (!i.variable && !i.formula && i.type !== 'today') return;
        var c = ((facts[aid] || {}).checks || {})[i.id];
        var e = { aid: aid, i: i, stored: c && c.value ? String(c.value) : '', state: 0, num: undefined, calcNum: undefined };
        if (i.formula) { try { e.parsed = F.parse(i.formula); } catch (x) { e.parsed = null; } }
        entries.push(e);
        if (i.variable && !byVar[i.variable]) byVar[i.variable] = e;
      });
    });
    function calcOf(e) {
      if (!e.parsed) return e.i.type === 'today' && today ? F.toNum('date', today) : undefined;
      var r = F.evaluate(e.parsed.ast, function (name) { var o = byVar[name]; return o ? resolve(o) : undefined; });
      return r === null ? undefined : r;
    }
    function resolve(e) {
      if (e.state === 2) return e.num;
      if (e.state === 1) return undefined; // ciclo
      e.state = 1;
      var stored = F.toNum(e.i.type, e.stored);
      e.num = stored !== undefined ? stored : calcOf(e);
      e.state = 2;
      return e.num;
    }
    var out = {};
    entries.forEach(function (e) {
      if (!e.parsed && e.i.type !== 'today') return;
      e.state = 0; // recalcular a fórmula própria contra os restantes (cortando ciclos pelo valor registado)
      e.state = 1;
      var v = calcOf(e);
      e.state = 0;
      var canon = v === undefined ? '' : F.fromNum(e.i.type, v);
      if (canon) (out[e.aid] = out[e.aid] || {})[e.i.id] = canon;
    });
    return out;
  }

  /* ------------------------------ prazos ------------------------------ */

  // Datas com variável, como as veem os prazos: {nome: 'AAAA-MM-DD'} (o valor registado ou, senão, o da fórmula)
  function dateVars(graph, wfActs, facts, created) {
    var calc = computeCalc(graph, wfActs, facts, created), out = {}, seen = {};
    Object.keys(graph.nodes).forEach(function (aid) {
      var n = graph.nodes[aid];
      if (n.kind !== 'activity' || n.follow || callOf(n, wfActs[aid])) return;
      model.effectiveInputs(wfActs[aid], n.dataInputs).forEach(function (i) {
        if (!i.variable || seen[i.variable]) return; // como nas fórmulas: vale a primeira definição
        seen[i.variable] = true;
        if (i.type !== 'date' && i.type !== 'today') return;
        var c = ((facts[aid] || {}).checks || {})[i.id];
        var v = (c && c.value) || (calc[aid] && calc[aid][i.id]) || '';
        if (F.toNum('date', v) !== undefined) out[i.variable] = v;
      });
    });
    return out;
  }

  /*
   * Prazo de cada atividade com `deadline` configurado: {aid: {due:'AAAA-MM-DD', estimated, warnFrom}}.
   * Base: início da instância (sem `after`); data real de conclusão da referência (basis 'actual' e concluída);
   * senão o prazo calculado da referência (estimado se basis 'actual' ou se o da referência for estimado).
   * Com `before`, o prazo é a base menos o período (antes dela), em vez de mais.
   * `after` começado por '$' refere a variável de uma data: a base é o valor dela nesta instância.
   * Sem base (referência inexistente, sem prazo ou ciclo) → a atividade fica sem prazo.
   * doneOf(aid) — data de conclusão efetiva (opcional; por omissão, a dos factos).
   */
  function computeDeadlines(graph, wfActs, instance, doneOf) {
    var facts = instance.activities || {}, memo = {}, state = {}, vars = null;
    doneOf = doneOf || function (aid) { return facts[aid] && facts[aid].done; };
    function isAct(id) { return graph.nodes[id] && graph.nodes[id].kind === 'activity'; }
    function resolve(aid) {
      if (state[aid] === 2) return memo[aid];
      if (state[aid] === 1) return null; // ciclo
      state[aid] = 1;
      var r = null, d = wfActs[aid] && wfActs[aid].deadline;
      if (d && isAct(aid)) {
        var base = '', est = false;
        if (!d.after) base = instance.created ? util.localDate(instance.created) : '';
        else if (d.after.charAt(0) === '$') {
          vars = vars || dateVars(graph, wfActs, facts, instance.created);
          base = vars[d.after.slice(1)] || '';
        }
        else if (isAct(d.after)) {
          var refDone = doneOf(d.after);
          if (d.basis === 'actual' && refDone) base = util.localDate(refDone);
          else {
            var ref = resolve(d.after);
            if (ref) { base = ref.due; est = d.basis === 'actual' || ref.estimated; }
          }
        }
        var due = base ? util.addPeriod(base, d.before ? -d.amount : d.amount, d.unit) : '';
        if (due) r = { due: due, estimated: est, warnFrom: d.warn > 0 ? util.addPeriod(due, -d.warn, d.warnUnit) : '' };
      }
      memo[aid] = r;
      state[aid] = 2;
      return r;
    }
    var out = {};
    Object.keys(wfActs || {}).forEach(function (aid) { var r = resolve(aid); if (r) out[aid] = r; });
    return out;
  }

  // Vencimento de um timer de fronteira: início real da atividade + duração, ou + fração do prazo ('' se desconhecido)
  function timerDueOf(cfg, startIso, deadline) {
    if (!cfg || !startIso) return '';
    var start = util.localDate(startIso);
    if (!start) return '';
    if (cfg.fraction) {
      var p = String(cfg.fraction).split('/'), num = +p[0], den = +p[1];
      if (!deadline || !(num > 0) || !(den > 0)) return '';
      var span = util.diffDays(start, deadline.due);
      if (isNaN(span)) return '';
      // início depois do prazo: a fração conta a partir do início (não há intervalo negativo)
      return util.addPeriod(start, Math.round(Math.max(0, span) * num / den), 'days');
    }
    return util.addPeriod(start, cfg.amount, cfg.unit || 'days');
  }

  function blankActivity() { return { done: '', forced: false, skipped: false, checks: {} }; }

  /* ------------------------------ sub-processos seguidos ------------------------------ */

  // Por onde começa o interior: eventos de início ou, na falta deles, os nós sem entradas
  function innerStarts(graph, sid) {
    var kids = graph.nodes[sid].children || [];
    var starts = kids.filter(function (k) { return graph.nodes[k].kind === 'start'; });
    return starts.length ? starts : kids.filter(function (k) {
      var n = graph.nodes[k];
      return n.kind !== 'boundary' && !n.eventTriggered && !n.incoming.length;
    });
  }

  // Sub-processo (o mais exterior) com facto `done` que contém o nó; '' se nenhum
  function closedBy(graph, facts, id) {
    var out = '';
    for (var p = graph.nodes[id].parent; p; p = graph.nodes[p].parent) if (facts[p] && facts[p].done) out = p;
    return out;
  }

  /* ------------------------------ atividades de chamada ------------------------------ */

  // Id do workflow chamado por uma atividade de chamada configurada ('' se for uma atividade comum)
  function callOf(node, cfg) { return node.type === 'callActivity' && cfg && cfg.calls || ''; }

  // Momento em que uma instância derivada terminou: a última conclusão, decisão ou disparo do caminho seguido
  function finishedAt(d, instance) {
    var out = { at: '', dayOnly: false };
    Object.keys(d.nodes).forEach(function (id) {
      var s = d.nodes[id], at = '', day = false;
      if (s.status !== 'done') return;
      if (s.kind === 'activity') { at = s.done; day = s.doneDayOnly; }
      else if (s.kind === 'xor' && s.decision) { at = decisionAt(instance, id); day = !!(instance.gatewayDayOnly || {})[id]; }
      else if (s.kind === 'boundary') { at = s.firedAt; day = s.firedDayOnly; }
      else if (s.kind === 'end') { at = s.at; day = s.atDayOnly; }
      if (at > out.at) out = { at: at, dayOnly: !!day };
    });
    if (!out.at) out.at = instance.updated || instance.created || '';
    return out;
  }

  /*
   * Estado das instâncias chamadas por `instance`, para o 4.º argumento de derive():
   * {atividade: {workflow, instance, exists, title, status, done, doneDayOnly, loop?}}.
   * lookup(workflow, id) -> {graph, wf, inst} ou null. Uma instância chamada pode chamar outras (recursivo);
   * uma ligação que volta a uma instância do próprio caminho fica sem estado, com `loop`.
   */
  function resolveCalled(instance, lookup, path) {
    var out = {}, facts = instance.activities || {};
    path = (path || []).concat(instance.workflow + '/' + instance.id);
    Object.keys(facts).forEach(function (aid) {
      var l = facts[aid].called;
      if (!l) return;
      var r = out[aid] = { workflow: l.workflow, instance: l.instance, exists: false, title: '', status: '', done: '', doneDayOnly: false };
      var hit = lookup(l.workflow, l.instance);
      if (!hit || !hit.inst) return;
      r.exists = true;
      r.title = hit.inst.title || l.instance;
      var key = l.workflow + '/' + l.instance;
      if (path.indexOf(key) >= 0) { r.loop = true; return; }
      if (!hit.graph) return;
      var d = derive(hit.graph, hit.wf, hit.inst, resolveCalled(hit.inst, lookup, path.concat(key)));
      r.status = d.status;
      if (d.status === 'done') { var f = finishedAt(d, hit.inst); r.done = f.at; r.doneDayOnly = f.dayOnly; }
    });
    return out;
  }

  /* ------------------------------ derivação ------------------------------ */

  // called (opcional): estado das instâncias chamadas (resolveCalled). Sem ele, uma chamada nunca conta como terminada.
  function derive(graph, workflow, instance, called) {
    var wfActs = (workflow && workflow.activities) || {};
    var facts = instance.activities || {};
    var decisions = instance.gateways || {};
    var fires = instance.boundaries || {};
    var st = {};
    var calcAll = computeCalc(graph, wfActs, facts, instance.created);

    Object.keys(graph.nodes).forEach(function (id) {
      var n = graph.nodes[id];
      var s = { id: id, kind: n.kind, type: n.type, name: n.name, status: 'pending', reached: false };
      if (n.parent) { s.parent = n.parent; s.closedBy = closedBy(graph, facts, id); }
      if (n.kind === 'activity') {
        var cfg = wfActs[id];
        var f = facts[id] || blankActivity();
        var calls = callOf(n, cfg);
        var inputs = n.follow || calls ? [] : model.effectiveInputs(cfg, n.dataInputs);
        var checks = f.checks || {};
        var counted = inputs;
        var checked = counted.filter(function (i) { return checks[i.id] && checks[i.id].checked; }).length;
        s.inputs = inputs;
        s.calc = calcAll[id] || {};
        s.checks = checks;
        s.checked = checked;
        s.total = counted.length;
        var req = counted.filter(function (i) { return i.required; });
        var reqChecked = req.filter(function (i) { return checks[i.id] && checks[i.id].checked; }).length;
        s.requiredTotal = req.length;
        s.requiredChecked = reqChecked;
        s.ruleOk = ruleOk(reqChecked, req.length);
        s.ruleText = ruleText(reqChecked, req.length);
        s.done = f.done || '';
        s.doneDayOnly = !!(f.done && f.doneDayOnly);   // só o dia foi indicado (hora assumida: 12:00)
        s.forced = !!(f.done && f.forced);
        s.skipped = !!(f.done && f.skipped);
        s.ahead = false;
        s.stale = !!f.done && !s.ruleOk && !s.forced;
        s.deadline = null; // calculado depois da travessia
        var ref = (cfg && cfg.deadline && cfg.deadline.after) || '';
        s.deadlineVar = ref.charAt(0) === '$' ? ref.slice(1) : '';
        if (n.follow) { s.follow = true; s.auto = false; s.innerDone = 0; s.innerTotal = 0; }
        if (calls) {
          s.calls = calls; s.auto = false; s.called = null; s.calledPast = (f.calledPast || []).slice();
          if (f.called) {
            var res = (called || {})[id];
            // um estado de outra ligação (a anterior) não serve
            if (!res || res.workflow !== f.called.workflow || res.instance !== f.called.instance) res = null;
            s.called = Object.assign({ status: '' }, res || f.called);
            // conclusão derivada: a da instância chamada, nunca antes do início; um facto (forçar, saltar, interromper) prevalece
            if (!f.done && s.called.status === 'done') {
              var since = startOf(instance, id), late = !!since && since > s.called.done;
              s.done = late ? since : s.called.done;
              s.doneDayOnly = late ? !!f.startedDayOnly : !!s.called.doneDayOnly;
              s.auto = true;
            }
          }
        }
        s.reachable = false;
        // responsáveis: os da instância, se definidos ([] = ninguém), senão os habituais do workflow
        s.departments = ((cfg && cfg.departments) || []).slice();
        s.assigneesOverridden = Array.isArray(f.assignees);
        s.assignees = (s.assigneesOverridden ? f.assignees : (cfg && cfg.assignees) || []).slice();
      }
      if (n.kind === 'boundary') {
        s.attachedTo = n.attachedTo; s.interrupting = n.interrupting; s.trigger = n.trigger;
        s.firedAt = fires[id] || ''; s.armed = false; s.timerDue = '';
        s.firedDayOnly = !!(s.firedAt && (instance.boundaryDayOnly || {})[id]);
        s.timer = null; s.timerStart = ''; s.timerSpan = null; // como se calcula o vencimento
      }
      if (n.kind === 'xor') { s.decision = decisions[id] || ''; s.awaitingDecision = false; }
      st[id] = s;
    });

    function boundariesOf(aid) {
      return Object.keys(graph.nodes).filter(function (b) { return graph.nodes[b].kind === 'boundary' && graph.nodes[b].attachedTo === aid; });
    }

    var fired = {}, arrivals = {}, takenFlows = {}, queue = [], entered = [], innerWarnings = [];

    function fire(id, outs) {
      fired[id] = true;
      st[id].status = 'done';
      if (st[id].kind === 'xor') st[id].awaitingDecision = false;
      outs.forEach(function (f) { queue.push(f); });
    }

    function evaluate(id) {
      var n = graph.nodes[id], s = st[id];
      switch (n.kind) {
        case 'activity':
          var bds = boundariesOf(id);
          var cut = bds.filter(function (b) { return st[b].firedAt && st[b].interrupting; });
          if (s.done) {
            if (cut.length) { s.interrupted = true; fire(id, []); } // interrompida: o fluxo normal não segue
            else fire(id, n.outgoing);
          } else {
            s.status = 'active';
            if (n.follow) { entered.push(id); innerStarts(graph, id).forEach(function (k) { st[k].reached = true; if (!fired[k]) evaluate(k); }); }
          }
          bds.forEach(function (b) {
            if (st[b].firedAt) { st[b].reached = true; if (!fired[b]) fire(b, graph.nodes[b].outgoing); }
            else if (s.status === 'active') st[b].armed = true;
          });
          break;
        case 'xor':
          if (n.outgoing.length <= 1) { fire(id, n.outgoing); break; }
          if (s.decision && n.outgoing.indexOf(s.decision) >= 0) fire(id, [s.decision]);
          else { s.status = 'active'; s.awaitingDecision = true; }
          break;
        case 'and':
          if (Object.keys(arrivals[id] || {}).length >= n.incoming.length) fire(id, n.outgoing);
          else s.status = 'waiting';
          break;
        default: // start, end, pass
          fire(id, n.outgoing);
      }
    }

    Object.keys(graph.nodes).forEach(function (id) {
      if (graph.nodes[id].kind === 'start' && !graph.nodes[id].parent) { st[id].reached = true; fire(id, graph.nodes[id].outgoing); }
    });
    function drain() {
      while (queue.length) {
        var fid = queue.shift();
        var target = graph.flows[fid].target;
        takenFlows[fid] = true;
        (arrivals[target] = arrivals[target] || {})[fid] = true;
        st[target].reached = true;
        if (!fired[target]) evaluate(target);
      }
    }

    // Terminou: nada em curso nem à espera no interior, e disparou algum nó sem saídas
    function innerFinished(sid) {
      var kids = graph.nodes[sid].children;
      return !kids.some(function (k) { return st[k].status === 'active' || st[k].status === 'waiting'; }) &&
        kids.some(function (k) { return fired[k] && graph.nodes[k].kind !== 'boundary' && !graph.nodes[k].outgoing.length; });
    }
    // Data de conclusão derivada: a última conclusão ou decisão do interior, nunca antes do início
    function innerDoneAt(sid) {
      var at = startOf(instance, sid);
      graph.nodes[sid].children.forEach(function (k) {
        var s = st[k];
        if (s.status !== 'done') return;
        var x = s.kind === 'activity' ? s.done : s.kind === 'xor' && s.decision ? decisionAt(instance, k) : s.kind === 'end' ? (instance.endDates || {})[k] || '' : '';
        if (x > at) at = x;
      });
      return at || instance.created || util.nowIso();
    }

    drain();
    for (var again = true; again;) {
      again = false;
      entered.slice().forEach(function (sid) {
        if (fired[sid] || !innerFinished(sid)) return;
        st[sid].done = innerDoneAt(sid);
        st[sid].doneDayOnly = graph.nodes[sid].children.some(function (k) {
          return st[k].doneDayOnly ? st[k].done === st[sid].done
            : !!(instance.gatewayDayOnly || {})[k] && st[k].status === 'done' && decisionAt(instance, k) === st[sid].done;
        });
        st[sid].auto = true;
        boundariesOf(sid).forEach(function (b) { st[b].armed = false; });
        fire(sid, graph.nodes[sid].outgoing);
        drain();
        again = true;
      });
    }
    // Interior bloqueado: não terminou e nada lá dentro pode avançar (de dentro para fora)
    entered.slice().reverse().forEach(function (sid) {
      if (fired[sid] || graph.nodes[sid].children.some(function (k) { return st[k].status === 'active'; })) return;
      st[sid].status = 'waiting';
      innerWarnings.push({ element: sid, message: t('O sub-processo «{name}» não tem nada em curso nem chegou ao fim.', { name: st[sid].name || sid }) });
    });
    // Interior fechado: não corre, mas o que já estava concluído continua a mostrar-se concluído
    Object.keys(st).forEach(function (id) {
      if (st[id].closedBy && st[id].kind === 'activity' && st[id].done) st[id].status = 'done';
    });

    // Eventos de fim alcançados: `reachedAt` é quando o fluxo lá chegou; `at` é a data indicada à mão, se não for anterior
    function arrived(id, seen) {
      var out = { at: '', dayOnly: false };
      (graph.nodes[id].incoming || []).forEach(function (fid) {
        if (!takenFlows[fid]) return;
        var k = graph.flows[fid].source, s = st[k], x = null;
        if (s.kind === 'start') x = { at: instance.created || '', dayOnly: !!instance.createdDayOnly };
        else if (s.kind === 'activity' && s.done) x = { at: s.done, dayOnly: s.doneDayOnly };
        else if (s.kind === 'boundary') x = { at: s.firedAt, dayOnly: s.firedDayOnly };
        else if (s.kind === 'xor' && s.decision) x = { at: decisionAt(instance, k), dayOnly: !!(instance.gatewayDayOnly || {})[k] };
        else if (!seen[k]) { seen[k] = true; x = arrived(k, seen); }
        if (x && x.at > out.at) out = x;
      });
      return out;
    }
    Object.keys(st).forEach(function (id) {
      var s = st[id];
      if (s.kind !== 'end' || s.status !== 'done') return;
      var x = arrived(id, {}), set = (instance.endDates || {})[id] || '', day = !!(instance.endDayOnly || {})[id];
      s.reachedAt = x.at; s.reachedDayOnly = !!x.dayOnly;
      var use = !!set && !(x.at && earlier(set, x.at, day || x.dayOnly));
      s.at = use ? set : x.at; s.atDayOnly = use ? day : !!x.dayOnly;
    });

    var deadlines = computeDeadlines(graph, wfActs, instance, function (id) { return st[id].done; });
    Object.keys(deadlines).forEach(function (id) { st[id].deadline = deadlines[id]; });

    var hasActive = false, endFired = false, waiting = [];
    var summary = { activities: 0, done: 0, active: [] };
    Object.keys(st).forEach(function (id) {
      var s = st[id];
      if (s.kind === 'activity') {
        if (!s.follow) { // um sub-processo seguido conta pelas atividades do interior
          summary.activities++;
          if (s.status === 'done') summary.done++;
          if (s.status === 'active') summary.active.push(id);
          for (var p = s.parent; p; p = st[p].parent) { st[p].innerTotal++; if (s.status === 'done') st[p].innerDone++; }
        }
        if (!s.reached && s.done && !s.closedBy) s.ahead = true;
      }
      if (s.status === 'active') hasActive = true;
      if (s.status === 'waiting') waiting.push(id);
      if (s.kind === 'end' && !s.parent && s.status === 'done') endFired = true;
    });

    // Alcançáveis: o que vai ser executado a partir das atividades ativas/à espera. Só se alarma o que é certo:
    // um gateway exclusivo ainda por decidir não se atravessa (os ramos não são prováveis até à decisão), e um
    // evento de fronteira armado só conta se já disparou. Com decisão gravada segue-se só o fluxo escolhido.
    var reach = {}, stack = [];
    Object.keys(st).forEach(function (id) {
      if (st[id].status === 'active' || st[id].status === 'waiting') { reach[id] = true; stack.push(id); }
    });
    while (stack.length) {
      var cur = stack.pop(), gn = graph.nodes[cur], outs = gn.outgoing;
      if (gn.kind === 'xor' && outs.length > 1) { // com uma só saída é uma junção: não há nada a decidir
        if (!(st[cur].decision && outs.indexOf(st[cur].decision) >= 0)) outs = [];
        else outs = [st[cur].decision];
      }
      if (gn.kind === 'boundary' && !st[cur].firedAt) outs = [];
      var nexts = outs.map(function (fid) { return graph.flows[fid].target; });
      if (gn.kind === 'activity') nexts = nexts.concat(boundariesOf(cur));
      if (gn.follow && !st[cur].reached && !st[cur].done) nexts = nexts.concat(innerStarts(graph, cur));
      nexts.forEach(function (nid) { if (!reach[nid]) { reach[nid] = true; stack.push(nid); } });
    }
    var wfTimers = (workflow && workflow.timers) || {};
    Object.keys(st).forEach(function (id) {
      var s = st[id];
      if (s.kind === 'activity') s.reachable = !!reach[id];
      if (s.kind === 'boundary' && s.trigger === 'timer' && st[s.attachedTo]) {
        var owner = st[s.attachedTo];
        s.timer = wfTimers[id] || graph.nodes[id].duration || null;
        if (owner.status === 'active' || owner.status === 'waiting' || owner.done) {
          var from = startOf(instance, s.attachedTo);
          s.timerDue = timerDueOf(s.timer, from, owner.deadline);
          if (s.timerDue) {
            s.timerStart = util.localDate(from);
            if (s.timer.fraction) s.timerSpan = Math.max(0, util.diffDays(s.timerStart, owner.deadline.due));
          }
        }
      }
    });

    var status;
    if (instance.cancelled) status = 'cancelled';
    else if (hasActive) status = 'active';
    else if (endFired) status = 'done';
    else status = 'stuck';

    var warnings = (graph.warnings || []).concat(innerWarnings);
    if (!hasActive && !endFired) {
      waiting.filter(function (id) { return st[id].kind === 'and'; }).forEach(function (id) {
        warnings.push({ element: id, message: st[id].name ? t('A junção paralela «{name}» espera por um ramo que não foi seguido.', { name: st[id].name }) : t('A junção paralela {name} espera por um ramo que não foi seguido.', { name: id }) });
      });
    }

    return {
      nodes: st,
      takenFlows: takenFlows,
      status: status,
      summary: summary,
      orphans: orphans(graph, st, instance),
      warnings: warnings
    };
  }

  function onlyJournal(a) {
    return !!(a.journal || []).length && !a.done && !a.started && !a.reopenedDone && !a.called && !(a.calledPast || []).length &&
      !Array.isArray(a.assignees) && !Object.keys(a.checks || {}).length;
  }

  // Factos da instância que já não correspondem a nada no workflow. Nunca são apagados automaticamente.
  function orphans(graph, st, instance) {
    var out = [];
    Object.keys(instance.activities || {}).forEach(function (aid) {
      var n = graph.nodes[aid];
      if (!n || n.kind !== 'activity') {
        // o diário é texto, não estado: uma entrada que só tem diário não é um órfão
        if (!onlyJournal(instance.activities[aid])) out.push({ kind: 'activity', id: aid });
        return;
      }
      var ids = {};
      st[aid].inputs.forEach(function (i) { ids[i.id] = true; });
      Object.keys(instance.activities[aid].checks || {}).forEach(function (cid) {
        if (!ids[cid]) out.push({ kind: 'check', activity: aid, id: cid });
      });
    });
    Object.keys(instance.gateways || {}).forEach(function (gid) {
      var n = graph.nodes[gid];
      if (!n || n.kind !== 'xor' || n.outgoing.indexOf(instance.gateways[gid]) < 0) out.push({ kind: 'gateway', id: gid });
    });
    Object.keys(instance.boundaries || {}).forEach(function (bid) {
      var n = graph.nodes[bid];
      if (!n || n.kind !== 'boundary') out.push({ kind: 'boundary', id: bid });
    });
    return out;
  }

  /*
   * Riscos e atrasos de uma instância derivada, numa data `today` ('AAAA-MM-DD', local).
   * Só contam atividades por concluir que estão ativas ou ainda alcançáveis. Atraso: today > prazo;
   * risco: today >= prazo − antecedência. Timer armado vencido: não interrompente → risco, interrompente → atraso.
   * -> { byId: {id: 'late'|'risk'}, late: [ids], risk: [ids], timersDue: {id: true}, lateBy: {id: dias},
   *      left: {id: dias}, next: 'AAAA-MM-DD', nextId: id }
   * lateBy: atividades concluídas depois de um prazo firme (dias de atraso na conclusão).
   * left: dias até ao prazo de cada atividade por concluir que conta (negativo = dias de atraso).
   * next/nextId: o prazo mais próximo por cumprir e a atividade a que pertence.
   */
  function alerts(d, today) {
    var out = { byId: {}, late: [], risk: [], timersDue: {}, lateBy: {}, left: {}, next: '', nextId: '' };
    if (d.status === 'cancelled') return out;
    function flag(id, level) { if (out.byId[id] !== 'late') out.byId[id] = level; }
    Object.keys(d.nodes).forEach(function (id) {
      var s = d.nodes[id];
      if (s.kind === 'activity' && s.deadline) {
        if (s.done) {
          if (!s.deadline.estimated) {
            var by = util.diffDays(s.deadline.due, util.localDate(s.done));
            if (by > 0 && !s.skipped) out.lateBy[id] = by;
          }
        } else if (s.status === 'active' || s.reachable) {
          if (!out.next || s.deadline.due < out.next) { out.next = s.deadline.due; out.nextId = id; }
          out.left[id] = util.diffDays(today, s.deadline.due);
          if (today > s.deadline.due) flag(id, 'late');
          else if (s.deadline.warnFrom && today >= s.deadline.warnFrom) flag(id, 'risk');
        }
      }
      if (s.kind === 'boundary' && s.armed && s.timerDue && today >= s.timerDue) {
        out.timersDue[id] = true;
        flag(s.attachedTo, s.interrupting ? 'late' : 'risk');
      }
    });
    Object.keys(out.byId).forEach(function (id) { out[out.byId[id]].push(id); });
    return out;
  }

  /*
   * O que há para fazer agora numa instância derivada: atividades ativas e decisões pendentes (ordem do diagrama).
   * al — resultado de alerts(). As decisões não têm responsáveis.
   * Um sub-processo seguido não é tarefa: contam as do interior, com `parent` e `parentName`.
   * Uma atividade de chamada também não, enquanto a instância chamada está em curso: contam as dela.
   * -> [{id, kind: 'activity'|'decision', name, assignees, due, estimated, left, level, parent?, parentName?}]
   */
  function tasks(d, al) {
    if (d.status === 'cancelled') return [];
    return Object.keys(d.nodes).map(function (id) { return d.nodes[id]; }).filter(function (n) {
      return n.kind === 'activity' ? n.status === 'active' && !n.follow && !(n.called && n.called.status === 'active') : n.kind === 'xor' && n.awaitingDecision;
    }).map(function (n) {
      var dl = n.deadline;
      var k = { id: n.id, kind: n.kind === 'xor' ? 'decision' : 'activity', name: n.name || '', assignees: n.assignees || [],
        due: dl ? dl.due : '', estimated: !!(dl && dl.estimated), left: dl && al.left[n.id] != null ? al.left[n.id] : null, level: al.byId[n.id] || '' };
      if (n.parent) { k.parent = n.parent; k.parentName = nm(d, n.parent); }
      return k;
    });
  }

  /* ------------------------------ impacto de alterações ------------------------------ */

  function nm(d, id) { return d.nodes[id].name || id; }

  /*
   * Compara o estado derivado de cada instância contra o workflow antigo e o novo.
   * instances: [{id, title, inst, called?}] -> [{id, title, before, after, changes: [texto]}], só as que mudam.
   * statusLabels: {active:'Em curso', ...} (opcional, para o texto)
   */
  function impact(oldGraph, oldWf, newGraph, newWf, instances, statusLabels) {
    var L = statusLabels || {};
    var out = [];
    instances.forEach(function (it) {
      var a = derive(oldGraph, oldWf, it.inst, it.called), b = derive(newGraph, newWf, it.inst, it.called);
      var changes = [];
      if (a.status !== b.status) changes.push(t('Estado: {from} → {to}', { from: L[a.status] || a.status, to: L[b.status] || b.status }));
      var wasActive = {}, nowActive = {};
      a.summary.active.forEach(function (x) { wasActive[x] = true; });
      b.summary.active.forEach(function (x) { nowActive[x] = true; });
      var gained = b.summary.active.filter(function (x) { return !wasActive[x]; }).map(function (x) { return nm(b, x); });
      var lost = a.summary.active.filter(function (x) { return !nowActive[x] && b.nodes[x] && b.nodes[x].status !== 'active'; }).map(function (x) { return nm(a, x); });
      if (gained.length) changes.push(t('Passa a ativa: {names}', { names: gained.join(', ') }));
      if (lost.length) changes.push(t('Deixa de estar ativa: {names}', { names: lost.join(', ') }));
      var oldOrph = {};
      a.orphans.forEach(function (o) { oldOrph[o.kind + '|' + (o.activity || '') + '|' + o.id] = true; });
      var newOrph = b.orphans.filter(function (o) { return !oldOrph[o.kind + '|' + (o.activity || '') + '|' + o.id]; });
      if (newOrph.length) changes.push(t('{count} registo(s) passam a órfão(s)', { count: newOrph.length }));
      var stale = Object.keys(b.nodes).filter(function (x) { return b.nodes[x].stale && !(a.nodes[x] && a.nodes[x].stale); }).map(function (x) { return nm(b, x); });
      if (stale.length) changes.push(t('Concluída(s) sem cumprir a nova condição: {names}', { names: stale.join(', ') }));
      if (changes.length) out.push({ id: it.id, title: it.title, before: a.status, after: b.status, changes: changes });
    });
    return out;
  }

  /* ------------------------------ ações ------------------------------ */

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function begin(instance, args) {
    var inst = clone(instance);
    inst.activities = inst.activities || {};
    inst.gateways = inst.gateways || {};
    inst.log = inst.log || [];
    return { inst: inst, now: (args && args.now) || util.nowIso() };
  }

  function finish(ctx, event, element, note) {
    ctx.inst.updated = ctx.now;
    if (event) ctx.inst.log.push({ at: ctx.now, event: event, element: element || '', note: note || '' });
    return ctx.inst;
  }

  function factsOf(inst, aid) { return inst.activities[aid] || (inst.activities[aid] = blankActivity()); }

  // Remove a entrada da atividade se ficou sem factos (ficheiro mais limpo)
  function prune(inst, aid) {
    var a = inst.activities[aid];
    if (a && !a.done && !a.started && !a.reopenedDone && !a.called && !(a.calledPast || []).length && !Array.isArray(a.assignees) && !Object.keys(a.checks || {}).length && !(a.journal || []).length) delete inst.activities[aid];
  }

  // Conclusão desfeita por «Reabrir»: guarda-se para a repor se os entregáveis voltarem a ficar como estavam
  function forgetReopened(a) { delete a.reopenedDone; delete a.reopenedDayOnly; delete a.reopenedChecks; }
  // Estado dos entregáveis, sem as datas dos vistos; um registo vazio conta como inexistente
  function checksKey(checks) {
    return JSON.stringify(Object.keys(checks || {}).sort().map(function (id) {
      var c = checks[id];
      return [id, !!c.checked, c.uri || '', c.note || '', c.value || '', (c.values || []).join('\n')];
    }).filter(function (k) { return k[1] || k[2] || k[3] || k[4] || k[5]; }));
  }

  function notCancelled(instance) {
    if (instance.cancelled) throw new Error(t('A instância está cancelada.'));
  }

  function activityState(graph, workflow, instance, aid, called) {
    var n = graph.nodes[aid];
    if (!n || n.kind !== 'activity') throw new Error(t('Atividade inexistente: {id}', { id: aid }));
    notClosed(graph, instance, aid);
    return derive(graph, workflow, instance, called).nodes[aid];
  }

  function nodeName(graph, id) { return graph.nodes[id].name || id; }

  // O interior de um sub-processo fechado por facto é só de leitura
  function notClosed(graph, instance, id) {
    var c = closedBy(graph, instance.activities || {}, id);
    if (c) throw new Error(t('O sub-processo «{name}» está fechado; reabra-o para alterar o seu interior.', { name: nodeName(graph, c) }));
  }

  function notFollowed(graph, aid) {
    if (graph.nodes[aid].follow) throw new Error(t('O sub-processo «{name}» conclui-se quando o seu interior termina; altere as atividades interiores.', { name: nodeName(graph, aid) }));
  }

  // A conclusão que vem da instância chamada não se altera aqui
  function notCalled(graph, s) {
    if (s.calls && s.auto) throw new Error(t('A atividade «{name}» conclui-se com a instância chamada; altere essa instância ou desligue-a.', { name: nodeName(graph, s.id) }));
  }

  // A ligação atual passa a passagem anterior (os dados da instância chamada não são tocados)
  function archiveCall(a) {
    if (!a.called) return;
    a.calledPast = (a.calledPast || []).concat(a.called);
    delete a.called;
  }

  // Apaga a conclusão de uma atividade (mantém os vistos); num sub-processo seguido, também a de todo o interior
  function resetActivity(graph, inst, aid) {
    var a = inst.activities[aid], follow = graph.nodes[aid].follow;
    if (a) { a.done = ''; a.forced = false; a.skipped = false; a.started = ''; delete a.doneDayOnly; delete a.startedDayOnly; forgetReopened(a); archiveCall(a); }
    if (a || follow) clearBoundaries(graph, inst, aid);
    prune(inst, aid);
    if (follow) graph.nodes[aid].children.forEach(function (k) {
      var kind = graph.nodes[k].kind;
      if (kind === 'activity') resetActivity(graph, inst, k);
      if (kind === 'xor') clearDecision(inst, k);
    });
  }

  function clearDecision(inst, gid) {
    delete inst.gateways[gid];
    dropDecisionDate(inst, gid);
  }

  function dropDecisionDate(inst, gid) {
    if (inst.gatewayDates) delete inst.gatewayDates[gid];
    if (inst.gatewayDayOnly) delete inst.gatewayDayOnly[gid];
  }

  function editableInput(graph, workflow, instance, args) {
    notCancelled(instance);
    var s = activityState(graph, workflow, instance, args.activity, args.called);
    if (s.done) throw new Error(t('A atividade já está concluída; reabra-a para alterar os entregáveis.'));
    if (!s.inputs.some(function (i) { return i.id === args.input; })) throw new Error(t('Entregável inexistente: {id}', { id: args.input }));
    return s;
  }

  function checkOf(inst, aid, cid) {
    var a = factsOf(inst, aid);
    return a.checks[cid] || (a.checks[cid] = { checked: false, at: '', uri: '', note: '', value: '' });
  }

  // args: {activity, input, checked?}  (sem `checked` alterna)
  function toggleCheck(graph, workflow, instance, args) {
    editableInput(graph, workflow, instance, args);
    var ctx = begin(instance, args);
    var c = checkOf(ctx.inst, args.activity, args.input);
    c.checked = args.checked == null ? !c.checked : !!args.checked;
    c.at = c.checked ? ctx.now : '';
    return finish(ctx, c.checked ? 'check' : 'uncheck', args.activity, args.input);
  }

  function clip(v) { v = String(v); return v.length > 200 ? v.slice(0, 200) + '…' : v; }

  // URI e nota do documento concreto: registados no histórico (evento 'uri'/'note', nota = entrada: valor)
  function setCheckField(field) {
    return function (graph, workflow, instance, args) {
      var st = editableInput(graph, workflow, instance, args);
      var ctx = begin(instance, args);
      var c = checkOf(ctx.inst, args.activity, args.input), v = String(args.value == null ? '' : args.value);
      if (field === 'value') {
        var inp = st.inputs.filter(function (i) { return i.id === args.input; })[0];
        if (inp.type === 'checklist') {
          var want = [].concat(args.value || []).map(String), opts = inp.options || [];
          if (want.some(function (x) { return opts.indexOf(x) < 0; })) throw new Error(t('Opção inválida.'));
          var arr = opts.filter(function (o) { return want.indexOf(o) >= 0; }); // ordem das opções, sem repetidas
          if ((c.values || []).join('\n') === arr.join('\n')) return instance;
          c.values = arr;
          return finish(ctx, 'value', args.activity, args.input + ': ' + clip(arr.join('; ')));
        }
        var norm = model.normalizeValue(inp.type, v, inp.options);
        if (norm === null) throw new Error(inp.type === 'date' || inp.type === 'today' ? t('Data inválida (use AAAA-MM-DD).') : inp.type === 'list' ? t('Opção inválida.') : (inp.type === 'money' ? t('Valor inválido (use o formato 1.234,50 €).') : inp.type === 'real' ? t('Número real inválido (use o formato 1.234,56).') : t('Número inteiro inválido (use o formato 1.234).')));
        var bad = model.checkRange(inp, norm);
        if (bad && !model.limitsWarn(inp)) throw new Error(bad);
        v = norm;
      }
      if (c[field] === v) return instance;
      c[field] = v;
      return finish(ctx, field === 'value' ? 'value' : field, args.activity, args.input + ': ' + clip(v));
    };
  }

  function complete(graph, workflow, instance, args) {
    notCancelled(instance);
    var s = activityState(graph, workflow, instance, args.activity, args.called);
    notFollowed(graph, args.activity);
    if (s.calls) throw new Error(t('A atividade «{name}» conclui-se quando a instância chamada terminar.', { name: nodeName(graph, args.activity) }));
    if (s.status !== 'active') throw new Error(t('Só é possível concluir uma atividade ativa.'));
    if (!s.ruleOk) throw new Error(t('A condição dos entregáveis não está cumprida ({rule}).', { rule: s.ruleText }));
    var ctx = begin(instance, args);
    var a = factsOf(ctx.inst, args.activity);
    // sem alterações desde que foi reaberta, a atividade mantém a data de conclusão que tinha
    var start = startOf(instance, args.activity);
    var same = a.reopenedDone && a.reopenedChecks === checksKey(a.checks) && !(start && earlier(a.reopenedDone, start, a.reopenedDayOnly || !!a.startedDayOnly));
    a.done = same ? a.reopenedDone : ctx.now; a.forced = false; a.skipped = false;
    if (same && a.reopenedDayOnly) a.doneDayOnly = true; else delete a.doneDayOnly;
    forgetReopened(a);
    return finish(ctx, 'complete', args.activity, args.note);
  }

  function forceOrSkip(skipped) {
    return function (graph, workflow, instance, args) {
      notCancelled(instance);
      var s = activityState(graph, workflow, instance, args.activity, args.called);
      if (s.done) throw new Error(t('A atividade já está concluída.'));
      var note = String(args.note || '').trim();
      if (!note) throw new Error(t('É obrigatório indicar uma justificação.'));
      var ctx = begin(instance, args);
      var a = factsOf(ctx.inst, args.activity);
      a.done = ctx.now; a.forced = true; a.skipped = skipped; delete a.doneDayOnly; forgetReopened(a);
      return finish(ctx, skipped ? 'skip' : 'force', args.activity, note);
    };
  }

  function reopen(graph, workflow, instance, args) {
    notCancelled(instance);
    var s = activityState(graph, workflow, instance, args.activity, args.called);
    if (!s.done) throw new Error(t('A atividade não está concluída.'));
    notCalled(graph, s);
    if (s.auto) notFollowed(graph, args.activity);
    var ctx = begin(instance, args);
    var a = factsOf(ctx.inst, args.activity);
    // o início mantém-se; a conclusão fica guardada para o caso de nada mudar
    var start = startOf(instance, args.activity);
    if (start) a.started = start;
    forgetReopened(a);
    if (a.done && !a.forced && !graph.nodes[args.activity].follow && !s.calls) {
      a.reopenedDone = a.done; a.reopenedChecks = checksKey(a.checks);
      if (a.doneDayOnly) a.reopenedDayOnly = true;
    }
    a.done = ''; a.forced = false; a.skipped = false; delete a.doneDayOnly;
    clearBoundaries(graph, ctx.inst, args.activity);
    prune(ctx.inst, args.activity);
    return finish(ctx, 'reopen', args.activity, args.note);
  }

  // `a` anterior a `b`? Se um deles só tem o dia, comparam-se os dias (as 12:00 assumidas não contam).
  function earlier(a, b, dayOnly) { return dayOnly ? util.localDate(a) < util.localDate(b) : Date.parse(a) < Date.parse(b); }

  // Edita a data de conclusão de uma atividade concluída.
  // args: {activity, at: ISO UTC, dayOnly?: só o dia foi indicado (`at` são as 12:00 locais), note?}
  function setDone(graph, workflow, instance, args) {
    notCancelled(instance);
    var s = activityState(graph, workflow, instance, args.activity, args.called);
    notFollowed(graph, args.activity);
    notCalled(graph, s);
    if (!s.done) throw new Error(t('A atividade não está concluída.'));
    var at = String(args.at || '');
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(at) || isNaN(Date.parse(at))) throw new Error(t('Data/hora inválida.'));
    var st = startOf(instance, args.activity);
    var dayOnly = !!args.dayOnly, f = instance.activities[args.activity] || {};
    if (st && earlier(at, st, dayOnly || !!f.startedDayOnly)) throw new Error(t('A conclusão não pode ser anterior ao início da atividade.'));
    if (at === s.done && dayOnly === !!f.doneDayOnly) return instance;
    var fired = firedOf(graph, instance, args.activity);
    fired.forEach(function (x) {
      if (!x.interrupting && earlier(at, x.at, dayOnly || x.dayOnly)) throw new Error(t('A conclusão não pode ser anterior a um evento já disparado.'));
    });
    var ctx = begin(instance, args);
    var a = ctx.inst.activities[args.activity];
    a.done = at;
    if (dayOnly) a.doneDayOnly = true; else delete a.doneDayOnly;
    // o evento que interrompeu a atividade é o momento em que ela terminou
    fired.forEach(function (x) { if (x.interrupting) storeFired(ctx.inst, x.id, at, dayOnly); });
    return finish(ctx, 'redate', args.activity, logDate(s.done, f.doneDayOnly) + ' → ' + logDate(at, dayOnly));
  }

  // No histórico, uma data sem hora fica 'AAAA-MM-DD'
  function logDate(iso, dayOnly) { return dayOnly ? util.localDate(iso) : iso; }

  // Liga uma atividade de chamada ativa à instância que chamou. args: {activity, workflow, instance}
  // Uma ligação anterior a uma instância cancelada fica como passagem anterior; se a instância já não existe, perde-se.
  function setCalled(graph, workflow, instance, args) {
    notCancelled(instance);
    var s = activityState(graph, workflow, instance, args.activity, args.called);
    if (!s.calls) throw new Error(t('Esta atividade não chama nenhum workflow.'));
    if (s.status !== 'active') throw new Error(t('Só uma atividade ativa pode chamar uma instância.'));
    if (args.workflow !== s.calls || !args.instance) throw new Error(t('A instância não é do workflow que esta atividade chama.'));
    if (args.workflow === instance.workflow && args.instance === instance.id) throw new Error(t('Uma instância não se pode chamar a si própria.'));
    if (s.called && s.called.status !== 'cancelled' && s.called.exists !== false) throw new Error(t('Esta atividade já chamou uma instância; desligue-a primeiro.'));
    var ctx = begin(instance, args);
    var a = factsOf(ctx.inst, args.activity);
    if (s.called && s.called.exists) archiveCall(a);
    a.called = { workflow: args.workflow, instance: args.instance };
    return finish(ctx, 'call', args.activity, args.workflow + '/' + args.instance);
  }

  // Desfaz a ligação à instância chamada (que fica como está). args: {activity}
  function clearCalled(graph, workflow, instance, args) {
    notCancelled(instance);
    var s = activityState(graph, workflow, instance, args.activity, args.called);
    if (!s.called) throw new Error(t('Esta atividade não tem nenhuma instância ligada.'));
    var ctx = begin(instance, args);
    var a = factsOf(ctx.inst, args.activity), start = startOf(instance, args.activity);
    if (s.auto && start) a.started = start; // volta a ativa: o início mantém-se, como ao reabrir
    delete a.called;
    prune(ctx.inst, args.activity);
    return finish(ctx, 'uncall', args.activity, s.called.workflow + '/' + s.called.instance);
  }

  // Edita a data de início de uma atividade ativa ou concluída. args: {activity, at: ISO UTC, dayOnly?}
  function setStart(graph, workflow, instance, args) {
    notCancelled(instance);
    var s = activityState(graph, workflow, instance, args.activity, args.called);
    if (s.status !== 'active' && !s.done) throw new Error(t('Só é possível editar o início de uma atividade ativa ou concluída.'));
    var at = String(args.at || '');
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(at) || isNaN(Date.parse(at))) throw new Error(t('Data/hora inválida.'));
    var dayOnly = !!args.dayOnly, f = (instance.activities || {})[args.activity] || {};
    if (s.done && earlier(s.done, at, dayOnly || s.doneDayOnly)) throw new Error(t('O início não pode ser posterior à conclusão.'));
    var old = startOf(instance, args.activity);
    if (at === old && dayOnly === !!f.startedDayOnly) return instance;
    firedOf(graph, instance, args.activity).forEach(function (x) {
      if (earlier(x.at, at, dayOnly || x.dayOnly)) throw new Error(t('O início não pode ser posterior a um evento já disparado.'));
    });
    var ctx = begin(instance, args);
    var a = factsOf(ctx.inst, args.activity);
    a.started = at;
    if (dayOnly) a.startedDayOnly = true; else delete a.startedDayOnly;
    return finish(ctx, 'redate_start', args.activity, (old ? logDate(old, f.startedDayOnly) : '—') + ' → ' + logDate(at, dayOnly));
  }

  // Disparo manual de um evento de fronteira (ex.: temporizador «1/3 prazo») de uma atividade ativa.
  // Interrompente: a atividade termina (sem seguir o fluxo normal). Não interrompente: segue em paralelo.
  function fireBoundary(graph, workflow, instance, args) {
    notCancelled(instance);
    var b = graph.nodes[args.event];
    if (!b || b.kind !== 'boundary') throw new Error(t('Evento de fronteira inexistente: {id}', { id: args.event }));
    if ((instance.boundaries || {})[b.id]) throw new Error(t('Este evento já foi disparado.'));
    var d = derive(graph, workflow, instance, args.called);
    if (!d.nodes[b.id].armed) throw new Error(t('O evento só pode ser disparado enquanto a atividade «{name}» está ativa.', { name: nm(d, b.attachedTo) }));
    var ctx = begin(instance, args);
    ctx.inst.boundaries = ctx.inst.boundaries || {};
    ctx.inst.boundaries[b.id] = ctx.now;
    if (b.interrupting) {
      var a = factsOf(ctx.inst, b.attachedTo);
      a.done = ctx.now; a.forced = true; a.skipped = false; delete a.doneDayOnly;
      ctx.inst.log.push({ at: ctx.now, event: 'interrupt', element: b.attachedTo, note: b.id });
    }
    return finish(ctx, 'boundary', b.id, args.note);
  }

  // Eventos já disparados de uma atividade: [{id, at, dayOnly, interrupting}]
  function firedOf(graph, instance, aid) {
    return Object.keys(instance.boundaries || {}).filter(function (bid) {
      return graph.nodes[bid] && graph.nodes[bid].attachedTo === aid && instance.boundaries[bid];
    }).map(function (bid) {
      return { id: bid, at: instance.boundaries[bid], dayOnly: !!(instance.boundaryDayOnly || {})[bid], interrupting: graph.nodes[bid].interrupting };
    });
  }

  function dropFired(inst, bid) {
    delete inst.boundaries[bid];
    if (inst.boundaryDayOnly) delete inst.boundaryDayOnly[bid];
  }

  function storeFired(inst, bid, at, dayOnly) {
    inst.boundaries[bid] = at;
    if (dayOnly) { inst.boundaryDayOnly = inst.boundaryDayOnly || {}; inst.boundaryDayOnly[bid] = true; }
    else if (inst.boundaryDayOnly) delete inst.boundaryDayOnly[bid];
  }

  // Edita a data em que um evento de fronteira foi disparado. args: {event, at: ISO UTC, dayOnly?}
  // Num evento interrompente, a conclusão da atividade interrompida muda com ela.
  function setFired(graph, workflow, instance, args) {
    notCancelled(instance);
    var b = graph.nodes[args.event];
    if (!b || b.kind !== 'boundary') throw new Error(t('Evento de fronteira inexistente: {id}', { id: args.event }));
    var old = (instance.boundaries || {})[b.id];
    if (!old) throw new Error(t('Este evento ainda não foi disparado.'));
    notClosed(graph, instance, b.id);
    var at = String(args.at || '');
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(at) || isNaN(Date.parse(at))) throw new Error(t('Data/hora inválida.'));
    var dayOnly = !!args.dayOnly, oldDayOnly = !!(instance.boundaryDayOnly || {})[b.id];
    if (at === old && dayOnly === oldDayOnly) return instance;
    var f = (instance.activities || {})[b.attachedTo] || {}, st = startOf(instance, b.attachedTo);
    if (st && earlier(at, st, dayOnly || !!f.startedDayOnly)) throw new Error(t('O evento não pode ser anterior ao início da atividade.'));
    if (!b.interrupting && f.done && earlier(f.done, at, dayOnly || !!f.doneDayOnly)) throw new Error(t('O evento não pode ser posterior à conclusão da atividade.'));
    var ctx = begin(instance, args);
    storeFired(ctx.inst, b.id, at, dayOnly);
    var a = ctx.inst.activities && ctx.inst.activities[b.attachedTo];
    if (b.interrupting && a && a.done) {
      a.done = at;
      if (dayOnly) a.doneDayOnly = true; else delete a.doneDayOnly;
    }
    return finish(ctx, 'redate_event', b.id, logDate(old, oldDayOnly) + ' → ' + logDate(at, dayOnly));
  }

  function clearBoundaries(graph, inst, aid) {
    Object.keys(inst.boundaries || {}).forEach(function (bid) {
      if (graph.nodes[bid] && graph.nodes[bid].attachedTo === aid) dropFired(inst, bid);
    });
  }

  function reach(graph, from, forward) {
    var seen = {}, stack = [from];
    seen[from] = true;
    while (stack.length) {
      var n = graph.nodes[stack.pop()];
      (forward ? n.outgoing : n.incoming).forEach(function (fid) {
        var next = forward ? graph.flows[fid].target : graph.flows[fid].source;
        if (!seen[next]) { seen[next] = true; stack.push(next); }
      });
    }
    return seen;
  }

  // Atividades e gateways do ciclo que o retrabalho de `gid` para `target` reabre
  function loopNodes(graph, gid, target) {
    var back = reach(graph, gid, false), fwd = reach(graph, target, true);
    return Object.keys(fwd).filter(function (id) { return back[id] || id === gid; });
  }

  // Registo da passagem que o retrabalho vai apagar: o estado final (com as correções feitas) do que é reaberto.
  // `d` é a derivação antes do retrabalho; `at` o momento dele.
  function passRecord(graph, instance, d, ids, gid, flow, at) {
    var pass = { at: at, gateway: gid, flow: flow, activities: {}, gateways: {}, boundaries: {} };
    var fresh = splitPasses(instance, d).current;   // sem o histórico das passagens já guardadas
    function activity(id) {
      var f = (instance.activities || {})[id] || {}, s = d.nodes[id], x = { started: '', done: f.done || (s.auto && s.done) || '' };
      if (x.done || s.status === 'active' || s.status === 'waiting') {
        var start = startOf(fresh, id);
        if (start && !(x.done && start > x.done)) x.started = start;
      }
      if (x.started && f.started && f.startedDayOnly) x.startedDayOnly = true;
      if (x.done && (f.done ? f.doneDayOnly : s.doneDayOnly)) x.doneDayOnly = true;
      if (x.done && !f.done) x.auto = true;   // concluída pelo interior ou pela instância chamada
      if (x.done && f.forced) x.forced = true;
      if (x.done && f.skipped) x.skipped = true;
      if (x.started || x.done) pass.activities[id] = x;
      firedOf(graph, instance, id).forEach(function (b) {
        pass.boundaries[b.id] = b.at;
        if (b.dayOnly) (pass.boundaryDayOnly = pass.boundaryDayOnly || {})[b.id] = true;
      });
      if (graph.nodes[id].follow) graph.nodes[id].children.forEach(node);
    }
    function node(id) {
      var kind = graph.nodes[id].kind, flowId = (instance.gateways || {})[id];
      if (kind === 'activity') activity(id);
      if (kind === 'xor' && flowId) {
        var x = pass.gateways[id] = { flow: flowId, at: decisionAt(instance, id) };
        if (x.at && (instance.gatewayDayOnly || {})[id]) x.dayOnly = true;
      }
    }
    ids.forEach(node);
    return pass;
  }

  /*
   * Decisão num gateway exclusivo que aguarda decisão.
   * Se o fluxo escolhido volta a um nó já alcançado que está num ciclo com o gateway (retrabalho),
   * reabre as atividades do ciclo e apaga as decisões dos gateways do ciclo, sem gravar esta decisão.
   */
  function decide(graph, workflow, instance, args) {
    notCancelled(instance);
    var g = graph.nodes[args.gateway];
    if (!g || g.kind !== 'xor') throw new Error(t('Gateway exclusivo inexistente: {id}', { id: args.gateway }));
    if (g.outgoing.indexOf(args.flow) < 0) throw new Error(t('O fluxo {id} não sai deste gateway.', { id: args.flow }));
    var d = derive(graph, workflow, instance, args.called);
    if (!d.nodes[g.id].awaitingDecision) throw new Error(t('Este gateway não está a aguardar decisão.'));

    var target = graph.flows[args.flow].target;
    var ctx = begin(instance, args);
    var back = reach(graph, g.id, false);
    if (d.nodes[target].reached && back[target]) {
      var loop = loopNodes(graph, g.id, target);
      ctx.inst.passes = (ctx.inst.passes || []).concat(passRecord(graph, instance, d, loop, g.id, args.flow, ctx.now));
      loop.forEach(function (id) {
        var kind = graph.nodes[id].kind;
        if (kind === 'activity') resetActivity(graph, ctx.inst, id);
        if (kind === 'xor') clearDecision(ctx.inst, id);
      });
      return finish(ctx, 'rework', g.id, args.flow);
    }
    ctx.inst.gateways[g.id] = args.flow;
    dropDecisionDate(ctx.inst, g.id);
    return finish(ctx, 'decide', g.id, args.flow);
  }

  // Apaga a decisão gravada num gateway exclusivo: volta a aguardar decisão.
  // As atividades a jusante mantêm os factos (ficam "concluídas antecipadamente" se deixarem de ser alcançadas).
  function reopenDecision(graph, workflow, instance, args) {
    notCancelled(instance);
    var g = graph.nodes[args.gateway];
    if (!g || g.kind !== 'xor') throw new Error(t('Gateway exclusivo inexistente: {id}', { id: args.gateway }));
    var old = (instance.gateways || {})[args.gateway];
    if (!old) throw new Error(t('Este gateway não tem decisão gravada.'));
    notClosed(graph, instance, args.gateway);
    var ctx = begin(instance, args);
    delete ctx.inst.gateways[args.gateway];
    dropDecisionDate(ctx.inst, args.gateway);
    return finish(ctx, 'undecide', args.gateway, old);
  }

  // Data da decisão de um gateway: a editada, senão a do último evento 'decide' ('' se desconhecida)
  function decisionAt(instance, gid) {
    var ed = (instance.gatewayDates || {})[gid];
    if (ed) return ed;
    var at = '';
    (instance.log || []).forEach(function (e) { if (e.event === 'decide' && e.element === gid) at = e.at; });
    return at;
  }

  // Edita a data da decisão de um gateway já decidido. args: {gateway, at: ISO UTC, dayOnly?: só o dia foi indicado}
  function setDecisionDate(graph, workflow, instance, args) {
    notCancelled(instance);
    var g = graph.nodes[args.gateway];
    if (!g || g.kind !== 'xor') throw new Error(t('Gateway exclusivo inexistente: {id}', { id: args.gateway }));
    if (!(instance.gateways || {})[args.gateway]) throw new Error(t('Este gateway não tem decisão gravada.'));
    notClosed(graph, instance, args.gateway);
    var at = String(args.at || '');
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(at) || isNaN(Date.parse(at))) throw new Error(t('Data/hora inválida.'));
    var old = decisionAt(instance, args.gateway);
    var dayOnly = !!args.dayOnly, oldDayOnly = !!(instance.gatewayDayOnly || {})[args.gateway];
    if (at === old && dayOnly === oldDayOnly) return instance;
    var ctx = begin(instance, args);
    ctx.inst.gatewayDates = ctx.inst.gatewayDates || {};
    ctx.inst.gatewayDates[args.gateway] = at;
    if (dayOnly) { ctx.inst.gatewayDayOnly = ctx.inst.gatewayDayOnly || {}; ctx.inst.gatewayDayOnly[args.gateway] = true; }
    else if (ctx.inst.gatewayDayOnly) delete ctx.inst.gatewayDayOnly[args.gateway];
    return finish(ctx, 'redate', args.gateway, (old ? logDate(old, oldDayOnly) : '—') + ' → ' + logDate(at, dayOnly));
  }

  function checkedWhen(args) {
    var at = String(args.at || '');
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(at) || isNaN(Date.parse(at))) throw new Error(t('Data/hora inválida.'));
    return at;
  }

  // Data de início da instância (`created`). As atividades que começaram com ela acompanham-na. args: {at, dayOnly?}
  function setCreated(graph, workflow, instance, args) {
    notCancelled(instance);
    var at = checkedWhen(args), dayOnly = !!args.dayOnly, old = instance.created || '', oldDay = !!instance.createdDayOnly;
    if (at === old && dayOnly === oldDay) return instance;
    var first = Object.keys(graph.nodes).filter(function (id) { return graph.nodes[id].kind === 'activity' && old && startOf(instance, id) === old; });
    function notAfter(x, day) { if (x && earlier(x, at, dayOnly || day)) throw new Error(t('O início da instância não pode ser posterior ao que já aconteceu.')); }
    segments(instance).forEach(function (g) { notAfter(g.end, g.endDayOnly); if (first.indexOf(g.id) < 0) notAfter(g.start, g.startDayOnly); });
    Object.keys(instance.activities || {}).forEach(function (id) { var f = instance.activities[id]; notAfter(f.done, f.doneDayOnly); });
    Object.keys(instance.gateways || {}).forEach(function (id) { notAfter(decisionAt(instance, id), (instance.gatewayDayOnly || {})[id]); });
    Object.keys(instance.boundaries || {}).forEach(function (id) { notAfter(instance.boundaries[id], (instance.boundaryDayOnly || {})[id]); });
    var ctx = begin(instance, args);
    ctx.inst.created = at;
    if (dayOnly) ctx.inst.createdDayOnly = true; else delete ctx.inst.createdDayOnly;
    first.forEach(function (id) {
      var a = factsOf(ctx.inst, id);
      a.started = at;
      if (dayOnly) a.startedDayOnly = true; else delete a.startedDayOnly;
    });
    return finish(ctx, 'redate_created', '', (old ? logDate(old, oldDay) : '—') + ' → ' + logDate(at, dayOnly));
  }

  // Data de um evento de fim já alcançado; não pode ser anterior à chegada do fluxo. args: {event, at, dayOnly?}
  function setEndDate(graph, workflow, instance, args) {
    notCancelled(instance);
    var n = graph.nodes[args.event];
    if (!n || n.kind !== 'end') throw new Error(t('Evento de fim inexistente: {id}', { id: args.event }));
    notClosed(graph, instance, args.event);
    var s = derive(graph, workflow, instance, args.called).nodes[args.event];
    if (s.status !== 'done') throw new Error(t('Este evento de fim ainda não foi alcançado.'));
    var at = checkedWhen(args), dayOnly = !!args.dayOnly;
    if (at === s.at && dayOnly === s.atDayOnly) return instance;
    if (s.reachedAt && earlier(at, s.reachedAt, dayOnly || s.reachedDayOnly)) throw new Error(t('A data do fim não pode ser anterior à chegada do fluxo.'));
    var ctx = begin(instance, args);
    ctx.inst.endDates = ctx.inst.endDates || {};
    ctx.inst.endDates[args.event] = at;
    if (dayOnly) { ctx.inst.endDayOnly = ctx.inst.endDayOnly || {}; ctx.inst.endDayOnly[args.event] = true; }
    else if (ctx.inst.endDayOnly) delete ctx.inst.endDayOnly[args.event];
    return finish(ctx, 'redate', args.event, (s.at ? logDate(s.at, s.atDayOnly) : '—') + ' → ' + logDate(at, dayOnly));
  }

  // Corrige uma data de uma passagem guardada. O que a compõe não muda.
  // args: {pass: 1.., kind: 'start'|'done'|'gateway'|'boundary'|'rework', id?, at, dayOnly?}
  // O início não fica depois da conclusão, e nada na passagem fica depois do momento do retrabalho.
  function setPassDate(graph, workflow, instance, args) {
    notCancelled(instance);
    var pass = (instance.passes || [])[args.pass - 1], gone = t('Essa passagem não tem essa data.');
    if (!pass) throw new Error(gone);
    var at = checkedWhen(args), dayOnly = !!args.dayOnly, kind = args.kind, id = args.id;
    var ctx = begin(instance, args), p = ctx.inst.passes[args.pass - 1], old = '', oldDay = false;
    function after(a, aDay, b, bDay) { return !!a && !!b && earlier(b, a, aDay || bDay); }
    function inPass(x, day) { if (after(x, day, p.at, p.atDayOnly)) throw new Error(t('Nada numa passagem pode ser posterior ao retrabalho que a fechou.')); }
    function flag(obj, key, on) { if (on) obj[key] = true; else delete obj[key]; }
    if (kind === 'start' || kind === 'done') {
      var a = p.activities[id];
      if (!a || (kind === 'done' && !a.done)) throw new Error(gone);
      var key = kind === 'start' ? 'started' : 'done';
      old = a[key]; oldDay = !!a[key + 'DayOnly'];
      a[key] = at; flag(a, key + 'DayOnly', dayOnly);
      if (after(a.started, a.startedDayOnly, a.done, a.doneDayOnly)) throw new Error(t('O início não pode ser posterior à conclusão.'));
      inPass(at, dayOnly);
    } else if (kind === 'gateway') {
      var g = p.gateways[id];
      if (!g) throw new Error(gone);
      old = g.at; oldDay = !!g.dayOnly;
      g.at = at; flag(g, 'dayOnly', dayOnly);
      inPass(at, dayOnly);
    } else if (kind === 'boundary') {
      if (!p.boundaries[id]) throw new Error(gone);
      old = p.boundaries[id]; oldDay = !!(p.boundaryDayOnly || {})[id];
      p.boundaries[id] = at;
      p.boundaryDayOnly = p.boundaryDayOnly || {};
      flag(p.boundaryDayOnly, id, dayOnly);
      if (!Object.keys(p.boundaryDayOnly).length) delete p.boundaryDayOnly;
      inPass(at, dayOnly);
    } else if (kind === 'rework') {
      old = p.at; oldDay = !!p.atDayOnly; id = p.gateway;
      p.at = at; flag(p, 'atDayOnly', dayOnly);
      Object.keys(p.activities).forEach(function (k) { var x = p.activities[k]; inPass(x.started, x.startedDayOnly); inPass(x.done, x.doneDayOnly); });
      Object.keys(p.gateways).forEach(function (k) { inPass(p.gateways[k].at, p.gateways[k].dayOnly); });
      Object.keys(p.boundaries).forEach(function (k) { inPass(p.boundaries[k], (p.boundaryDayOnly || {})[k]); });
    } else throw new Error(gone);
    if (at === old && dayOnly === oldDay) return instance;
    return finish(ctx, 'redate_pass', id, (old ? logDate(old, oldDay) : '—') + ' → ' + logDate(at, dayOnly));
  }

  function cancel(graph, workflow, instance, args) {
    notCancelled(instance);
    var ctx = begin(instance, args);
    ctx.inst.cancelled = true;
    return finish(ctx, 'cancel', '', args && args.note);
  }

  function reactivate(graph, workflow, instance, args) {
    if (!instance.cancelled) throw new Error(t('A instância não está cancelada.'));
    var ctx = begin(instance, args);
    ctx.inst.cancelled = false;
    return finish(ctx, 'reactivate', '', args && args.note);
  }

  // Apaga os factos órfãos (ação explícita do utilizador)
  function clearOrphans(graph, workflow, instance, args) {
    var list = derive(graph, workflow, instance, args && args.called).orphans;
    if (!list.length) return instance;
    var ctx = begin(instance, args);
    list.forEach(function (o) {
      if (o.kind === 'activity') {
        var journal = ctx.inst.activities[o.id].journal;
        if (journal && journal.length) ctx.inst.activities[o.id] = Object.assign(blankActivity(), { journal: journal });
        else delete ctx.inst.activities[o.id];
      }
      if (o.kind === 'gateway') { delete ctx.inst.gateways[o.id]; dropDecisionDate(ctx.inst, o.id); }
      if (o.kind === 'boundary') dropFired(ctx.inst, o.id);
      if (o.kind === 'check') { delete ctx.inst.activities[o.activity].checks[o.id]; prune(ctx.inst, o.activity); }
    });
    return finish(ctx, 'cleanup', '', String(list.length));
  }

  // Responsáveis de uma atividade nesta instância. args: {activity, assignees: [ids] | null}
  // null (ou a mesma lista do workflow) volta a herdar; [] = ninguém.
  function setAssignees(graph, workflow, instance, args) {
    notCancelled(instance);
    var s = activityState(graph, workflow, instance, args.activity, args.called);
    var cfg = ((workflow && workflow.activities) || {})[args.activity];
    var base = model.cleanOptions(cfg && cfg.assignees), next = args.assignees == null ? null : model.cleanOptions(args.assignees);
    function same(a, b) { return a.slice().sort().join('\n') === b.slice().sort().join('\n'); }
    if (next && same(next, base)) next = null;
    if (next ? s.assigneesOverridden && same(next, s.assignees) : !s.assigneesOverridden) return instance;
    var ctx = begin(instance, args);
    if (next) factsOf(ctx.inst, args.activity).assignees = next;
    else { delete ctx.inst.activities[args.activity].assignees; prune(ctx.inst, args.activity); }
    return finish(ctx, 'assign', args.activity, (next || base).join(', ') || '—');
  }

  function setNotes(graph, workflow, instance, args) {
    var ctx = begin(instance, args);
    var v = String(args.notes || '');
    if ((instance.notes || '') === v) return instance;
    ctx.inst.notes = v;
    return finish(ctx, 'notes', '', clip(v));
  }

  var JOURNAL_TEXT_MAX = 300, JOURNAL_BODY_MAX = 10000;

  // Texto e notas de uma entrada, normalizados e validados. O texto é uma linha.
  function journalContent(rawText, rawBody) {
    var text = String(rawText || '').replace(/\s+/g, ' ').trim();
    var body = String(rawBody || '').replace(/\r\n?/g, '\n').replace(/\s+$/, '');
    if (!text) throw new Error(t('Escreva o que aconteceu.'));
    if (Array.from(text).length > JOURNAL_TEXT_MAX) throw new Error(t('O texto tem mais de {max} caracteres.', { max: JOURNAL_TEXT_MAX }));
    if (Array.from(body).length > JOURNAL_BODY_MAX) throw new Error(t('As notas têm mais de {max} caracteres.', { max: JOURNAL_BODY_MAX }));
    return { text: text, body: body };
  }

  // Entrada no diário de uma atividade. args: {activity, text, body?, by?, byName?, at?: ISO UTC (senão, agora), dayOnly?}
  // O diário não altera o estado da instância.
  function addJournal(graph, workflow, instance, args) {
    notCancelled(instance);
    activityState(graph, workflow, instance, args.activity, args.called);
    var content = journalContent(args.text, args.body);
    var at = args.at ? checkedWhen(args) : '';
    var ctx = begin(instance, args);
    var a = factsOf(ctx.inst, args.activity);
    var used = {};
    Object.keys(ctx.inst.activities).forEach(function (k) { (ctx.inst.activities[k].journal || []).forEach(function (e) { used[e.id] = true; }); });
    var id;
    do { id = util.randomId('j', 9); } while (used[id]);
    var entry = { id: id, at: at || ctx.now, by: String(args.by || ''), byName: String(args.byName || ''), text: content.text, body: content.body };
    if (at && args.dayOnly) entry.atDayOnly = true;
    a.journal = (a.journal || []).concat(entry);
    return finish(ctx, 'journal', args.activity, clip(content.text));
  }

  // Altera uma entrada; o que não vier em args mantém-se. args: {activity, id, text?, body?, by?, byName?, at?, dayOnly?}
  // `dayOnly` só se lê com `at`.
  function editJournal(graph, workflow, instance, args) {
    notCancelled(instance);
    var list = (((instance.activities || {})[args.activity] || {}).journal) || [];
    var old = list.filter(function (e) { return e.id === args.id; })[0];
    if (!old) throw new Error(t('Essa entrada do diário já não existe.'));
    var content = journalContent(args.text === undefined ? old.text : args.text, args.body === undefined ? old.body : args.body);
    var entry = { id: old.id, at: old.at, by: old.by, byName: old.byName, text: content.text, body: content.body };
    var dayOnly = !!old.atDayOnly;
    if (args.at) { entry.at = checkedWhen(args); dayOnly = !!args.dayOnly; }
    if (dayOnly) entry.atDayOnly = true;
    if (args.by !== undefined) entry.by = String(args.by || '');
    if (args.byName !== undefined) entry.byName = String(args.byName || '');
    if (Object.keys(entry).concat('atDayOnly').every(function (k) { return (entry[k] || '') === (old[k] || ''); })) return instance;
    var ctx = begin(instance, args);
    var a = ctx.inst.activities[args.activity];
    a.journal = a.journal.map(function (e) { return e.id === args.id ? entry : e; });
    var oldDay = !!old.atDayOnly, moved = entry.at !== old.at || dayOnly !== oldDay;
    return finish(ctx, 'rejournal', args.activity,
      (moved ? (old.at ? logDate(old.at, oldDay) : '—') + ' → ' + logDate(entry.at, dayOnly) + ' · ' : '') + clip(entry.text));
  }

  // Passagens guardadas de que a atividade fez parte, pela ordem: [{pass: 1.., at, dayOnly}] (`at` é o retrabalho que a fechou)
  function journalPasses(graph, instance, aid) {
    return (instance.passes || []).map(function (p, i) {
      return (p.activities[aid] || passNodes(graph, p)[aid]) && { pass: i + 1, at: p.at, dayOnly: !!p.atDayOnly };
    }).filter(Boolean);
  }

  // Passagem que decorria na data de uma entrada do diário: 1.., ou 0 (a atual, ou sem data). Calcula-se, não se grava.
  // passes: de journalPasses; at: ISO UTC ou só o dia 'AAAA-MM-DD'.
  // Se a entrada ou o retrabalho só têm o dia e é o mesmo, a entrada fica na passagem que o retrabalho fechou.
  function journalPass(passes, at, dayOnly) {
    if (!at) return 0;
    var only = /^\d{4}-\d{2}-\d{2}$/.test(at), day = only ? at : util.localDate(at);
    var hit = passes.filter(function (p) {
      return only || dayOnly || p.dayOnly ? day <= util.localDate(p.at) : Date.parse(at) <= Date.parse(p.at);
    })[0];
    return hit ? hit.pass : 0;
  }

  // args: {activity, id}
  function removeJournal(graph, workflow, instance, args) {
    notCancelled(instance);
    var list = (((instance.activities || {})[args.activity] || {}).journal) || [];
    var entry = list.filter(function (e) { return e.id === args.id; })[0];
    if (!entry) return instance;
    var ctx = begin(instance, args);
    var a = ctx.inst.activities[args.activity];
    a.journal = a.journal.filter(function (e) { return e.id !== args.id; });
    if (!a.journal.length) delete a.journal;
    prune(ctx.inst, args.activity);
    return finish(ctx, 'unjournal', args.activity, clip(entry.text));
  }

  function setDescription(graph, workflow, instance, args) {
    var ctx = begin(instance, args);
    var v = String(args.description || '').trim();
    if ((instance.description || '') === v) return instance;
    ctx.inst.description = v;
    return finish(ctx, 'description', '', clip(v));
  }

  /* ------------------------------ cronograma ------------------------------ */

  var CLOSE = { complete: 1, force: 1, skip: 1, interrupt: 1 };

  // Segmentos [{id, start, end, kind}] reconstruídos do histórico: 'start' abre, complete/force/skip fecha.
  // end === '' → ainda em curso. Atividades concluídas sem 'start' (dados antigos) dão um marco (start === end).
  function segments(instance) {
    var open = {}, out = [];
    (instance.log || []).forEach(function (e) {
      if (e.event === 'start') {
        if (open[e.element]) { open[e.element].end = e.at; open[e.element].kind = 'restart'; }
        open[e.element] = { id: e.element, start: e.at, end: '', kind: '' };
        out.push(open[e.element]);
      } else if (CLOSE[e.event] && e.element) {
        var seg = open[e.element];
        if (!seg) { seg = { id: e.element, start: e.at, end: '', kind: '' }; out.push(seg); }
        seg.end = e.at; seg.kind = e.event;
        delete open[e.element];
      }
    });
    // a data de conclusão editada (factos) prevalece sobre a do evento de conclusão
    var lastOf = {};
    out.forEach(function (g) { lastOf[g.id] = g; });
    Object.keys(lastOf).forEach(function (id) {
      var g = lastOf[id], f = (instance.activities || {})[id];
      if (g.end && f && f.done) { g.end = f.done; if (f.doneDayOnly) g.endDayOnly = true; }
      if (f && f.started) { g.start = f.started; if (f.startedDayOnly) g.startDayOnly = true; }
    });
    // uma atividade reaberta mantém o início: o período atual já cobre os que começam depois dele
    return out.filter(function (g) { var last = lastOf[g.id]; return g === last || g.start < last.start; });
  }

  // Início efetivo da execução atual de uma atividade ('' se desconhecido): data editada, senão o último evento 'start'
  function startOf(instance, aid) {
    var f = (instance.activities || {})[aid];
    if (f && f.started) return f.started;
    var segs = segments(instance).filter(function (g) { return g.id === aid; });
    return segs.length ? segs[segs.length - 1].start : '';
  }

  // Regista (evento 'start') o momento em que cada atividade passa a ativa e ainda não tem segmento aberto.
  // Atividades que só passam a ativas por alteração ao workflow ficam marcadas na ação seguinte.
  // Fecha também os segmentos que nenhuma ação fecha: 'complete' de um sub-processo concluído pelo interior
  // e 'interrupt' do que estava em curso no interior de um sub-processo fechado.
  // Uma chamada concluída pela instância chamada fecha com a data dessa conclusão, e o que ela pôs em curso começa aí.
  function stamp(graph, workflow, instance, now, called) {
    if (instance.cancelled) return instance;
    var open = {};
    segments(instance).forEach(function (g) { if (!g.end) open[g.id] = true; });
    var d = derive(graph, workflow, instance, called), fresh = [], ended = [], callEnd = '';
    Object.keys(d.nodes).forEach(function (id) {
      var n = d.nodes[id];
      if (n.kind !== 'activity') return;
      if (n.status === 'active' && !open[id]) fresh.push(id);
      if (open[id] && n.closedBy) ended.push([id, 'interrupt']);
      else if (open[id] && n.auto) {
        ended.push([id, 'complete', n.calls && n.done]);
        if (n.calls && n.done > callEnd) callEnd = n.done;
      }
    });
    if (!fresh.length && !ended.length) return instance;
    var inst = clone(instance);
    inst.log = inst.log || [];
    var at = now || util.nowIso();
    ended.forEach(function (x) { inst.log.push({ at: x[2] || at, event: x[1], element: x[0], note: '' }); });
    fresh.forEach(function (id) {
      // chamada de novo em curso porque a instância chamada foi reaberta: mantém o início
      var was = d.nodes[id].called && startOf(instance, id);
      if (was) { inst.activities = inst.activities || {}; factsOf(inst, id).started = was; }
      inst.log.push({ at: callEnd || at, event: 'start', element: id, note: '' });
    });
    return inst;
  }

  // Há chamadas concluídas pela instância chamada cujo período ainda está aberto no histórico?
  function callsEnded(graph, workflow, instance, called) {
    if (!called || !Object.keys(called).some(function (id) { return called[id].status === 'done'; })) return false;
    var d = derive(graph, workflow, instance, called);
    return segments(instance).some(function (g) { var n = d.nodes[g.id]; return !g.end && n && n.calls && n.auto; });
  }

  // Ids dos nós pela sequência do fluxo (ordem topológica; os ciclos são cortados). Um ramo fica junto, a junção
  // vem depois de todos os ramos, o fluxo de um evento de fronteira depois do fluxo normal, e o interior de um
  // sub-processo logo a seguir a ele.
  function flowOrder(graph) {
    var scopes = {};
    Object.keys(graph.nodes).forEach(function (id) {
      var p = graph.nodes[id].parent || '';
      (scopes[p] = scopes[p] || []).push(id);
    });
    function next(id) {
      var out = graph.nodes[id].outgoing.map(function (f) { return graph.flows[f].target; });
      return out.concat(Object.keys(graph.nodes).filter(function (b) { return graph.nodes[b].attachedTo === id; }));
    }
    function sorted(ids) {
      var seen = {}, post = [];
      function visit(id) {
        if (seen[id]) return;
        seen[id] = true;
        next(id).reverse().forEach(visit);
        post.push(id);
      }
      // raízes: eventos de início, depois o que não tem entradas, por fim o que sobrar (ciclos soltos)
      function rank(id) {
        var n = graph.nodes[id];
        return n.kind === 'start' ? 0 : !n.incoming.length && n.kind !== 'boundary' ? 1 : 2;
      }
      ids.slice().sort(function (a, b) { return rank(a) - rank(b) || ids.indexOf(a) - ids.indexOf(b); }).reverse().forEach(visit);
      return post.reverse();
    }
    var out = [];
    (function add(parent) {
      sorted(scopes[parent] || []).forEach(function (id) { out.push(id); add(id); });
    })('');
    return out;
  }

  /*
   * Passagens guardadas de um ciclo: a instância sem os eventos do histórico que já estão nelas, e os períodos de cada uma
   * {atividade: [segmentos]}. Os `passes` correspondem aos últimos retrabalhos do histórico, pela ordem (as datas deles
   * podem ter sido corrigidas; os retrabalhos anteriores à existência dos registos ficam como estão no histórico).
   */
  function splitPasses(instance, d) {
    var passes = instance.passes || [], log = instance.log || [], past = {};
    if (!passes.length) return { current: instance, past: past, older: '' };
    var reworks = [];
    log.forEach(function (e, k) { if (e.event === 'rework') reworks.push(k); });
    // o que está antes do último retrabalho sem registo fica como o histórico o tem
    var from = reworks.length > passes.length ? reworks[reworks.length - passes.length - 1] : -1;
    reworks = reworks.slice(-passes.length);
    var cut = {};   // atividade -> posição no histórico do último retrabalho que a arquivou
    passes.forEach(function (p, i) {
      var k = reworks[i - (passes.length - reworks.length)];
      Object.keys(p.activities).forEach(function (id) {
        var a = p.activities[id];
        if (k !== undefined) cut[id] = k;
        (past[id] = past[id] || []).push({ id: id, pass: i + 1, start: a.started || a.done, end: a.done || p.at,
          kind: !a.done ? 'restart' : a.skipped ? 'skip' : a.forced ? 'force' : 'complete',
          startDayOnly: !!(a.started ? a.startedDayOnly : a.doneDayOnly), endDayOnly: !!(a.done ? a.doneDayOnly : p.atDayOnly) });
      });
    });
    // em curso sem ter recomeçado depois do retrabalho (não foi interrompida por ele): o período é o atual
    Object.keys(cut).forEach(function (id) {
      var restarted = log.some(function (e, k) { return k > cut[id] && e.event === 'start' && e.element === id; });
      if (!restarted && d.nodes[id] && d.nodes[id].status === 'active') delete cut[id];
    });
    var current = Object.assign({}, instance, { log: log.filter(function (e, k) { return !(k > from && k < cut[e.element]); }) });
    return { current: current, past: past, older: from >= 0 ? log[from].at : '' };
  }

  /*
   * O que um elemento (atividade ou gateway exclusivo) fez em cada passagem de um ciclo: as guardadas (pass 1..) e, no fim,
   * a atual (pass 0). [] se não está em nenhuma passagem guardada.
   * -> [{pass, dates: [{id, field, at, dayOnly, record}], forced, skipped, active, flow, rework}]
   *   dates: as da atividade ('start', 'done') e as dos eventos de fronteira dela ('boundary'), ou a da decisão ('gateway', ou
   *          'rework' na que fechou a passagem); `at` é '' se não se sabe. Cada uma como em disorder().
   *   fixed: a data não se edita (a conclusão vem do interior ou da instância chamada)
   * node: o elemento derivado, ou null se já não está no diagrama (então não há passagem atual).
   */
  function elementPasses(graph, instance, id, node) {
    var out = [];
    function date(k, el, field, at, dayOnly) { return { id: el, field: field, at: at || '', dayOnly: !!dayOnly, record: k }; }
    function fired(k, map, days) {
      return Object.keys(map || {}).filter(function (b) { return map[b] && (b === id || (graph.nodes[b] && graph.nodes[b].attachedTo === id)); })
        .map(function (b) { return date(k, b, 'boundary', map[b], (days || {})[b]); });
    }
    (instance.passes || []).forEach(function (p, i) {
      var k = i + 1, a = p.activities[id], g = p.gateways[id], events = fired(k, p.boundaries, p.boundaryDayOnly);
      if (p.gateway === id) out.push({ pass: k, dates: [date(k, id, 'rework', p.at, p.atDayOnly)], flow: p.flow, rework: true });
      else if (g) out.push({ pass: k, dates: [date(k, id, 'gateway', g.at, g.dayOnly)], flow: g.flow });
      else if (a || events.length) out.push({ pass: k, forced: !!(a && a.forced), skipped: !!(a && a.skipped),
        dates: (a ? [date(k, id, 'start', a.started, a.startedDayOnly)].concat(a.done ? date(k, id, 'done', a.done, a.doneDayOnly) : []) : []).concat(events) });
    });
    if (!out.length || !node) return out;
    var now = { pass: 0, dates: [] };
    if (node.kind === 'xor') {
      if (node.decision && node.status === 'done') {
        now.flow = node.decision;
        now.dates.push(date(0, id, 'gateway', decisionAt(instance, id), (instance.gatewayDayOnly || {})[id]));
      }
    } else {
      now.forced = !!node.forced; now.skipped = !!node.skipped; now.active = node.status === 'active';
      if (now.active || node.done) now.dates.push(date(0, id, 'start', startOf(instance, id), ((instance.activities || {})[id] || {}).startedDayOnly));
      if (node.done) {
        var done = date(0, id, 'done', node.done, node.doneDayOnly);
        if (node.follow || node.auto) done.fixed = true;
        now.dates.push(done);
      }
      now.dates = now.dates.concat(fired(0, instance.boundaries, instance.boundaryDayOnly));
    }
    return out.concat(now);
  }

  // Elementos com datas numa passagem guardada, ou com diário, que já não estão no diagrama (ou já não são uma decisão)
  function goneElements(graph, instance) {
    var ids = {};
    (instance.passes || []).forEach(function (p) {
      Object.keys(p.activities).forEach(function (id) { if (!graph.nodes[id]) ids[id] = true; });
      Object.keys(p.gateways).concat(p.gateway).forEach(function (id) { if (!graph.nodes[id] || graph.nodes[id].outgoing.length < 2) ids[id] = true; });
      Object.keys(p.boundaries).forEach(function (id) { if (!graph.nodes[id] || !graph.nodes[graph.nodes[id].attachedTo]) ids[id] = true; });
    });
    Object.keys(instance.activities || {}).forEach(function (id) { if (!graph.nodes[id] && (instance.activities[id].journal || []).length) ids[id] = true; });
    return Object.keys(ids);
  }

  // Dados para o gráfico de Gantt: uma linha por atividade (sequência do fluxo), com os respetivos segmentos
  function timeline(graph, workflow, instance, now, called) {
    var d = derive(graph, workflow, instance, called), split = splitPasses(instance, d), segs = segments(split.current);
    var past = split.past, now2 = (instance.passes || []).length + 1;
    // chamada que terminou sem que nada tenha ainda sido feito nesta instância: o período fecha na conclusão derivada
    segs.forEach(function (g) { var n = d.nodes[g.id]; if (!g.end && n && n.calls && n.auto) { g.end = n.done; g.kind = 'complete'; } });
    var t0 = instance.created || '', end = now || util.nowIso();
    // fora do caminho: o fluxo não passou pela atividade nem vai passar (ex.: ramo que a decisão deixou de seguir),
    // mesmo que tenha ficado registada como concluída
    var onPath = function (id) { return d.nodes[id].reached || d.nodes[id].reachable; };
    var rows = flowOrder(graph).filter(function (id) { return graph.nodes[id].kind === 'activity' && (onPath(id) || past[id]); }).map(function (id) {
      // só o que foi ou está a ser realizado: sem saltos, nem períodos por fechar de atividades que já não estão ativas
      var mine = onPath(id) ? segs.filter(function (g) { return g.id === id && g.kind !== 'skip' && (g.end || d.nodes[id].status === 'active'); }) : [], last = mine[mine.length - 1];
      if (d.nodes[id].auto && last && last.end) last.end = d.nodes[id].done;
      // passagem de cada período: 1.. as guardadas, a seguinte é a atual, 0 as anteriores aos registos
      if (instance.passes) mine.forEach(function (g) { g.pass = split.older && g.end && g.end <= split.older ? 0 : now2; });
      if (past[id]) mine = past[id].filter(function (g) { return g.kind !== 'skip'; }).concat(mine).sort(function (a, b) { return Date.parse(a.start) - Date.parse(b.start); });
      var row = { id: id, name: graph.nodes[id].name || id, status: d.nodes[id].status, segments: mine };
      if (graph.nodes[id].parent) row.parent = graph.nodes[id].parent;
      return row;
    }).filter(function (r) { return r.segments.length; });
    var all = segs;
    Object.keys(past).forEach(function (id) { all = all.concat(past[id]); });
    all.forEach(function (g) { if (g.start && (!t0 || g.start < t0)) t0 = g.start; if (g.end && g.end > end && instance.cancelled) end = g.end; });
    return { start: t0, end: end, rows: rows };
  }

  // Os nós que o retrabalho que fechou `pass` reabriu, com o interior dos sub-processos: {id: true}
  function passNodes(graph, pass) {
    var set = {};
    function add(id) {
      if (set[id] || !graph.nodes[id]) return;
      set[id] = true;
      (graph.nodes[id].children || []).forEach(add);
    }
    if (validPass(graph, pass)) loopNodes(graph, pass.gateway, graph.flows[pass.flow].target).forEach(add);
    Object.keys(pass.activities).concat(Object.keys(pass.gateways)).forEach(add);
    return set;
  }

  // A instância como estava antes do retrabalho que fechou `pass`: o ciclo com os factos do registo, o resto como está.
  // Aplica-se do último retrabalho para o primeiro.
  function rewind(graph, instance, pass) {
    var inst = clone(instance), set = passNodes(graph, pass);
    ['activities', 'gateways', 'gatewayDates', 'gatewayDayOnly', 'boundaries', 'boundaryDayOnly', 'endDates'].forEach(function (k) { inst[k] = inst[k] || {}; });
    Object.keys(set).forEach(function (id) {
      var kind = graph.nodes[id].kind, a = pass.activities[id], g = pass.gateways[id];
      if (kind === 'activity') {
        clearBoundaries(graph, inst, id);
        var journal = (inst.activities[id] || {}).journal;
        var f = inst.activities[id] = { done: '', forced: false, skipped: false, checks: (inst.activities[id] || {}).checks || {} };
        if (journal) f.journal = journal;
        if (a && a.started) { f.started = a.started; f.startedDayOnly = !!a.startedDayOnly; }
        // um sub-processo que terminou pelo interior volta a terminar por ele
        if (a && a.done && !(a.auto && graph.nodes[id].follow)) { f.done = a.done; f.doneDayOnly = !!a.doneDayOnly; f.forced = !!a.forced; f.skipped = !!a.skipped; }
      }
      if (kind === 'xor') {
        clearDecision(inst, id);
        if (g) { inst.gateways[id] = g.flow; if (g.at) inst.gatewayDates[id] = g.at; if (g.dayOnly) inst.gatewayDayOnly[id] = true; }
      }
      if (kind === 'end') delete inst.endDates[id];
    });
    Object.keys(pass.boundaries).forEach(function (id) {
      if (!graph.nodes[id]) return;
      inst.boundaries[id] = pass.boundaries[id];
      if ((pass.boundaryDayOnly || {})[id]) inst.boundaryDayOnly[id] = true;
    });
    inst.log = (inst.log || []).filter(function (e) { return !set[e.element]; });   // as datas são as do registo
    return inst;
  }

  // O gateway e o fluxo do retrabalho ainda existem no diagrama?
  function validPass(graph, p) { return !!graph.nodes[p.gateway] && !!graph.flows[p.flow] && graph.flows[p.flow].source === p.gateway; }

  // Nós que o token pode voltar a percorrer depois de um retrabalho: os do ciclo, também pelos eventos de fronteira e por dentro
  function againNodes(graph, gid, target) {
    var back = reach(graph, gid, false), out = {}, seen = {}, stack = [target];
    var hosted = {};
    Object.keys(graph.nodes).forEach(function (id) { var h = graph.nodes[id].attachedTo; if (h) (hosted[h] = hosted[h] || []).push(id); });
    function add(id) {
      if (out[id]) return;
      out[id] = true;
      (graph.nodes[id].children || []).forEach(add);
      (hosted[id] || []).forEach(add);
    }
    seen[target] = true;
    while (stack.length) {
      var id = stack.pop();
      if (back[id]) add(id);
      graph.nodes[id].outgoing.map(function (f) { return graph.flows[f].target; }).concat(hosted[id] || []).forEach(function (k) {
        if (!seen[k]) { seen[k] = true; stack.push(k); }
      });
    }
    return out;
  }

  /*
   * Percurso de um token do arranque à atividade atual, pelos fluxos que a instância seguiu.
   *   { steps: [{ via, from, to, flow?, pass, arrive, leave, rework? }], current: [ids] }
   * via: start | flow | boundary (da atividade para o evento disparado) | enter/exit (interior de um sub-processo) | jump
   * O token é um só: os ramos paralelos seguem-se um após outro, o que leva à atividade atual no fim. Quando um ramo
   * acaba (na junção que espera pelos outros, num fim, numa atividade em curso), o passo seguinte parte de outro
   * sítio (`from` não é o `to` anterior). `current`: onde o fluxo está parado (vazio se chegou ao fim).
   * Ciclos: cada passagem guardada (`passes`) percorre-se até ao gateway do retrabalho; o passo `rework` segue o fluxo que
   * volta atrás e daí repete-se só o que está no ciclo. `pass`: 1.. (a última é a atual), como em timeline().
   * arrive/leave: datas (ISO) de chegada e saída nessa passagem; '' se o elemento não tem data própria, ou ainda em curso.
   */
  function route(graph, workflow, instance, called, withRefs) {
    var now = derive(graph, workflow, instance, called), ids = Object.keys(now.nodes);
    var steps = [], pos = '', visited = {}, arrived = {}, exited = {};
    // um sub-processo seguido não conta: o token está no interior
    function stopped(status) { return ids.filter(function (id) { return now.nodes[id].status === status && !graph.nodes[id].follow; }); }
    var current = stopped('active');
    if (!current.length) current = stopped('waiting');

    // As vistas a percorrer, por ordem: o estado antes de cada retrabalho e, no fim, o atual. goal: onde cada uma acaba
    var passes = instance.passes || [], inst = splitPasses(instance, now).current, goal = {};
    current.forEach(function (id) { goal[id] = true; });
    var views = [{ inst: inst, d: now, goal: goal, pass: passes.length + 1 }];
    for (var k = passes.length - 1; k >= 0; k--) {
      inst = rewind(graph, inst, passes[k]);
      if (!validPass(graph, passes[k])) continue;
      goal = {};
      goal[passes[k].gateway] = true;
      views.unshift({ inst: inst, d: derive(graph, workflow, inst, called), goal: goal, pass: k + 1, rework: passes[k] });
    }
    var view = views[0], st = view.d.nodes;

    function exits(id) {
      var n = graph.nodes[id], out = [];
      if (n.follow) innerStarts(graph, id).forEach(function (k) { if (st[k].reached) out.push({ via: 'enter', from: id, to: k }); });
      if (n.kind === 'activity') ids.forEach(function (b) { if (st[b].attachedTo === id && st[b].reached) out.push({ via: 'boundary', from: id, to: b }); });
      n.outgoing.forEach(function (f) { if (view.d.takenFlows[f]) out.push({ via: 'flow', from: id, to: graph.flows[f].target, flow: f }); });
      return out;
    }
    // Para ordenar os ramos: '' se não leva ao fim da vista, senão o início mais recente do que lá está em curso
    function rank(from) {
      var seen = {}, stack = [from], best = '';
      seen[from] = true;
      while (stack.length) {
        var id = stack.pop();
        if (view.goal[id]) { var r = '1' + (st[id].kind === 'activity' ? startOf(view.inst, id) : ''); if (r > best) best = r; }
        exits(id).forEach(function (x) { if (!seen[x.to]) { seen[x.to] = true; stack.push(x.to); } });
      }
      return best;
    }
    // Ordem estável: em caso de empate, o interior, os eventos de fronteira e os fluxos, pela ordem do diagrama
    function ordered(list) {
      if (list.length < 2) return list;
      return list.map(function (x, i) { return { x: x, i: i, r: rank(x.to) }; })
        .sort(function (a, b) { return a.r < b.r ? -1 : a.r > b.r ? 1 : a.i - b.i; })
        .map(function (o) { return o.x; });
    }
    function when(x) {
      var s = st[x.to], n = graph.nodes[x.to], at = '', rework = view.rework;
      if (rework && x.to === rework.gateway) at = rework.at;
      else if (n.kind === 'activity') {
        var start = startOf(view.inst, x.to) || s.done;
        // o tempo de um sub-processo seguido conta no interior
        if (n.follow && !s.closedBy) return x.via === 'exit' ? [s.done, s.done] : [start, start];
        return [start, s.done || (rework && goalOpen(x.to) ? rework.at : '')];
      }
      else if (n.kind === 'xor') at = s.decision ? decisionAt(view.inst, x.to) : '';
      else if (n.kind === 'boundary') at = s.firedAt;
      else if (n.kind === 'start' && !n.parent) at = instance.created;
      else if (n.kind === 'end') at = s.at;
      return [at || '', at || ''];
    }
    // De onde vem uma data de um passo: {id, field, at, dayOnly, record} (record: a passagem guardada que a tem, 0 = a instância)
    function ref(id, field, at, dayOnly) {
      if (!at) return null;
      var record = 0;
      if (field === 'rework') record = view.pass;
      else if (field !== 'created' && field !== 'end') {
        for (var j = view.pass; !record && j <= passes.length; j++) if (validPass(graph, passes[j - 1]) && passNodes(graph, passes[j - 1])[id]) record = j;
      }
      return { id: id, field: field, at: at, dayOnly: !!dayOnly, record: record };
    }
    function refs(x, t) {
      var id = x.to, s = st[id], n = graph.nodes[id], rework = view.rework;
      if (rework && id === rework.gateway) { var r = ref(id, 'rework', t[0], rework.atDayOnly); return [r, r]; }
      if (n.kind === 'activity') {
        var f = (view.inst.activities || {})[id] || {};
        var started = ref(id, 'start', startOf(view.inst, id), f.startedDayOnly), done = ref(id, 'done', s.done, s.doneDayOnly);
        // um sub-processo seguido não tem conclusão própria: vem do interior
        if (n.follow && !s.closedBy) return x.via === 'exit' ? [null, null] : [started, started];
        return [started || done, done];
      }
      var one = n.kind === 'xor' ? ref(id, 'gateway', t[0], (view.inst.gatewayDayOnly || {})[id])
        : n.kind === 'boundary' ? ref(id, 'boundary', t[0], s.firedDayOnly)
        : n.kind === 'start' ? ref(id, 'created', t[0], instance.createdDayOnly)
        : ref(id, 'end', t[0], s.atDayOnly);
      return [one, one];
    }
    // Atividade do ciclo que estava em curso quando o retrabalho a reabriu: o período acaba aí
    function goalOpen(id) { var a = view.rework.activities[id]; return !!a && !a.done; }
    function step(x) {
      var t = when(x);
      x.pass = view.pass; x.arrive = t[0]; x.leave = t[1];
      if (withRefs) { var from = refs(x, t); x.arriveRef = from[0]; x.leaveRef = from[1]; }
      steps.push(x);
      pos = x.to;
    }
    function leaveSub(id) { exited[id] = true; step({ via: 'exit', from: pos, to: id }); }
    function walk(list) {
      var inside = list.filter(function (x) { return x.via === 'enter'; }).length;
      ordered(list).forEach(function (x) {
        step(x);
        var n = graph.nodes[x.to], by = arrived[x.to] = arrived[x.to] || {};
        by[x.flow || x.from] = true;
        // uma junção paralela só segue com a última chegada
        if (!visited[x.to] && !(n.kind === 'and' && Object.keys(by).length < n.incoming.length)) { visited[x.to] = true; walk(exits(x.to)); }
        if (x.via === 'enter' && !--inside && st[x.from].status === 'done') leaveSub(x.from);
      });
    }
    walk(ids.filter(function (id) { return graph.nodes[id].kind === 'start' && !graph.nodes[id].parent; })
      .map(function (id) { return { via: 'start', from: '', to: id }; }));
    views.slice(1).forEach(function (next) {
      if (!steps.length) return;
      var p = view.rework, target = graph.flows[p.flow].target, again = againNodes(graph, p.gateway, target);
      Object.keys(again).forEach(function (id) {
        delete visited[id];
        delete exited[id];
        // na junção continua a contar o que chegou de fora do ciclo
        Object.keys(arrived[id] || {}).forEach(function (f) { if (again[graph.flows[f] ? graph.flows[f].source : f]) delete arrived[id][f]; });
      });
      view = next; st = view.d.nodes;
      walk([{ via: 'flow', from: p.gateway, to: target, flow: p.flow, rework: true }]);
      // o ciclo estava dentro de um sub-processo que agora terminou: sai-se dele e segue-se
      for (var s = graph.nodes[target].parent; s; s = graph.nodes[s].parent) {
        if (st[s].status !== 'done' || exited[s] || !visited[s]) continue;
        leaveSub(s);
        walk(exits(s).filter(function (x) { return x.via === 'flow'; }));
      }
    });
    // o último ramo pode acabar noutro sítio (ex.: um evento que não interrompe a atividade em curso)
    if (steps.length && current.length && !view.goal[pos]) {
      step({ via: 'jump', from: pos, to: current.slice().sort(function (a, b) { return rank(a) < rank(b) ? -1 : rank(a) > rank(b) ? 1 : 0; }).pop() });
    }
    return { steps: steps, current: current };
  }

  /*
   * Datas que fazem o percurso avançar e voltar atrás: um elemento com data posterior à de outro que vem depois dele no
   * fluxo (ou um início posterior à própria conclusão). -> [{before, after}], cada um {id, field, at, dayOnly, record}.
   * Ramos paralelos não contam: cada um compara-se com o que o precede, não com o passo anterior do percurso.
   */
  function disorder(graph, workflow, instance, called) {
    var last = {}, out = [], seen = {};
    function key(r) { return [r.record, r.id, r.field].join('/'); }
    function check(before, after) {
      if (!before || !after || !earlier(after.at, before.at, before.dayOnly || after.dayOnly)) return;
      var k = key(before) + '>' + key(after);
      if (!seen[k]) { seen[k] = true; out.push({ before: before, after: after }); }
    }
    function later(a, b) { return !a ? b : !b ? a : Date.parse(a.at) >= Date.parse(b.at) ? a : b; }
    route(graph, workflow, instance, called, true).steps.forEach(function (x) {
      if (x.via === 'jump') return;
      // um evento de fronteira dispara durante a atividade: compara-se com o início dela
      var prev = last[x.from], from = prev && (x.via === 'boundary' ? prev.arrive : prev.leave);
      check(from, x.arriveRef);
      if (x.via !== 'exit') check(x.arriveRef, x.leaveRef);
      // sem data própria (junções, sub-processos à saída), o que vem antes passa adiante
      var here = { arrive: x.arriveRef || from, leave: x.leaveRef || x.arriveRef || from };
      var join = graph.nodes[x.to].kind === 'and' && !x.rework && last[x.to];
      if (join) here = { arrive: later(join.arrive, here.arrive), leave: later(join.leave, here.leave) };
      last[x.to] = here;
    });
    return out;
  }

  var rawActions = {
    toggleCheck: toggleCheck, setCheckUri: setCheckField('uri'), setCheckNote: setCheckField('note'), setCheckValue: setCheckField('value'),
    complete: complete, fireBoundary: fireBoundary, setFired: setFired, setDone: setDone, setStart: setStart, force: forceOrSkip(false), skip: forceOrSkip(true), reopen: reopen, decide: decide,
    reopenDecision: reopenDecision, setDecisionDate: setDecisionDate, cancel: cancel, reactivate: reactivate, clearOrphans: clearOrphans, setNotes: setNotes, setDescription: setDescription, addJournal: addJournal, editJournal: editJournal, removeJournal: removeJournal,
    setAssignees: setAssignees, setCalled: setCalled, clearCalled: clearCalled,
    setCreated: setCreated, setEndDate: setEndDate, setPassDate: setPassDate
  };
  var actions = {};
  Object.keys(rawActions).forEach(function (name) {
    actions[name] = function (graph, workflow, instance, args) {
      var called = args && args.called;
      // o que as instâncias chamadas terminaram entretanto fica registado antes da ação
      var from = callsEnded(graph, workflow, instance, called) ? stamp(graph, workflow, instance, args.now, called) : instance;
      var next = rawActions[name](graph, workflow, from, args);
      return next === from ? instance : stamp(graph, workflow, next, next.updated, called);
    };
  });

  return {
    stamp: stamp,
    resolveCalled: resolveCalled,
    finishedAt: finishedAt,
    startOf: startOf,
    decisionAt: decisionAt,
    segments: segments, journalPasses: journalPasses, journalPass: journalPass, elementPasses: elementPasses, goneElements: goneElements, disorder: disorder,
    timeline: timeline,
    route: route,
    ruleOk: ruleOk,
    ruleText: ruleText,
    derive: derive,
    computeDeadlines: computeDeadlines,
    alerts: alerts,
    tasks: tasks,
    impact: impact,
    actions: actions
  };
});
