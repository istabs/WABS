/*
 * #/w/<id>/i/<instId> — seguimento de uma instância.
 * Esquerda: diagrama (viewer) com marcadores por estado e etiquetas "marcadas/total".
 * Direita: decisões pendentes, cartões das atividades ativas (checklist), lista de atividades,
 * órfãos, notas e histórico. Cada ação grava o ficheiro de imediato.
 * Um sub-processo seguido é um cartão de grupo com os cartões interiores por baixo; o seu interior está
 * normalmente noutro plano do diagrama, para onde se muda ao escolher um elemento de lá.
 */
(function () {
  var h = WF.util.h, fill = WF.util.fill, ui = WF.ui, E = WF.engine, t = WF.i18n.t;

  function stateLabel(st) {
    if (st === 'pending') return t('Pendente');
    if (st === 'active') return t('Ativa');
    if (st === 'waiting') return t('À espera');
    if (st === 'done') return t('Concluída');
    return st;
  }
  function eventLabel(code) {
    switch (code) {
      case 'create': return t('Criada');
      case 'check': return t('Entregável marcado');
      case 'uncheck': return t('Entregável desmarcado');
      case 'complete': return t('Atividade concluída');
      case 'force': return t('Concluída à força');
      case 'skip': return t('Saltada');
      case 'reopen': return t('Atividade reaberta');
      case 'decide': return t('Decisão');
      case 'undecide': return t('Decisão reaberta');
      case 'rework': return t('Retrabalho');
      case 'cancel': return t('Cancelada');
      case 'reactivate': return t('Reativada');
      case 'cleanup': return t('Limpeza');
      case 'start': return t('Atividade iniciada');
      case 'redate': return t('Data de conclusão alterada');
      case 'redate_start': return t('Data de início alterada');
      case 'uri': return t('URI alterado');
      case 'note': return t('Nota alterada');
      case 'value': return t('Valor alterado');
      case 'notes': return t('Notas da instância');
      case 'description': return t('Descrição alterada');
      case 'boundary': return t('Evento disparado');
      case 'redate_event': return t('Data do evento alterada');
      case 'interrupt': return t('Atividade interrompida');
      case 'assign': return t('Responsáveis alterados');
      case 'call': return t('Instância chamada ligada');
      case 'uncall': return t('Instância chamada desligada');
      case 'redate_created': return t('Data de início da instância alterada');
      case 'redate_pass': return t('Data de uma passagem alterada');
      case 'journal': return t('Entrada de diário');
      case 'rejournal': return t('Entrada de diário alterada');
      case 'unjournal': return t('Entrada de diário apagada');
      default: return code;
    }
  }
  function kindLabel(k) {
    if (k === 'complete') return t('Concluída');
    if (k === 'force') return t('Forçada');
    if (k === 'skip') return t('Saltada');
    if (k === '') return t('Em curso');
    if (k === 'restart') return t('Reiniciada');
    return k;
  }
  var MARKERS = ['wf-done', 'wf-active', 'wf-waiting', 'wf-pending', 'wf-forced', 'wf-ahead', 'wf-taken', 'wf-checked', 'wf-selected', 'wf-risk', 'wf-late', 'wf-timer-due'];

  // Só cria ligações para URIs seguros (http, https, mailto ou relativos)
  function safeHref(uri) { return WF.util.safeUri(uri); }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = h('textarea', { style: 'position:fixed;opacity:0' }, text);
      document.body.append(ta); ta.select();
      try { document.execCommand('copy') ? resolve() : reject(new Error('copy')); } catch (e) { reject(e); } finally { ta.remove(); }
    });
  }
  // Ficheiro local (file:///…): o browser não o abre a partir de uma página web; mostra-se o caminho para copiar
  function localLink(path, text, cls) {
    var btn = h('button', { type: 'button', class: 'link small copy-path', title: path }, t('Copiar caminho'));
    btn.onclick = function () {
      copyText(path).then(function () { btn.textContent = t('Copiado'); }, function () { btn.textContent = t('Não foi possível copiar'); });
      setTimeout(function () { btn.textContent = t('Copiar caminho'); }, 1800);
    };
    return h('span', { class: 'local-link' }, text && h('span', { class: cls || '' }, text, ' '), h('code', { class: 'path' }, path), ' ', btn);
  }
  function link(uri, text, cls) {
    var local = WF.util.localPath(uri);
    if (local) return localLink(local, text, cls);
    var doc = WF.util.docsPath(uri);
    if (doc) return h('a', { class: cls || 'ext', href: '#', title: uri, onclick: function (e) { e.preventDefault(); ui.docs.open(doc); } }, text || '↗');
    var href = safeHref(uri);
    return href ? h('a', { class: cls || 'ext', href: href, target: '_blank', rel: 'noopener noreferrer', title: uri,
      onclick: function (e) { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); ui.preview(href); } }, text || '↗') : null;
  }

  // Quem chamou esta instância, confirmado no ficheiro de quem chamou (`called_by` fica depois de desligar)
  async function findCaller(repo, inst) {
    var by = inst.calledBy;
    if (!by) return null;
    try {
      var other = await repo.loadInstance(by.workflow, by.instance);
      var a = (other.activities || {})[by.activity] || {};
      var same = function (l) { return !!l && l.workflow === inst.workflow && l.instance === inst.id; };
      var past = !same(a.called);
      if (past && !(a.calledPast || []).some(same)) return null;
      var w = await repo.loadWorkflow(by.workflow);
      var node = w.graph && w.graph.nodes[by.activity];
      return { workflow: by.workflow, instance: by.instance, title: other.title || other.id, activity: (node && node.name) || by.activity, past: past };
    } catch (e) { return null; }
  }

  ui.instance = async function (el, ctx, params) {
    var repo = ctx.repo, ro = ctx.readOnly;
    var loaded = await repo.loadWorkflow(params.wf);
    var wf = loaded.wf, graph = loaded.graph;
    var inst = await repo.loadInstance(params.wf, params.inst);
    var folder = await repo.instanceFolder(params.wf, params.inst);
    // Estado das instâncias chamadas; `memo` guarda o que foi lido delas, para as secções as poderem incluir
    var memo, called;
    async function loadCalled() {
      memo = repo.calledMemo();
      memo.workflows[wf.id] = loaded;
      called = await repo.calledOf(inst, memo);
    }
    await loadCalled();
    var d = E.derive(graph, wf, inst, called);
    var callNames = {};   // id do workflow chamado -> nome, ou null se não existir
    for (var cid in d.nodes) {
      var target = d.nodes[cid].calls;
      if (!target || target in callNames) continue;
      try { var tw = target === wf.id ? loaded : await repo.loadWorkflow(target); callNames[target] = tw.wf.name || target; }
      catch (e) { callNames[target] = null; }
    }
    var caller = await findCaller(repo, inst);
    var al = E.alerts(d, ui.today());   // riscos e atrasos (recalculado em cada pintura)
    var selected = null;
    var marked = [];   // [{id, cls}] marcadores aplicados no diagrama

    var fitBtn = h('button', { class: 'fit-btn', title: t('Ajustar o diagrama à janela'), innerHTML: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10h14M6.5 6.5L3 10l3.5 3.5M13.5 6.5L17 10l-3.5 3.5"/></svg>', onclick: function () { ui.fitWidth(canvas); } });
    var origBtn = h('button', { class: 'fit-btn fit-btn-1', title: t('Tamanho original (100%)'), onclick: function () { ui.fitOriginal(canvas); } }, '1:1');
    var canvasEl = h('div', { class: 'designer-canvas' }, fitBtn, origBtn, ui.zoomButtons(function () { return canvas; }));
    var panelEl = h('div', { class: 'instance-panel-body' });
    var barState = h('span');
    var barBtns = h('span', { class: 'btns' });
    var replay = null;   // reprodução em curso (ou o token que ficou à vista no fim)
    var playBtn = h('button', { class: 'play-btn', 'data-act': 'replay', onclick: function () { if (playBtn.classList.contains('on')) stopReplay(); else startReplay(); } });
    var folderEl = h('span', { class: 'folder' });
    function paintFolder() { folderEl.textContent = folder.length ? folder.join(' › ') + ' › ' : ''; }
    paintFolder();

    var panelAside = h('aside', { class: 'designer-panel instance-panel' }, panelEl);
    var canvas;
    fill(el, h('div', { class: 'designer' },
      h('div', { class: 'designer-bar' },
        h('p', { class: 'crumbs' }, h('a', { href: '#/' }, t('Workflows')), ' › ',
          h('a', { href: ui.router.href('workflow', { wf: wf.id }) }, wf.name || wf.id), ' › ',
          folderEl, inst.title || inst.id),
        h('span', { class: 'spacer' }), barState, playBtn, ui.replaySpeed(), barBtns),
      h('div', { class: 'designer-main' }, canvasEl, ui.splitter(panelAside, function () { if (canvas) canvas.resized(); }), panelAside)));

    /* ---------- viewer ---------- */
    var viewer = new window.BpmnViewer({ container: canvasEl });
    await viewer.importXML(loaded.xml);
    canvas = viewer.get('canvas'); var registry = viewer.get('elementRegistry'), overlays = viewer.get('overlays');
    var eventBus = viewer.get('eventBus');
    WF.ctx.viewer = viewer;

    // Ao abrir: zoom a 100%, com a atividade ativa ao centro
    ctx.afterMount = function () {
      ui.fitOriginal(canvas);
      ui.centerOn(canvas, currentIds().map(function (id) { return registry.get(id); }));
    };
    ctx.cleanup = function () { ui.journal.leave(); stopReplay(); viewer.destroy(); if (WF.ctx.viewer === viewer) WF.ctx.viewer = null; };

    // Atividades e decisões ativas (ou, sem nenhuma, à espera); de um sub-processo aberto contam só as interiores
    function currentIds() {
      function stopped(status) { return Object.keys(d.nodes).filter(function (id) { return isTask(id) && d.nodes[id].status === status; }); }
      var ids = stopped('active');
      if (!ids.length) ids = stopped('waiting');
      var outer = {};
      ids.forEach(function (id) {
        var e = registry.get(id);
        for (var p = graph.nodes[id].parent; e && p; p = graph.nodes[p].parent) {
          var box = registry.get(p);
          if (box && canvas.findRoot(box) === canvas.findRoot(e)) outer[p] = true;
        }
      });
      return ids.filter(function (id) { return !outer[id]; });
    }

    function nameOf(id) { var n = graph.nodes[id]; return (n && n.name) || id; }
    function depthOf(id) { var k = 0; for (var p = graph.nodes[id] && graph.nodes[id].parent; p; p = graph.nodes[p].parent) k++; return k; }
    // Atividades e decisões de um nó fechado por um sub-processo (forçado, saltado…) são só de leitura
    function canAct(n) { return can() && !n.closedBy; }

    // Muda o diagrama para o plano onde está o elemento (interior de um sub-processo recolhido)
    function showPlane(id) {
      var element = registry.get(id);
      if (!element) return;
      var root = canvas.findRoot(element);
      if (!root || root === canvas.getRootElement()) return;
      canvas.setRootElement(root);
      canvas.scrollToElement(element);
    }
    // Primeiro elemento interior que está noutro plano que não o do sub-processo ('' se o interior está expandido)
    function innerPlaneElement(sid) {
      var outer = registry.get(sid);
      return (graph.nodes[sid].children || []).filter(function (k) {
        var e = registry.get(k);
        return e && outer && canvas.findRoot(e) !== canvas.findRoot(outer);
      })[0] || '';
    }

    function mark(id, cls) {
      if (!registry.get(id)) return;
      canvas.addMarker(id, cls);
      marked.push({ id: id, cls: cls });
    }

    function paintDiagram() {
      marked.forEach(function (m) { if (registry.get(m.id)) canvas.removeMarker(m.id, m.cls); });
      marked = [];
      overlays.remove({ type: 'wf' });
      var checkedDo = {};
      Object.keys(d.nodes).forEach(function (id) {
        var n = d.nodes[id];
        var cls = { done: 'wf-done', active: 'wf-active', waiting: 'wf-waiting', pending: 'wf-pending' }[n.status];
        if (n.kind === 'activity' && n.status === 'pending' && n.ahead) cls = 'wf-ahead';
        if (n.kind === 'boundary' && n.armed) cls = 'wf-active';
        mark(id, cls);
        if (al.byId[id] && n.kind === 'activity') mark(id, 'wf-' + (al.byId[id] === 'late' ? 'late' : 'risk'));
        if (al.timersDue[id]) mark(id, 'wf-timer-due');
        if (n.kind === 'activity') {
          if (n.forced) mark(id, 'wf-forced');
          if (n.total) {
            if (registry.get(id)) overlays.add(id, 'wf', {
              position: { top: -9, right: 14 },
              html: h('div', { class: 'wf-badge' + (n.ruleOk ? ' ok' : '') }, n.checked + '/' + n.total)
            });
          }
          if (n.follow && n.innerTotal && registry.get(id)) {
            overlays.add(id, 'wf', {
              position: { top: -9, right: 14 },
              html: h('div', { class: 'wf-badge' + (n.innerDone === n.innerTotal ? ' ok' : '') }, n.innerDone + '/' + n.innerTotal)
            });
          }
          n.inputs.forEach(function (i) { if (i.dataObject && n.checks[i.id] && n.checks[i.id].checked) checkedDo[i.id] = true; });
        }
      });
      Object.keys(checkedDo).forEach(function (id) { mark(id, 'wf-checked'); });
      Object.keys(d.takenFlows).forEach(function (id) { mark(id, 'wf-taken'); });
      if (selected) mark(selected, 'wf-selected');
    }

    eventBus.on('element.click', function (e) {
      var target = e.element.labelTarget || e.element;
      if (d.nodes[target.id] && isTask(target.id)) {
        selected = target.id;
        repaint();
        var card = panelEl.querySelector('[data-activity="' + target.id + '"],[data-gateway="' + target.id + '"]');
        if (card) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    });

    /* ---------- reprodução do percurso ---------- */
    function paintPlay(on) {
      playBtn.classList.toggle('on', on);
      playBtn.title = on ? t('Parar a reprodução') : t('Ver o percurso da instância, do arranque à atividade atual');
      fill(playBtn, h('span', { class: 'play-icon', 'aria-hidden': 'true', innerHTML: '<svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">' + (on ? '<rect x="1.5" y="1.5" width="9" height="9" rx="1"/>' : '<path d="M2.5 1v10l8-5z"/>') + '</svg>' }),
        on ? t('Parar') : t('Percurso'));
    }
    function stopReplay() { if (replay) replay.stop(); replay = null; }
    function startReplay() {
      stopReplay();
      var route = E.route(graph, wf, inst, called);
      if (!route.steps.length) { ui.toast(t('O diagrama não tem evento de início.'), 'error'); return; }
      replay = ui.replay(viewer, { graph: graph, wf: wf, inst: inst, called: called, host: canvasEl, route: route, onEnd: function () { paintPlay(false); } });
      paintPlay(true);
    }
    paintPlay(false);

    /* ---------- gravar ---------- */
    var chain = Promise.resolve();
    function commit(next, opts) {
      inst = next;
      d = E.derive(graph, wf, inst, called);
      if (!(opts && opts.quiet)) { stopReplay(); repaint(); }   // o percurso pode ter mudado
      var snapshot = next;
      chain = chain.then(async function () {
        var saved = await ui.saveWithConflict(function (force) { return repo.saveInstance(snapshot, { force: force }); });
        if (!saved) await ctx.refresh(); // voltar ao que está no disco
      });
      return chain;
    }

    function act(name, args, opts) {
      var next;
      try { next = E.actions[name](graph, wf, inst, Object.assign({ called: called }, args)); }
      catch (e) { ui.toast(e.message, 'error'); return Promise.resolve(); }
      var ev = next.log.filter(function (e) { return e.event !== 'start'; }).map(function (e) { return e.event; }).pop() || '';
      var p = commit(next, opts);
      if (ev === 'rework') ui.toast(t('Retrabalho: as atividades do ciclo foram reabertas.'));
      return p;
    }

    /* ---------- atividades de chamada ---------- */

    async function linkCalled(activity, workflow, instance) {
      await act('setCalled', { activity: activity, workflow: workflow, instance: instance });
      await loadCalled();
      d = E.derive(graph, wf, inst, called);
      stopReplay();
      repaint();
    }

    function callerRef(activity) { return { workflow: wf.id, instance: inst.id, activity: activity }; }

    async function createCalled(n) {
      var title = await ui.prompt({ title: t('Criar instância chamada'), label: t('Título'), value: inst.title || '', ok: t('Criar'), maxlength: 120 });
      if (!title) return;
      var made;
      try { made = await repo.createInstance(n.calls, title, folder, '', callerRef(n.id)); }
      catch (e) { ui.toast(e.message, 'error'); return; }
      await linkCalled(n.id, n.calls, made.id);
    }

    async function pickCalled(n) {
      var rows = (await repo.listInstances(n.calls)).filter(function (r) { return r.inst && !r.inst.cancelled && !(n.calls === wf.id && r.id === inst.id); });
      if (!rows.length) { ui.toast(t('Não há instâncias deste workflow para ligar.'), 'error'); return; }
      var select = h('select', { 'data-role': 'called-pick' }, rows.map(function (r) {
        return h('option', { value: r.id }, (r.folder.length ? r.folder.join(' › ') + ' › ' : '') + (r.inst.title || r.id));
      }));
      var ok = await ui.confirm({ title: t('Ligar instância existente'), ok: t('Ligar'), body: h('label', null, t('Instância'), select) });
      if (!ok) return;
      var id = select.value;
      try {
        // a referência inversa escreve-se primeiro: a ligação que conta é a da atividade
        var other = await repo.loadInstance(n.calls, id);
        other.calledBy = callerRef(n.id);
        await repo.saveInstance(other);
      } catch (e) { ui.toast(e.message, 'error'); return; }
      await linkCalled(n.id, n.calls, id);
    }

    // As instâncias ligadas (e as que estas chamam), pela ordem do diagrama:
    // [{activity, name, level, inst, wf, graph, d, al, called, subs}]
    function calledTree(src, level, seen) {
      var out = [];
      Object.keys(src.d.nodes).forEach(function (id) {
        var c = src.d.nodes[id].called;
        if (!c) return;
        var key = c.workflow + '/' + c.instance, other = memo.instances[key], w = memo.workflows[c.workflow];
        if (!other || !w || !w.graph || seen[key]) return;
        seen[key] = true;
        var states = E.resolveCalled(other, function (wfId, iid) {
          var i = memo.instances[wfId + '/' + iid], l = memo.workflows[wfId];
          return i ? { graph: l && l.graph, wf: l && l.wf, inst: i } : null;
        });
        var sd = E.derive(w.graph, w.wf, other, states);
        var item = { activity: id, name: (src.graph.nodes[id] && src.graph.nodes[id].name) || id, level: level,
          inst: other, wf: w.wf, graph: w.graph, d: sd, al: E.alerts(sd, ui.today()), called: states };
        item.subs = calledTree(item, level + 1, seen);
        out.push(item);
      });
      return out;
    }
    var tree = [];   // recalculada em cada pintura
    function allCalled(list) {
      return (list || tree).reduce(function (out, s) { return out.concat(s, allCalled(s.subs)); }, []);
    }
    function calledTitle(s) { return s.inst.title || s.inst.id; }
    function calledHref(s) { return ui.router.href('instance', { wf: s.inst.workflow, inst: s.inst.id }); }
    function calledHead(s) {
      return h('h4', { class: 'called-head' }, '↳ ' + s.name + ': ', h('a', { href: calledHref(s) }, calledTitle(s)));
    }

    function instanceLink(l, text) { return h('a', { href: ui.router.href('instance', { wf: l.workflow, inst: l.instance }) }, text || l.instance); }

    function callBox(n) {
      var c = n.called, name = callNames[n.calls];
      var parts = [h('div', { class: 'note-line' }, name == null
        ? h('span', { class: 'warn' }, t('O workflow chamado «{id}» não existe.', { id: n.calls }))
        : [t('Chama o workflow') + ' ', h('a', { href: ui.router.href('workflow', { wf: n.calls }) }, name)])];
      if (c) {
        var warn = c.exists === false ? t('A instância chamada não existe ou não se consegue ler.')
          : c.loop ? t('A chamada volta a uma instância anterior: forma um ciclo.')
          : c.status === 'cancelled' ? t('A instância chamada está cancelada: desligue-a ou crie outra.')
          : c.status === 'stuck' ? t('A instância chamada está bloqueada.') : '';
        parts.push(h('div', { class: 'note-line called-line' }, t('Instância chamada') + ': ',
          c.exists === false ? h('code', null, c.instance) : instanceLink(c, c.title), ' ',
          c.status && h('span', { class: 'badge ' + c.status }, ui.STATUS[c.status]), ' ',
          canAct(n) && h('button', { type: 'button', class: 'link small', 'data-act': 'unlink', onclick: function () { act('clearCalled', { activity: n.id }); } }, t('Desligar'))));
        if (warn) parts.push(h('div', { class: 'note-line warn' }, warn));
      }
      var free = !c || c.exists === false || c.status === 'cancelled';
      if (free && name != null && canAct(n) && n.status === 'active') parts.push(h('div', { class: 'card-actions' },
        h('button', { type: 'button', class: 'primary', 'data-act': 'call-create', onclick: function () { createCalled(n); } }, t('Criar instância chamada')),
        h('button', { type: 'button', 'data-act': 'call-link', onclick: function () { pickCalled(n); } }, t('Ligar existente…'))));
      if (c && c.exists !== false) parts.push(h('a', { class: 'btn big-btn', 'data-act': 'open-called', href: ui.router.href('instance', { wf: c.workflow, inst: c.instance }) },
        t('Abrir a instância chamada') + ' →'));
      if (n.calledPast.length) parts.push(h('div', { class: 'note-line muted small' }, t('Passagens anteriores') + ': ',
        n.calledPast.map(function (l, k) { return [k > 0 && ', ', instanceLink(l)]; })));
      return h('div', { class: 'call-box' }, parts);
    }

    /* ---------- painel ---------- */

    function can() { return !ro && !inst.cancelled; }

    function stateBadge(n) {
      var label = n.ahead ? t('{state} (antecipadamente)', { state: stateLabel(n.status) }) : stateLabel(n.status);
      return h('span', { class: 'badge st-' + n.status + (n.forced ? ' forced' : '') }, label);
    }

    async function askNote(title, label) {
      return ui.prompt({ title: title, label: label, ok: t('Confirmar') });
    }

    function listSelect(n, i, c, editable) {
      var opts = (i.options || []).slice();
      if (c.value && opts.indexOf(c.value) < 0) opts.push(c.value); // opção entretanto removida do workflow
      return h('select', { class: 'value', disabled: !editable,
        onchange: function (e) { act('setCheckValue', { activity: n.id, input: i.id, value: e.target.value }); } },
        h('option', { value: '', selected: !c.value }, t('— escolher —')),
        opts.map(function (o) { return h('option', { value: o, selected: o === c.value }, (i.options || []).indexOf(o) < 0 ? t('{option} (removida)', { option: o }) : o); }));
    }

    function multiBox(n, i, c, editable) {
      var cur = c.values || [], opts = (i.options || []).concat(cur.filter(function (x) { return (i.options || []).indexOf(x) < 0; }));
      return h('div', { class: 'multi' }, opts.map(function (o) {
        return h('label', null, h('input', { type: 'checkbox', checked: cur.indexOf(o) >= 0, disabled: !editable,
          onchange: function (e) {
            var next = cur.filter(function (x) { return x !== o; });
            if (e.target.checked) next.push(o);
            act('setCheckValue', { activity: n.id, input: i.id, value: next });
          } }), ' ' + ((i.options || []).indexOf(o) < 0 ? t('{option} (removida)', { option: o }) : o));
      }));
    }

    // Valor pré-preenchido por fórmula (ainda não alterado à mão)?
    function calcShown(n, i, c) { return !!(n.calc && n.calc[i.id] && !c.value); }
    function calcTitle(n, i, c) {
      if (!(n.calc && n.calc[i.id])) return '';
      return calcShown(n, i, c) ? (i.formula ? t('Valor calculado pela fórmula: {f}', { f: i.formula }) : t('Data de criação da instância')) : t('Valor alterado à mão; o calculado seria {v}', { v: calcText(i, n.calc[i.id]) });
    }
    function calcText(i, canon) { return WF.model.displayValue(i.type, canon); }
    function resetCalc(n, i, c) {
      if (!(n.calc && n.calc[i.id] && c.value && c.value !== n.calc[i.id])) return null;
      return h('button', { class: 'link small', type: 'button', disabled: !can() || !!n.done, title: t('Repor o valor calculado: {v}', { v: calcText(i, n.calc[i.id]) }),
        onclick: function () { act('setCheckValue', { activity: n.id, input: i.id, value: '' }); } }, t('↺ calculado'));
    }

    // Valor (registado ou calculado) fora dos limites: aviso, ou erro se os limites são obrigatórios
    function rangeMsg(i, canon) {
      var msg = WF.model.checkRange(i, canon);
      return msg ? h('span', { class: 'range-msg ' + (WF.model.limitsWarn(i) ? 'warn' : 'bad'), role: 'status' }, msg) : null;
    }

    // Valor recusado por limites obrigatórios: fica no campo para se corrigir, assinalado como não gravado
    function markRejected(i, input) {
      var extra = input.parentNode, old = extra.querySelector('.range-msg');
      if (old) old.remove();
      input.removeAttribute('aria-invalid');
      var canon = WF.model.normalizeValue(i.type, input.value);
      if (i.type !== 'money' || canon === null || WF.model.limitsWarn(i) || !WF.model.checkRange(i, canon)) return;
      input.setAttribute('aria-invalid', 'true');
      extra.insertBefore(rangeMsg(i, canon), input.nextSibling);
    }

    // Ligações de um entregável, à vista: o documento desta instância e o modelo do workflow
    function itemLinks(i, c) {
      // o que não dá para abrir (ex.: C:\\… ou \\\\servidor\\…) mostra-se como texto para copiar, em vez de desaparecer
      var show = function (uri, text) { return uri && (link(uri, text) || localLink(uri, text)); };
      var links = [show(c.uri, t('↗ documento')), show(i.uri, t('↗ modelo'))].filter(Boolean);
      return links.length ? h('div', { class: 'item-links' }, links) : null;
    }

    // O link acabado de colar mostra-se sem redesenhar o cartão. Se a caixa se perdeu o foco por um clique, espera-se
    // que o botão do rato suba: a linha nova deslocaria o botão (ex.: «Concluir») e o clique perdia-se.
    var pointerDown = false;
    panelEl.addEventListener('pointerdown', function () {
      pointerDown = true;
      var up = function () { pointerDown = false; document.removeEventListener('pointerup', up, true); document.removeEventListener('pointercancel', up, true); };
      document.addEventListener('pointerup', up, true);
      document.addEventListener('pointercancel', up, true);
    }, true);
    function refreshLinks(li, activity, i) {
      var draw = function () {
        if (!li.isConnected) return; // entretanto o painel foi redesenhado, já com o link
        var old = li.querySelector('.item-links'), next = itemLinks(i, d.nodes[activity].checks[i.id] || {});
        if (old) old.remove();
        if (next) li.insertBefore(next, li.querySelector('.chk-extra'));
        var summary = panelEl.querySelector('details.deliverables');
        if (summary) summary.replaceWith(deliverablesSection());
      };
      if (pointerDown) document.addEventListener('pointerup', function () { setTimeout(draw); }, { once: true });
      else draw();
    }

    function checklist(n, editable) {
      return h('ul', { class: 'checklist' }, n.inputs.map(function (i) {
        var c = n.checks[i.id] || { checked: false, uri: '', note: '', value: '' };
        return h('li', { class: 'chk' + (c.checked ? ' on' : ''), 'data-input': i.id },
          h('label', { class: 'chk-main' },
            h('input', { type: 'checkbox', checked: !!c.checked, disabled: !editable,
              onchange: function (e) { act('toggleCheck', { activity: n.id, input: i.id, checked: e.target.checked }); } }),
            h('span', { class: 'chk-label' }, (i.link && c.uri && link(c.uri, i.label || t('(sem nome)'), 'doc-link')) || i.label || t('(sem nome)')),
            i.dataObject && h('span', { class: 'tag' }, t('Data Object'))),
          itemLinks(i, c),
          h('div', { class: 'chk-extra' },
            i.link && !n.done && h('input', { type: 'url', class: 'uri', placeholder: t('Link do documento desta instância'), value: c.uri || '', disabled: !editable,
              onchange: function (e) {
                var li = e.target.closest('li');
                act('setCheckUri', { activity: n.id, input: i.id, value: e.target.value.trim() }, { quiet: true });
                refreshLinks(li, n.id, i);
              } }),
            (i.type === 'date' || i.type === 'today') && h('input', { type: 'date', class: 'value' + (calcShown(n, i, c) ? ' calc' : ''), min: '0001-01-01', max: '9999-12-31', placeholder: t('AAAA-MM-DD'), value: c.value || (n.calc && n.calc[i.id]) || '', title: calcTitle(n, i, c), disabled: !editable,
              onchange: function (e) { act('setCheckValue', { activity: n.id, input: i.id, value: e.target.value }, { quiet: true }); } }),
            (i.type === 'money' || i.type === 'number' || i.type === 'real') && h('input', { type: 'text', class: 'value', inputmode: i.type === 'number' ? 'numeric' : 'decimal', placeholder: i.type === 'money' ? '0,00 €' : i.type === 'number' ? '0' : '0,0',
              value: WF.model.displayValue(i.type, c.value || (n.calc && n.calc[i.id]) || ''), title: calcTitle(n, i, c), disabled: !editable,
              onchange: function (e) { markRejected(i, e.target); act('setCheckValue', { activity: n.id, input: i.id, value: e.target.value }); } }),
            (i.type === 'date' || i.type === 'today' || i.type === 'money' || i.type === 'number' || i.type === 'real') && resetCalc(n, i, c),
            i.type === 'money' && rangeMsg(i, c.value || (n.calc && n.calc[i.id]) || ''),
            i.type === 'list' && listSelect(n, i, c, editable),
            i.type === 'checklist' && multiBox(n, i, c, editable),
            i.type !== 'bool' && !(n.done && !c.note) && h('input', { type: 'text', class: 'note', placeholder: i.type === 'text' ? t('Texto') : t('Nota'), value: c.note || '', disabled: !editable,
              onchange: function (e) { act('setCheckNote', { activity: n.id, input: i.id, value: e.target.value }, { quiet: true }); } })));
      }));
    }

    function pad(x) { return (x < 10 ? '0' : '') + x; }
    function localStr(iso) {
      var d = new Date(iso);
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    }
    // 'AAAA-MM-DD HH:MM' (hora local) → ISO UTC, ou '' se inválido
    function parseLocal(v) {
      var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(String(v).trim());
      if (!m) return '';
      var d = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]);
      if (isNaN(d) || d.getMonth() !== m[2] - 1 || d.getDate() !== +m[3] || d.getHours() !== +m[4]) return '';
      return WF.util.nowIso(d);
    }

    // Início/conclusão: basta o dia ('AAAA-MM-DD'); sem hora assumem-se as 12:00 locais. -> {at, dayOnly} ou null
    function parseWhen(v) {
      var day = String(v).trim(), dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(day);
      var at = parseLocal(dayOnly ? day + ' 12:00' : day);
      return at ? { at: at, dayOnly: dayOnly } : null;
    }
    async function editWhen(action, target, title, iso, dayOnly) {
      var v = await ui.prompt({ title: title, label: t('AAAA-MM-DD, com HH:MM opcional (hora local)'),
        value: !iso ? '' : dayOnly ? WF.util.localDate(iso) : localStr(iso), ok: t('Guardar') });
      if (v == null) return;
      var when = parseWhen(v);
      if (!when) { ui.toast(t('Data inválida (use AAAA-MM-DD, com HH:MM opcional).'), 'error'); return; }
      act(action, Object.assign({ at: when.at, dayOnly: when.dayOnly }, target));
    }

    // Texto do prazo de uma atividade: «Prazo: 11/12/26 (estimado) — faltam 3 dias» / «… — 2 dias de atraso»
    function deadlineText(n) {
      var dl = n.deadline;
      if (!dl) return '';
      var txt = t('Prazo: {date}', { date: ui.fmtDay(dl.due) }) + (dl.estimated ? ' ' + t('(estimado)') : '');
      if (n.done) return txt;
      var left = WF.util.diffDays(ui.today(), dl.due);
      return txt + ' — ' + ui.dueText(left);
    }

    // Como se chega à data de um evento com timer: a regra e, depois de a atividade começar, as contas
    function timerText(n, b) {
      var c = b.timer, name = b.name || b.id;
      if (!c) return '';
      if (c.fraction) {
        if (!n.deadline) return t('«{name}»: {fraction} do prazo da atividade, que não tem prazo, por isso não há data.', { name: name, fraction: c.fraction });
        if (!b.timerDue) return t('«{name}»: {fraction} do tempo entre o início da atividade e o prazo.', { name: name, fraction: c.fraction });
        var p = String(c.fraction).split('/');
        return t('«{name}»: {fraction} dos {span} dias entre o início ({start}) e o prazo ({due}) = {days} dias após o início.', {
          name: name, fraction: c.fraction, span: b.timerSpan, start: ui.fmtDay(b.timerStart),
          due: ui.fmtDay(n.deadline.due) + (n.deadline.estimated ? ' ' + t('(estimado)') : ''),
          days: Math.round(b.timerSpan * p[0] / p[1])
        });
      }
      var unit = c.unit === 'weeks' ? t('semanas') : c.unit === 'months' ? t('meses') : t('dias');
      return b.timerDue ? t('«{name}»: {amount} {unit} após o início ({start}).', { name: name, amount: c.amount, unit: unit, start: ui.fmtDay(b.timerStart) })
                        : t('«{name}»: {amount} {unit} após o início da atividade.', { name: name, amount: c.amount, unit: unit });
    }

    // Responsáveis da atividade: os do workflow, ou os trocados nesta instância
    function peopleLine(n) {
      return h('div', { class: 'note-line people-line' },
        n.departments.length > 0 && h('div', null, t('Departamentos') + ': ' + ui.people.departmentNames(n.departments)),
        t('Responsáveis') + ': ', ui.people.tags(n.assignees),
        canAct(n) && h('button', { type: 'button', class: 'link small', 'data-act': 'assign', onclick: async function () {
          var next = n.assignees;
          var ok = await ui.confirm({ title: t('Responsáveis de «{name}»', { name: n.name || n.id }), ok: t('Guardar'),
            body: ui.people.checks(n.assignees, false, function (ids) { next = ids; }, n.departments) });
          if (ok) act('setAssignees', { activity: n.id, assignees: next });
        } }, t('Alterar…')),
        canAct(n) && n.assigneesOverridden && h('button', { type: 'button', class: 'link small', 'data-act': 'unassign', onclick: function () {
          act('setAssignees', { activity: n.id, assignees: null });
        } }, t('Repor os do workflow')));
    }

    // Clicar no corpo de um cartão seleciona-o e mostra-o no diagrama
    function pickCard(id) {
      return function (e) {
        if (e.target.closest('button,input,select,textarea,a,label,summary')) return;
        e.stopPropagation();
        if (String(window.getSelection()) !== '') return;
        var changed = selected !== id;
        selected = id;
        if (changed) repaint();
        showPlane(id);
      };
    }

    function journalOf(aid) { return ((inst.activities || {})[aid] || {}).journal || []; }

    var journalOpen = new Set();   // atividades com o diário aberto (o painel é reconstruído a cada ação)

    // O que a secção do cartão e as passagens anteriores têm em comum. n: {id, name}
    function journalSource(n) {
      return {
        ref: { workflow: wf.id, instance: inst.id, activity: n.id },
        entries: function () { return journalOf(n.id); },
        passes: function () { return E.journalPasses(graph, inst, n.id); },
        canWrite: can,
        edit: function (id) { editJournalEntry(n, id); },
        remove: function (id) { return act('removeJournal', { activity: n.id, id: id }); }
      };
    }

    function journalSection(n) {
      return ui.journal.section(Object.assign(journalSource(n), {
        onFolder: ctx.paintHeader,
        open: journalOpen.has(n.id),
        onToggle: function (open) { if (open) journalOpen.add(n.id); else journalOpen.delete(n.id); }
      }));
    }

    function newJournalEntry(n) {
      var me = ui.people.me();
      ui.journal.open({
        title: t('Registar no diário de «{name}»', { name: n.name || n.id }),
        ok: t('Registar'),
        by: me ? ui.people.name(me) : '',
        people: ui.people.list(),
        passes: E.journalPasses(graph, inst, n.id),
        save: function (values) {
          var before = journalOf(n.id).length, was = journalOpen.has(n.id);
          journalOpen.add(n.id);   // para a entrada nova se ver
          act('addJournal', Object.assign({ activity: n.id }, values));
          var added = journalOf(n.id).length > before;
          if (!added && !was) journalOpen.delete(n.id);
          return added;
        }
      });
    }

    function editJournalEntry(n, id) {
      var entry = journalOf(n.id).filter(function (e) { return e.id === id; })[0];
      if (!entry) return;
      ui.journal.open({
        title: t('Editar a entrada do diário de «{name}»', { name: n.name || n.id }),
        ok: t('Guardar'),
        entry: entry,
        people: ui.people.list(),
        passes: E.journalPasses(graph, inst, n.id),
        save: function (values) {
          try { E.actions.editJournal(graph, wf, inst, Object.assign({ activity: n.id, id: id }, values)); }
          catch (e) { ui.toast(e.message, 'error'); return false; }
          act('editJournal', Object.assign({ activity: n.id, id: id }, values));
          return true;
        }
      });
    }

    // children: cartões interiores já construídos (sub-processo seguido)
    function card(n, children) {
      var editable = canAct(n) && !n.done;
      var meta = [];
      if (n.closedBy) meta.push(h('div', { class: 'note-line' }, t('Dentro de «{name}», que está fechado: só de leitura.', { name: nameOf(n.closedBy) })));
      if (n.follow && n.innerTotal) meta.push(h('div', { class: 'rule' + (n.innerDone === n.innerTotal ? ' ok' : '') }, t('Atividades interiores concluídas: {done}/{total}', { done: n.innerDone, total: n.innerTotal })));
      if (n.total) meta.push(h('div', { class: 'rule' + (n.ruleOk ? ' ok' : '') }, n.ruleText));
      if (n.skipped) meta.push(h('div', { class: 'note-line warn' }, t('Saltada com justificação (ver histórico).')));
      else if (n.forced) meta.push(h('div', { class: 'note-line warn' }, t('Concluída à força, sem cumprir a condição (ver histórico).')));
      if (n.stale) meta.push(h('div', { class: 'note-line warn' }, t('⚠ Concluída, mas a condição atual do workflow já não está cumprida ({rule}).', { rule: n.ruleText })));
      if (n.ahead) meta.push(h('div', { class: 'note-line' }, t('Concluída antecipadamente; ainda não foi alcançada pelo fluxo.')));
      var evs = Object.keys(d.nodes).map(function (k) { return d.nodes[k]; }).filter(function (b) { return b.kind === 'boundary' && b.attachedTo === n.id; });
      if (n.deadline) meta.push(h('div', { class: 'note-line deadline' + (al.byId[n.id] ? ' al-' + al.byId[n.id] : '') }, deadlineText(n)));
      if (n.deadlineVar) meta.push(h('div', { class: 'note-line muted small deadline-source' }, n.deadline
        ? t('Prazo contado a partir da data ${name}.', { name: n.deadlineVar })
        : t('Ainda sem prazo: a data ${name} não está preenchida.', { name: n.deadlineVar })));
      if (al.lateBy[n.id]) meta.push(h('div', { class: 'note-line warn' }, t('Concluída com {n} dia(s) de atraso', { n: al.lateBy[n.id] })));
      evs.filter(function (b) { return b.armed && b.timerDue; }).forEach(function (b) {
        meta.push(h('div', { class: 'note-line timer' + (al.timersDue[b.id] ? ' al-' + (b.interrupting ? 'late' : 'risk') : '') },
          al.timersDue[b.id] ? t('O evento «{name}» venceu em {date}.', { name: b.name || b.id, date: ui.fmtDay(b.timerDue) })
                             : t('O evento «{name}» vence em {date}.', { name: b.name || b.id, date: ui.fmtDay(b.timerDue) })));
      });
      evs.filter(function (b) { return b.timer; }).forEach(function (b) {
        meta.push(h('div', { class: 'note-line muted small timer-rule' }, timerText(n, b)));
      });
      evs.filter(function (b) { return b.firedAt; }).forEach(function (b) {
        var params = { name: b.name || b.id, date: ui.fmtWhen(b.firedAt, b.firedDayOnly) };
        meta.push(h('div', { class: 'note-line' }, b.interrupting
          ? t('Evento «{name}» disparado em {date} (a atividade foi interrompida).', params)
          : t('Evento «{name}» disparado em {date}.', params), ' ',
          canAct(n) && h('button', { type: 'button', class: 'link small', 'data-redate-event': b.id, onclick: function () {
            editWhen('setFired', { event: b.id }, t('Data do evento «{name}»', { name: b.name || b.id }), b.firedAt, b.firedDayOnly);
          } }, t('Editar data'))));
      });
      var buttons = [], startAt = (n.status === 'active' || n.done) ? E.startOf(inst, n.id) : '';
      var startDayOnly = !!((inst.activities || {})[n.id] || {}).startedDayOnly;
      var inner = n.follow && innerPlaneElement(n.id);
      if (inner) buttons.push(h('button', { 'data-act': 'inner', onclick: function () { showPlane(inner); } }, t('Ver interior')));
      if (can()) buttons.push(h('button', { 'data-act': 'journal', onclick: function () { newJournalEntry(n); } }, t('Registar no diário…')));
      if (canAct(n) && (n.status === 'active' || n.done || (n.follow && n.status === 'waiting'))) {
        buttons.push(h('button', { 'data-act': 'redate-start', onclick: function () {
          editWhen('setStart', { activity: n.id }, t('Data de início de «{name}»', { name: n.name || n.id }), startAt, startDayOnly);
        } }, t('Editar início')));
      }
      if (canAct(n)) {
        evs.filter(function (b) { return b.armed; }).forEach(function (b) {
          buttons.push(h('button', { 'data-act': 'boundary', 'data-event': b.id, class: al.timersDue[b.id] ? 'due ' + (b.interrupting ? 'al-late' : 'al-risk') : null,
            title: b.interrupting ? t('Interrompe a atividade e segue o fluxo do evento') : t('Segue o fluxo do evento sem interromper a atividade'),
            onclick: async function () {
              var note = await ui.prompt({ title: t('Disparar «{name}»', { name: b.name || b.id }), ok: t('Disparar'), allowEmpty: true,
                label: b.interrupting ? t('Isto interrompe «{name}». Nota (opcional)', { name: n.name || n.id }) : t('Nota (opcional)') });
              if (note !== null) act('fireBoundary', { event: b.id, note: note });
            } }, (b.trigger === 'timer' ? '⏱ ' : '⚡ ') + t('Disparar «{name}»', { name: b.name || b.id })));
        });
        if (!n.done) {
          if (!n.follow && !n.calls) buttons.push(h('button', { class: 'primary', 'data-act': 'complete', disabled: !(n.status === 'active' && n.ruleOk),
            title: n.ruleOk ? '' : t('A condição dos entregáveis ainda não está cumprida'),
            onclick: function () { act('complete', { activity: n.id }); } }, t('Concluir')));
          buttons.push(h('button', { 'data-act': 'force', onclick: async function () {
            var note = await askNote(t('Forçar conclusão de «{name}»', { name: n.name || n.id }), t('Justificação (obrigatória)'));
            if (note) act('force', { activity: n.id, note: note });
          } }, t('Forçar…')));
          buttons.push(h('button', { 'data-act': 'skip', onclick: async function () {
            var note = await askNote(t('Saltar «{name}»', { name: n.name || n.id }), t('Justificação (obrigatória)'));
            if (note) act('skip', { activity: n.id, note: note });
          } }, t('Saltar…')));
        } else {
          if (!n.follow && !(n.calls && n.auto)) buttons.push(h('button', { 'data-act': 'redate', onclick: function () {
            editWhen('setDone', { activity: n.id }, t('Data de conclusão de «{name}»', { name: n.name || n.id }), n.done, n.doneDayOnly);
          } }, t('Editar data')));
          // a conclusão derivada desfaz-se reabrindo uma atividade interior
          if (!n.auto) buttons.push(h('button', { 'data-act': 'reopen', onclick: function () { act('reopen', { activity: n.id }); } }, t('Reabrir')));
        }
      }
      return h('section', { class: 'card st-' + n.status + (n.follow ? ' subprocess' : '') + (al.byId[n.id] ? ' al-' + al.byId[n.id] : '') + (selected === n.id ? ' selected' : ''), 'data-activity': n.id, onclick: pickCard(n.id) },
        h('div', { class: 'card-head' }, h('h3', null, n.name || n.id), stateBadge(n)),
        !n.follow && peopleLine(n),
        passDates(inst, n, false),
        startAt && h('div', { class: 'note-line' }, t('Iniciada em {date}', { date: ui.fmtWhen(startAt, startDayOnly) })),
        n.done && h('div', { class: 'note-line' }, t('Concluída em {date}', { date: ui.fmtWhen(n.done, n.doneDayOnly) })),
        meta, n.calls ? callBox(n) : !n.follow && (n.inputs.length ? checklist(n, editable) : h('p', { class: 'muted small' }, t('Sem entregáveis.'))),
        journalSection(n),
        buttons.length > 0 && h('div', { class: 'card-actions' }, buttons),
        children && children.length > 0 && h('div', { class: 'card-children' }, children));
    }

    // Gateways exclusivos com decisão a tomar: tratados como atividades (linha na lista e cartão)
    function isDecision(id) { var n = d.nodes[id]; return n.kind === 'xor' && graph.nodes[id].outgoing.length >= 2; }
    function isTask(id) { return d.nodes[id].kind === 'activity' || isDecision(id); }
    function flowName(fid) { var f = graph.flows[fid]; return f.name || nameOf(f.target); }

    function decisionCard(n) {
      var pending = n.awaitingDecision;
      return h('section', { class: 'card decision st-' + n.status + (selected === n.id ? ' selected' : ''), 'data-gateway': n.id, onclick: pickCard(n.id) },
        h('div', { class: 'card-head' }, h('h3', null, '◇ ' + (n.name || t('Decisão'))), decisionBadge(n)),
        pending
          ? h('div', { class: 'card-actions' }, graph.nodes[n.id].outgoing.map(function (fid) {
              return h('button', { 'data-flow': fid, disabled: !canAct(n), onclick: function () { act('decide', { gateway: n.id, flow: fid }); } }, flowName(fid));
            }))
          : n.decision && n.status === 'done'
            ? h('div', { class: 'decided' }, h('span', null, t('Decisão') + ': '), h('strong', null, flowName(n.decision)), ' ',
                h('span', { class: 'muted small' }, E.decisionAt(inst, n.id) ? t('em {date}', { date: ui.fmtWhen(E.decisionAt(inst, n.id), !!(inst.gatewayDayOnly || {})[n.id]) }) : ''), ' ',
                canAct(n) && h('button', { class: 'link', 'data-redate-decision': n.id, onclick: function () {
                  editWhen('setDecisionDate', { gateway: n.id }, t('Data da decisão de «{name}»', { name: n.name || n.id }), E.decisionAt(inst, n.id), !!(inst.gatewayDayOnly || {})[n.id]);
                } }, t('Editar data')), ' ',
                canAct(n) && h('button', { class: 'link', 'data-reopen-decision': n.id, onclick: function () { act('reopenDecision', { gateway: n.id }); } }, t('Alterar decisão')))
            : h('p', { class: 'muted small' }, t('Ainda não alcançada pelo fluxo.')));
    }
    function decisionBadge(n) {
      if (n.awaitingDecision) return h('span', { class: 'badge st-active' }, t('A decidir'));
      return stateBadge(n);
    }

    var actsOpen = false;
    function taskIds(src) {
      return Object.keys(src.d.nodes).filter(function (id) {
        var n = src.d.nodes[id];
        return n.kind === 'activity' || (n.kind === 'xor' && src.graph.nodes[id].outgoing.length >= 2);
      });
    }
    // Uma linha por passagem com as datas da atividade, ou null se o ciclo não a repetiu.
    // `current`: incluir a passagem atual (o cartão já a mostra por extenso)
    function passDates(instance, node, current) {
      var list = E.activityPasses(instance, node).filter(function (p) { return current || p.pass; });
      if (!list.length) return null;
      return h('div', { class: 'pass-dates muted small' }, list.map(function (p) {
        var start = p.start ? ui.fmtWhen(p.start, p.startDayOnly) : '—';
        var end = p.end ? ui.fmtWhen(p.end, p.endDayOnly) : !p.pass ? (p.active ? t('agora') : '—') : t('não concluída');
        return h('div', { 'data-pass': p.pass }, (p.pass ? t('{n}.ª passagem', { n: p.pass }) : t('Passagem atual')) + ': ' +
          (p.start || p.end || p.active ? start + ' → ' + end : '—') + (p.skipped ? ' (' + t('Saltada') + ')' : p.forced ? ' (' + t('Forçada') + ')' : ''));
      }));
    }

    function countTasks(src) { return taskIds(src).filter(function (id) { return !src.d.nodes[id].follow; }).length; }
    // Linhas das atividades; `s` é a instância chamada (só de leitura: clicar abre-a) ou null para a própria
    function activityRows(src, s) {
      var alerts = s ? s.al : al, rows = [];
      taskIds(src).forEach(function (id) {
        var n = src.d.nodes[id], dec = n.kind === 'xor', depth = (s ? s.level : 0);
        for (var p = n.parent; p; p = src.d.nodes[p].parent) depth++;
        var target = dec && n.decision && src.graph.flows[n.decision];
        rows.push(h('li', { class: 'act-row st-' + n.status + (dec ? ' decision' : '') + (s ? ' of-called' : '') + (alerts.byId[id] ? ' al-' + alerts.byId[id] : '') + (!s && selected === id ? ' selected' : ''),
          'data-row': s ? null : id, 'data-called-row': s ? id : null, title: s ? calledTitle(s) : null,
          style: depth ? 'padding-left:' + (8 + depth * 18) + 'px' : null,
          onclick: s ? function () { location.hash = calledHref(s); }
                     : function () { selected = selected === id ? null : id; repaint(); if (selected) showPlane(id); } },
          h('span', { class: 'act-name' }, (s ? '↳ ' : '') + (dec ? '◇ ' : '') + (n.name || (dec ? t('Decisão') : id))),
          target && h('span', { class: 'muted small' }, '→ ' + (target.name || (src.graph.nodes[target.target] || {}).name || target.target)),
          !dec && !n.follow && n.assignees.length > 0 && h('span', { class: 'muted small' }, ui.people.names(n.assignees)),
          !dec && n.deadline && !n.done && h('span', { class: 'muted small', title: deadlineText(n) }, ui.fmtDay(n.deadline.due) + (n.deadline.estimated ? '*' : '')),
          !dec && n.total > 0 && h('span', { class: 'muted small' }, n.checked + '/' + n.total),
          n.follow && n.innerTotal > 0 && h('span', { class: 'muted small' }, n.innerDone + '/' + n.innerTotal),
          n.stale && h('span', { class: 'warn', title: t('A condição atual já não está cumprida') }, '⚠'),
          dec ? decisionBadge(n) : stateBadge(n),
          !dec && passDates(s ? s.inst : inst, n, true)));
        (s ? s.subs : tree).filter(function (x) { return x.activity === id; }).forEach(function (x) { rows = rows.concat(activityRows(x, x)); });
      });
      return rows;
    }
    function activitiesList() {
      var count = allCalled().reduce(function (k, s) { return k + countTasks(s); }, countTasks({ d: d, graph: graph }));
      return h('details', { class: 'activities', open: actsOpen, ontoggle: function (e) { actsOpen = e.target.open; } }, h('summary', null, t('Atividades') + ' (' + count + ')'),
        h('ul', { class: 'act-list' }, activityRows({ d: d, graph: graph }, null)));
    }

    function orphansSection() {
      if (!d.orphans.length) return null;
      var text = d.orphans.map(function (o) {
        if (o.kind === 'activity') return t('atividade «{id}»', { id: o.id });
        if (o.kind === 'boundary') return t('evento de fronteira «{id}»', { id: o.id });
        if (o.kind === 'check') return t('entregável «{id}» de «{activity}»', { id: o.id, activity: nameOf(o.activity) });
        return t('decisão do gateway «{id}»', { id: o.id });
      });
      return h('div', { class: 'banner warn orphans' },
        h('strong', null, t('Registos órfãos ({count})', { count: d.orphans.length }) + ': '),
        t('o workflow já não tem {items}. Os dados mantêm-se no ficheiro, caso a alteração seja desfeita.', { items: text.join(', ') }) + ' ',
        can() && h('button', { class: 'link', onclick: async function () {
          var ok = await ui.confirm({ title: t('Limpar órfãos'), message: t('Apagar definitivamente estes registos da instância?'), ok: t('Apagar'), danger: true });
          if (ok) act('clearOrphans', {});
        } }, t('Limpar')));
    }

    var notesOpen = null; // decidido na primeira pintura: aberto só se já houver notas
    function notesSection() {
      var others = allCalled().filter(function (s) { return s.inst.notes && s.inst.notes.trim(); });
      if (notesOpen === null) notesOpen = !!(inst.notes && inst.notes.trim()) || others.length > 0;
      return h('details', { class: 'notes-sec', open: notesOpen, ontoggle: function (e) { notesOpen = e.target.open; } }, h('summary', null, t('Notas')),
        h('textarea', { rows: 4, class: 'notes', disabled: !can(), value: inst.notes || '', placeholder: t('Notas livres sobre esta instância'),
          onchange: function (e) { act('setNotes', { notes: e.target.value }, { quiet: true }); } }),
        others.map(function (s) { return h('div', { class: 'called-notes' }, calledHead(s), h('p', { class: 'small' }, s.inst.notes)); }));
    }

    var logOpen = false, ganttOpen = false;
    // Uma linha do histórico; `src` é a instância a que pertence ({d, graph})
    function logLine(e, src, s) {
      var name = function (id) { var n = src.graph.nodes[id]; return (n && n.name) || id; };
      var who = e.element ? name(e.element) : '';
      var note = e.note;
      var when = function (x) { return /^\d{4}-\d{2}-\d{2}$/.test(x) ? ui.fmtDay(x) : ui.fmtDate(x); };
      if (e.event === 'check' || e.event === 'uncheck') {
        var n = src.d.nodes[e.element];
        var inp = n && n.inputs && n.inputs.filter(function (i) { return i.id === e.note; })[0];
        note = inp ? inp.label : e.note;
      } else if ((e.event === 'decide' || e.event === 'undecide' || e.event === 'rework') && src.graph.flows[e.note]) {
        var f = src.graph.flows[e.note]; note = f.name || name(f.target);
      } else if (e.event === 'cleanup' && /^\d+$/.test(String(e.note))) {
        note = +e.note === 1 ? t('{count} órfão removido', { count: e.note }) : t('{count} órfãos removidos', { count: e.note });
      } else if (e.event === 'assign') {
        note = !e.note || e.note === '—' ? t('Sem responsável') : ui.people.names(e.note.split(', '));
      } else if (e.event === 'redate' || e.event === 'redate_start' || e.event === 'redate_event' || e.event === 'redate_created' || e.event === 'redate_pass') {
        var pr = /^(\S+) → (\S+)$/.exec(String(e.note || ''));
        if (pr && !isNaN(Date.parse(pr[1])) && !isNaN(Date.parse(pr[2]))) {
          note = when(pr[1]) + ' → ' + when(pr[2]);
        }
      } else if (e.event === 'rejournal') {
        // com a data alterada, a nota é «de → para · texto»
        var mv = /^(—|\d{4}-\d{2}-\d{2}\S*) → (\d{4}-\d{2}-\d{2}\S*) · ([\s\S]*)$/.exec(String(e.note || ''));
        if (mv) note = (mv[1] === '—' ? mv[1] : when(mv[1])) + ' → ' + when(mv[2]) + ' · ' + mv[3];
      }
      return h('li', { class: s ? 'of-called' : null }, h('span', { class: 'muted' }, ui.fmtDate(e.at)), ' ',
        s && h('a', { class: 'log-called', href: calledHref(s), title: s.name }, '↳ ' + calledTitle(s)), s && ' ',
        h('strong', null, eventLabel(e.event)), who && (' — ' + who), note && (': ' + note));
    }
    function logSection() {
      // o da instância e os das chamadas, juntos, do mais recente para o mais antigo
      var rows = [];
      function add(log, src, s) { log.slice().reverse().forEach(function (e) { rows.push({ e: e, src: src, s: s }); }); }
      add(inst.log, { d: d, graph: graph }, null);
      allCalled().forEach(function (s) { add(s.inst.log || [], s, s); });
      rows.sort(function (a, b) { return a.e.at < b.e.at ? 1 : a.e.at > b.e.at ? -1 : 0; });
      return h('details', { class: 'log', open: logOpen, ontoggle: function (e) { logOpen = e.target.open; } }, h('summary', null, t('Histórico ({count})', { count: rows.length })),
        h('ul', null, rows.map(function (r) { return logLine(r.e, r.src, r.s); })));
    }

    function fmtDur(ms) {
      var m = Math.round(ms / 60000);
      if (m < 1) return t('<1 min');
      if (m < 120) return t('{n} min', { n: m });
      var hrs = m / 60;
      return hrs < 48 ? t('{n} h', { n: Math.round(hrs * 10) / 10 }) : t('{n} d', { n: Math.round(hrs / 24 * 10) / 10 });
    }

    var delivOpen = false;
    // Resumo dos entregáveis marcados (concretizados) de toda a instância e das chamadas, por atividade
    function deliverablesSection() {
      var groups = [], done = 0, total = 0;
      function collect(src, s) {
        Object.keys(src.d.nodes).forEach(function (id) {
          var n = src.d.nodes[id];
          if (n.kind !== 'activity') return;
          var rows = [];
          (n.inputs || []).forEach(function (i) {
            total++;
            var c = n.checks[i.id];
            if (!c || !c.checked) return;
            done++;
            var eff = c.value || (n.calc && n.calc[i.id]) || '';
            var val = i.type === 'checklist' ? (c.values || []).join(', ')
              : WF.model.displayValue(i.type, eff);
            rows.push(h('li', null,
              h('strong', null, (c.uri && link(c.uri, i.label || t('(sem nome)'), 'doc-link')) || i.label || t('(sem nome)')),
              val && h('span', { class: 'deliv-val' }, ': ' + val),
              i.type === 'money' && rangeMsg(i, eff),
              c.note && h('span', { class: 'muted' }, ' — ' + c.note),
              itemLinks(i, c)));
          });
          if (rows.length) groups.push(h('div', { class: 'deliv-group' + (s ? ' of-called' : '') },
            h('h4', null, s ? ['↳ ', h('a', { href: calledHref(s) }, calledTitle(s)), ' › '] : null, ui.nodeName(src.d, id)), h('ul', null, rows)));
          (s ? s.subs : tree).filter(function (x) { return x.activity === id; }).forEach(function (x) { collect(x, x); });
        });
      }
      collect({ d: d }, null);
      return h('details', { class: 'deliverables', open: delivOpen, ontoggle: function (e) { delivOpen = e.target.open; } },
        h('summary', null, t('Entregáveis concretizados') + ' (' + done + '/' + total + ')'),
        groups.length ? groups : h('p', { class: 'muted small' }, t('Nenhum entregável marcado.')));
    }

    function ganttSection() {
      var now = WF.util.nowIso();
      var own = E.timeline(graph, wf, inst, now, called);
      var subs = allCalled().map(function (s) { return { s: s, tl: E.timeline(s.graph, s.wf, s.inst, now, s.called) }; })
        .filter(function (x) { return x.tl.rows.length; });
      var lines = own.rows.length ? [own].concat(subs.map(function (x) { return x.tl; })) : subs.map(function (x) { return x.tl; });
      if (!lines.length) return null;
      // um só eixo de tempo: uma instância ligada depois de começar pode ser anterior a esta
      var t0 = Math.min.apply(null, lines.map(function (l) { return Date.parse(l.start); }));
      var t1 = Math.max(Math.max.apply(null, lines.map(function (l) { return Date.parse(l.end); })), t0 + 60000), span = t1 - t0;
      var pct = function (iso) { return Math.max(0, Math.min(100, (Date.parse(iso) - t0) / span * 100)); };
      function row(r, name, depth, of, s) {
        var dates = passDates(of, (s ? s.d : d).nodes[r.id], true);
        var bars = h('div', { class: 'gantt-row' + (s ? ' of-called' : '') }, h('div', { class: 'gantt-name', title: s ? calledTitle(s) + ' — ' + name : name, style: depth ? 'padding-left:' + (depth * 10) + 'px' : null }, (s ? '↳ ' : '') + name),
          h('div', { class: 'gantt-track' }, r.segments.map(function (g) {
            var end = g.end || (of.cancelled ? of.updated : now);
            var l = pct(g.start), w = Math.max(pct(end) - l, 0.8);
            var tip = name + ' — ' + kindLabel(g.kind) + '\n' + ui.fmtWhen(g.start, g.startDayOnly) + ' → ' + (g.end ? ui.fmtWhen(g.end, g.endDayOnly) : t('agora')) +
              '\n' + fmtDur(Date.parse(end) - Date.parse(g.start));
            return h('div', { class: 'gantt-bar k-' + (g.kind || 'open'), title: tip, style: 'left:' + l + '%;width:' + w + '%' });
          })));
        return dates ? h('div', { class: 'gantt-item' }, bars, dates) : bars;
      }
      // as linhas de cada instância chamada ficam debaixo da atividade que a chamou
      var placed = [];
      function below(list, activity) {
        var out = [];
        list.filter(function (s) { return !activity || s.activity === activity; }).forEach(function (s) {
          var x = subs.filter(function (y) { return y.s === s; })[0];
          if (!x || placed.indexOf(s) >= 0) return;
          placed.push(s);
          x.tl.rows.forEach(function (r) {
            var depth = s.level;
            for (var p = s.graph.nodes[r.id] && s.graph.nodes[r.id].parent; p; p = s.graph.nodes[p].parent) depth++;
            out.push(row(r, r.name, depth, s.inst, s));
            out = out.concat(below(s.subs, r.id));
          });
        });
        return out;
      }
      var rows = [];
      own.rows.forEach(function (r) { rows.push(row(r, r.name, depthOf(r.id), inst, null)); rows = rows.concat(below(tree, r.id)); });
      rows = rows.concat(below(tree, ''));
      return h('details', { class: 'gantt', open: ganttOpen, ontoggle: function (e) { ganttOpen = e.target.open; } }, h('summary', null, t('Cronograma')),
        h('div', { class: 'gantt-axis' }, h('span', null, ui.fmtDate(new Date(t0).toISOString())), h('span', null, ui.fmtDate(new Date(t1).toISOString()))),
        rows);
    }

    // Cartões a mostrar: as atividades ativas e a escolhida, cada uma dentro do cartão dos sub-processos que a contêm
    function expandedCards() {
      var ids = Object.keys(d.nodes).filter(function (id) {
        var n = d.nodes[id];
        return isTask(id) && (n.status === 'active' || (n.follow && n.status === 'waiting'));
      });
      if (selected && d.nodes[selected] && ids.indexOf(selected) < 0) ids.unshift(selected);
      ids.slice().forEach(function (id) {
        for (var p = d.nodes[id].parent; p; p = d.nodes[p].parent) if (ids.indexOf(p) < 0) ids.push(p);
      });
      // a escolhida (ou o grupo que a contém) primeiro; o resto pela ordem do diagrama
      var order = Object.keys(d.nodes), first = {};
      for (var s = selected; s && d.nodes[s]; s = d.nodes[s].parent) first[s] = true;
      ids.sort(function (a, b) { return (first[b] ? 1 : 0) - (first[a] ? 1 : 0) || order.indexOf(a) - order.indexOf(b); });
      function build(parent) {
        return ids.filter(function (id) { return (d.nodes[id].parent || '') === parent; }).map(function (id) {
          var n = d.nodes[id];
          return n.kind === 'xor' ? decisionCard(n) : card(n, n.follow ? build(id) : null);
        });
      }
      return build('');
    }

    function paintBar() {
      barState.className = 'badge ' + d.status;
      barState.textContent = ui.STATUS[d.status];
      fill(barBtns,
        !ro && (inst.cancelled
          ? h('button', { 'data-act': 'reactivate', onclick: function () { act('reactivate', {}); } }, t('Reativar'))
          : h('button', { 'data-act': 'cancel', onclick: async function () {
              var note = await ui.prompt({ title: t('Cancelar instância'), label: t('Motivo (opcional)'), ok: t('Cancelar instância'), allowEmpty: true });
              if (note !== null) act('cancel', { note: note });
            } }, t('Cancelar instância'))),
        !ro && h('button', { 'data-act': 'move', onclick: async function () {
          var f = await ui.askFolder(repo, wf.id, { title: t('Mover instância'), ok: t('Mover'), value: folder.join('/') });
          if (f == null) return;
          try { folder = await repo.moveInstance(wf.id, inst.id, f); paintFolder(); ui.toast(t('Instância movida.')); }
          catch (e) { ui.toast(e.message, 'error'); }
        } }, t('Mover…')),
        !ro && h('button', { class: 'danger', 'data-act': 'delete', onclick: async function () {
          var ok = await ui.confirm({ title: t('Apagar instância'), danger: true, ok: t('Apagar'), message: t('Apagar «{name}» e o respetivo ficheiro?', { name: inst.title || inst.id }) });
          if (!ok) return;
          try { await repo.deleteInstance(wf.id, inst.id); location.hash = ui.router.href('workflow', { wf: wf.id }); }
          catch (e) { ui.toast(e.message, 'error'); }
        } }, t('Apagar')));
    }

    // Datas do início da instância e de cada evento de fim alcançado
    function datesSection() {
      function row(label, at, dayOnly, attrs, edit) {
        return h('div', { class: 'note-line' }, label + ': ' + (at ? ui.fmtWhen(at, dayOnly) : '—') + ' ',
          edit && h('button', Object.assign({ type: 'button', class: 'link small', onclick: edit }, attrs), t('Editar data')));
      }
      var ends = Object.keys(d.nodes).map(function (k) { return d.nodes[k]; }).filter(function (n) { return n.kind === 'end' && n.status === 'done'; });
      return h('div', { class: 'run-dates' },
        row(t('Início'), inst.created, !!inst.createdDayOnly, { 'data-act': 'redate-created' }, can() && function () {
          editWhen('setCreated', {}, t('Data de início da instância'), inst.created, !!inst.createdDayOnly);
        }),
        ends.map(function (n) {
          var name = n.name || t('Fim');
          return row((n.parent ? nameOf(n.parent) + ' › ' : '') + t('Fim') + (n.name ? ' «' + n.name + '»' : ''), n.at, n.atDayOnly, { 'data-redate-end': n.id }, canAct(n) && function () {
            editWhen('setEndDate', { event: n.id }, t('Data do fim «{name}»', { name: name }), n.at, n.atDayOnly);
          });
        }));
    }

    var disorderOpen = true;
    // As datas que fazem o percurso saltar, com o botão para corrigir cada uma, esteja ela onde estiver
    function disorderSection() {
      var list = E.disorder(graph, wf, inst, called);
      if (!list.length) return null;
      var fields = { start: t('Início'), done: t('Fim'), gateway: t('Decisão'), boundary: t('Evento disparado'), rework: t('Retrabalho'), created: t('Início'), end: t('Fim') };
      function edit(r) {
        var name = nameOf(r.id), record = r.record;
        var title = { start: t('Data de início de «{name}»', { name: name }), done: t('Data de conclusão de «{name}»', { name: name }),
          gateway: t('Data da decisão de «{name}»', { name: name }), boundary: t('Data do evento «{name}»', { name: name }),
          rework: t('Data do retrabalho'), created: t('Data de início da instância'), end: t('Data do fim «{name}»', { name: name }) }[r.field];
        if (record) return editWhen('setPassDate', { pass: record, kind: r.field, id: r.field === 'rework' ? '' : r.id }, title, r.at, r.dayOnly);
        var action = { start: ['setStart', { activity: r.id }], done: ['setDone', { activity: r.id }], gateway: ['setDecisionDate', { gateway: r.id }],
          boundary: ['setFired', { event: r.id }], created: ['setCreated', {}], end: ['setEndDate', { event: r.id }] }[r.field];
        return editWhen(action[0], action[1], title, r.at, r.dayOnly);
      }
      function line(r) {
        var pass = r.record || ((inst.passes || []).length ? 0 : null);
        return h('div', { 'data-disorder': r.id + ':' + r.field }, h('strong', null, nameOf(r.id)), ' · ' + fields[r.field] + ': ' + ui.fmtWhen(r.at, r.dayOnly),
          pass === null ? '' : ' · ' + (pass ? t('{n}.ª passagem', { n: pass }) : t('Passagem atual')), ' ',
          can() && h('button', { type: 'button', class: 'link small', onclick: function () { edit(r); } }, t('Editar data')));
      }
      return h('details', { class: 'disorder', open: disorderOpen, ontoggle: function (e) { disorderOpen = e.target.open; } },
        h('summary', null, t('Datas fora de ordem') + ' (' + list.length + ')'),
        h('p', { class: 'muted small' }, t('Em cada par, a primeira data é posterior à segunda, que vem depois no fluxo: o percurso salta entre elas. Corrija a que está errada.')),
        h('ul', null, list.map(function (x) { return h('li', null, line(x.before), line(x.after)); })));
    }

    var passesOpen = false;
    // As passagens anteriores de um ciclo, com todas as datas editáveis
    function passesSection() {
      var passes = inst.passes || [];
      if (!passes.length) return null;
      function date(label, at, dayOnly, k, kind, id, title) {
        return h('span', { class: 'pass-date' }, label ? label + ' ' : '', at ? ui.fmtWhen(at, !!dayOnly) : '—', ' ',
          can() && h('button', { type: 'button', class: 'link small', 'data-pass-date': k + ':' + kind + ':' + (id || ''), onclick: function () {
            editWhen('setPassDate', { pass: k, kind: kind, id: id }, title, at, !!dayOnly);
          } }, t('Editar data')));
      }
      return h('details', { class: 'passes', open: passesOpen, ontoggle: function (e) { passesOpen = e.target.open; } },
        h('summary', { onclick: function () { if (!passesOpen && Object.keys(inst.activities || {}).some(function (id) { return journalOf(id).length; })) ui.journal.consult(); } }, t('Passagens anteriores') + ' (' + passes.length + ')'),
        passes.map(function (p, i) {
          var k = i + 1, rows = [];
          function entries(id, onPaint) {
            return ui.journal.passEntries(Object.assign(journalSource({ id: id, name: nameOf(id) }), { pass: k, open: function () { return passesOpen; }, onPaint: onPaint }));
          }
          Object.keys(p.activities).sort(function (a, b) { var x = p.activities[a], y = p.activities[b]; return (x.started || x.done) < (y.started || y.done) ? -1 : 1; })
            .forEach(function (id) {
              var a = p.activities[id], name = nameOf(id);
              rows.push(h('li', null, h('strong', null, name), a.skipped ? ' (' + t('Saltada') + ')' : a.forced ? ' (' + t('Forçada') + ')' : '', h('div', null,
                date(t('Início'), a.started, a.startedDayOnly, k, 'start', id, t('Data de início de «{name}»', { name: name })),
                a.done && date(t('Fim'), a.done, a.doneDayOnly, k, 'done', id, t('Data de conclusão de «{name}»', { name: name }))), entries(id, function () {})));
            });
          // atividades do ciclo que não chegaram a começar nesta passagem, mas em que se escreveu no diário
          Object.keys(inst.activities || {}).forEach(function (id) {
            if (p.activities[id] || !journalOf(id).length) return;
            var li = h('li', null, h('strong', null, nameOf(id)));
            li.append(entries(id, function (n) { li.hidden = !n; }));
            rows.push(li);
          });
          Object.keys(p.gateways).forEach(function (id) {
            var g = p.gateways[id], name = nameOf(id), f = graph.flows[g.flow];
            rows.push(h('li', null, h('strong', null, '◇ ' + name), f ? ' → ' + (f.name || nameOf(f.target)) : '',
              h('div', null, date('', g.at, g.dayOnly, k, 'gateway', id, t('Data da decisão de «{name}»', { name: name })))));
          });
          Object.keys(p.boundaries).forEach(function (id) {
            var name = nameOf(id);
            rows.push(h('li', null, h('strong', null, '⚡ ' + name),
              h('div', null, date('', p.boundaries[id], (p.boundaryDayOnly || {})[id], k, 'boundary', id, t('Data do evento «{name}»', { name: name })))));
          });
          // a decisão que fechou a passagem: com as outras datas, no fim
          var f = graph.flows[p.flow];
          rows.push(h('li', { class: 'pass-rework' }, h('strong', null, '↺ ' + nameOf(p.gateway)), f ? ' → ' + (f.name || nameOf(f.target)) : '',
            h('div', null, date(t('Retrabalho'), p.at, p.atDayOnly, k, 'rework', '', t('Data do retrabalho'))),
            E.reworkAfterNext(graph, inst, k) && h('div', { class: 'note-line warn' }, t('⚠ Posterior ao que aconteceu na passagem seguinte: reveja esta data.'))));
          return h('div', { class: 'pass' }, h('h4', null, t('{n}.ª passagem', { n: k })), h('ul', null, rows));
        }));
    }

    function paintPanel() {
      var top = panelEl.parentNode.scrollTop;
      tree = calledTree({ d: d, graph: graph }, 1, Object.assign(Object.create(null), { [inst.workflow + '/' + inst.id]: true }));
      var cards = expandedCards();
      var warnings = d.warnings.map(function (w) { return w.message; });
      fill(panelEl,
        h('h2', { class: 'panel-title' }, inst.title || inst.id),
        h('input', { type: 'text', class: 'inst-desc-input', maxlength: 200, disabled: !can(), value: inst.description || '',
          placeholder: t('Descrição (opcional)'), 'aria-label': t('Descrição'),
          onchange: function (e) { act('setDescription', { description: e.target.value }, { quiet: true }); } }),
        caller && h('a', { class: 'btn big-btn called-by', href: ui.router.href('instance', { wf: caller.workflow, inst: caller.instance }) },
          '← ' + (caller.past ? t('Chamada antes por') : t('Chamada por')) + ' ' + caller.title + ' › ' + caller.activity),
        ro && h('div', { class: 'banner warn' }, t('Pasta aberta só para leitura: não é possível alterar a instância.')),
        inst.cancelled && h('div', { class: 'banner error' }, t('Esta instância está cancelada. Reative-a para continuar.')),
        d.status === 'done' && !inst.cancelled && h('div', { class: 'banner ok' }, t('Instância concluída.')),
        d.status === 'stuck' && !inst.cancelled && h('div', { class: 'banner warn' }, t('Instância bloqueada: nenhuma atividade ativa e o fim não foi alcançado. Reabra uma atividade ou decisão.')),
        warnings.length > 0 && h('ul', { class: 'banner warn' }, warnings.map(function (m) { return h('li', null, m); })),
        datesSection(),
        cards,
        activitiesList(),
        disorderSection(),
        passesSection(),
        orphansSection(),
        deliverablesSection(),
        ganttSection(),
        notesSection(),
        logSection());
      panelEl.parentNode.scrollTop = top;
    }

    function repaint() { al = E.alerts(d, ui.today()); paintBar(); paintPanel(); paintDiagram(); }
    eventBus.on('root.set', paintDiagram);
    repaint();
  };
})();
