/*
 * #/w/<id>/edit — editor de workflows: bpmn-js (modeler) à esquerda, painel próprio à direita.
 * O diagrama (.bpmn) é a fonte de verdade das atividades e fluxos; o painel edita o que o BPMN
 * não tem (condição e entregáveis por atividade) e os dados gerais do workflow.
 * Em modo só leitura usa o viewer e o painel fica desativado.
 */
(function () {
  var h = WF.util.h, fill = WF.util.fill, ui = WF.ui, model = WF.model, t = WF.i18n.t;

  // Nomes mostrados (traduzidos no momento da chamada, com chave literal por caso)
  function typeLabel(code) {
    switch (code) {
      case 'bpmn:Task': return t('Tarefa');
      case 'bpmn:UserTask': return t('Tarefa de utilizador');
      case 'bpmn:ManualTask': return t('Tarefa manual');
      case 'bpmn:ServiceTask': return t('Tarefa de serviço');
      case 'bpmn:SendTask': return t('Tarefa de envio');
      case 'bpmn:ReceiveTask': return t('Tarefa de receção');
      case 'bpmn:ScriptTask': return t('Tarefa de script');
      case 'bpmn:BusinessRuleTask': return t('Tarefa de regra de negócio');
      case 'bpmn:SubProcess': return t('Sub-processo');
      case 'bpmn:Transaction': return t('Transação');
      case 'bpmn:AdHocSubProcess': return t('Sub-processo ad hoc');
      case 'bpmn:CallActivity': return t('Atividade de chamada');
      case 'bpmn:StartEvent': return t('Evento de início');
      case 'bpmn:EndEvent': return t('Evento de fim');
      case 'bpmn:IntermediateCatchEvent': return t('Evento intermédio');
      case 'bpmn:IntermediateThrowEvent': return t('Evento intermédio');
      case 'bpmn:BoundaryEvent': return t('Evento de fronteira');
      case 'bpmn:ExclusiveGateway': return t('Gateway exclusivo');
      case 'bpmn:ParallelGateway': return t('Gateway paralelo');
      case 'bpmn:InclusiveGateway': return t('Gateway inclusivo');
      case 'bpmn:EventBasedGateway': return t('Gateway baseado em eventos');
      case 'bpmn:SequenceFlow': return t('Fluxo');
      case 'bpmn:DataObjectReference': return t('Data Object');
      case 'bpmn:DataStoreReference': return t('Data Store');
      case 'bpmn:DataInputAssociation': return t('Associação de dados');
      case 'bpmn:Participant': return t('Pool');
      case 'bpmn:Lane': return t('Lane');
      case 'bpmn:TextAnnotation': return t('Anotação');
      case 'bpmn:Group': return t('Grupo');
      default: return String(code).replace(/^bpmn:/, '');
    }
  }
  function inputTypeName(code) {
    switch (code) {
      case 'text': return t('Texto');
      case 'date': return t('Data');
      case 'today': return t('Data (hoje)');
      case 'money': return t('Dinheiro');
      case 'number': return t('Número inteiro');
      case 'real': return t('Número real');
      case 'list': return t('Lista (uma opção)');
      case 'checklist': return t('Checklist (várias opções)');
      case 'bool': return t('Label (com caixa de validação)');
      default: return code;
    }
  }
  var INPUT_TYPE_CODES = ['text', 'date', 'today', 'money', 'number', 'real', 'list', 'checklist', 'bool'];

  var UNIT_CODES = ['days', 'weeks', 'months'];
  function unitName(code) {
    switch (code) {
      case 'days': return t('dias');
      case 'weeks': return t('semanas');
      case 'months': return t('meses');
      default: return code;
    }
  }
  function unitSelect(value, disabled, onchange) {
    return h('select', { class: 'unit', disabled: disabled, onchange: function (e) { onchange(e.target.value); } },
      UNIT_CODES.map(function (u) { return h('option', { value: u, selected: u === value }, unitName(u)); }));
  }
  // Campo numérico: campo vazio ou inválido não altera o valor guardado; ao sair do campo repõe-se o último válido
  function intInput(value, disabled, oninput) {
    var inp = h('input', { type: 'number', min: 0, step: 1, class: 'amount', value: value, disabled: disabled,
      oninput: function (e) { var n = parseInt(e.target.value, 10); if (isFinite(n) && n >= 0) oninput(n); },
      onchange: function (e) { if (!(isFinite(parseInt(e.target.value, 10)) && parseInt(e.target.value, 10) >= 0)) e.target.value = value; } });
    return inp;
  }
  function isTimerEvent(bo) {
    return bo.$instanceOf('bpmn:BoundaryEvent') && (bo.eventDefinitions || []).some(function (d) { return d.$instanceOf('bpmn:TimerEventDefinition'); });
  }
  // Duração ISO do diagrama (<timeDuration>P5D</timeDuration>), como texto, ou ''
  function diagramDuration(bo) {
    var def = (bo.eventDefinitions || []).filter(function (d) { return d.$instanceOf('bpmn:TimerEventDefinition'); })[0];
    return (def && def.timeDuration && def.timeDuration.body || '').trim();
  }

  function isActivity(bo) { return bo && bo.$instanceOf && bo.$instanceOf('bpmn:Activity'); }

  // Sub-processo cujo interior pode ser seguido nas instâncias — mesma regra que o bpmnGraph.scope
  function canFollow(bo) {
    return (bo.$type === 'bpmn:SubProcess' || bo.$type === 'bpmn:Transaction') && !bo.triggeredByEvent &&
      (bo.flowElements || []).some(function (e) { return e.$instanceOf('bpmn:FlowNode'); });
  }

  // Data Objects/Stores ligados como entrada (dataInputAssociation) — igual ao bpmn-graph
  function dataInputsOf(bo) {
    var out = [], seen = {};
    (bo.dataInputAssociations || []).forEach(function (a) {
      (a.sourceRef || []).forEach(function (s) {
        if (s && s.$instanceOf && (s.$instanceOf('bpmn:DataObjectReference') || s.$instanceOf('bpmn:DataStoreReference')) && !seen[s.id]) {
          seen[s.id] = true;
          out.push({ id: s.id, name: s.name || '' });
        }
      });
    });
    return out;
  }

  function download(name, text, type) {
    var url = URL.createObjectURL(new Blob([text], { type: type }));
    var a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  // Ícones: a linha é o eixo de alinhamento, os retângulos os elementos
  function arrangeIcon(body) {
    return '<svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">' + body + '</svg>';
  }
  function bar(x, y, w, h_) { return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h_ + '" rx="1"/>'; }
  var ALIGN = [
    ['left', function () { return t('Alinhar à esquerda'); }, bar(2, 2, 1.5, 16) + bar(5, 4, 12, 5) + bar(5, 11, 8, 5)],
    ['center', function () { return t('Alinhar ao centro (vertical)'); }, bar(9.25, 2, 1.5, 16) + bar(4, 4, 12, 5) + bar(6, 11, 8, 5)],
    ['right', function () { return t('Alinhar à direita'); }, bar(16.5, 2, 1.5, 16) + bar(3, 4, 12, 5) + bar(7, 11, 8, 5)],
    ['top', function () { return t('Alinhar pelo topo'); }, bar(2, 2, 16, 1.5) + bar(4, 5, 5, 12) + bar(11, 5, 5, 8)],
    ['middle', function () { return t('Alinhar ao meio (horizontal)'); }, bar(2, 9.25, 16, 1.5) + bar(4, 4, 5, 12) + bar(11, 6, 5, 8)],
    ['bottom', function () { return t('Alinhar pela base'); }, bar(2, 16.5, 16, 1.5) + bar(4, 3, 5, 12) + bar(11, 7, 5, 8)]
  ];
  var DISTRIBUTE_ICON = bar(2, 2, 1.5, 16) + bar(16.5, 2, 1.5, 16) + bar(7.5, 5, 5, 10);

  // Barra sobre o diagrama: alinhar (2 ou mais elementos) e distribuir na horizontal (3 ou mais)
  function arrangeBar(modeler) {
    var selection = modeler.get('selection'), buttons = [];
    function selected() { return selection.get().filter(function (e) { return !e.waypoints && e.type !== 'label'; }); }
    function button(act, label, icon, min, run) {
      var b = h('button', { type: 'button', class: 'arrange-btn', 'data-act': act, title: label, 'aria-label': label, disabled: true, innerHTML: arrangeIcon(icon),
        onclick: function () { run(selected()); } });
      buttons.push({ el: b, min: min });
      return b;
    }
    var box = h('div', { class: 'arrange-bar' },
      ALIGN.map(function (a) { return button('align-' + a[0], a[1](), a[2], 2, function (els) { modeler.get('alignElements').trigger(els, a[0]); }); }),
      h('span', { class: 'arrange-sep' }),
      button('distribute-horizontal', t('Distribuir na horizontal (3 ou mais elementos)'), DISTRIBUTE_ICON, 3,
        function (els) { modeler.get('distributeElements').trigger(els, 'horizontal'); }));
    modeler.get('eventBus').on('selection.changed', function () {
      var n = selected().length;
      buttons.forEach(function (b) { b.el.disabled = n < b.min; });
    });
    return box;
  }

  ui.designer = async function (el, ctx, params) {
    var repo = ctx.repo, ro = ctx.readOnly;
    var loaded = await repo.loadWorkflow(params.wf);
    var knownPaths = [], workflows = [];   // workflows: as linhas de listWorkflows, para as atividades de chamada
    try {
      var seenP = {};
      workflows = await repo.listWorkflows();
      workflows.forEach(function (r) { var p = r.wf && r.wf.path; if (p) for (var i = 1; i <= p.length; i++) seenP[p.slice(0, i).join(' / ')] = 1; });
      knownPaths = Object.keys(seenP).sort();
    } catch (e) { /* sugestões são opcionais */ }
    var wf = JSON.parse(JSON.stringify(loaded.wf));
    var id = wf.id;

    /* ---------- estrutura da página ---------- */
    var fitBtn = h('button', { class: 'fit-btn', title: t('Ajustar o diagrama à janela'), innerHTML: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10h14M6.5 6.5L3 10l3.5 3.5M13.5 6.5L17 10l-3.5 3.5"/></svg>', onclick: function () { ui.fitWidth(canvas); } });
    var origBtn = h('button', { class: 'fit-btn fit-btn-1', title: t('Tamanho original (100%)'), onclick: function () { ui.fitOriginal(canvas); } }, '1:1');
    var canvasEl = h('div', { class: 'designer-canvas' }, fitBtn, origBtn, ui.zoomButtons(function () { return canvas; }));
    var panelEl = h('div', { class: 'designer-panel-body' });
    var warnEl = h('div', { class: 'designer-warnings' });
    var saveBtn = h('button', { class: 'primary', disabled: true, onclick: function () { save(); } }, t('Gravar'));
    var stateEl = h('span', { class: 'muted' });
    var importInput = h('input', { type: 'file', accept: '.bpmn,.xml,application/xml,text/xml', hidden: true, onchange: onImport });

    var panelAside = h('aside', { class: 'designer-panel' + (ro ? ' readonly' : '') }, panelEl, warnEl);
    var canvas;

    // Esconder o painel dá toda a largura ao diagrama; a escolha fica guardada neste browser
    var PANEL_KEY = 'wabs.panelHidden', panelHidden = false;
    try { panelHidden = localStorage.getItem(PANEL_KEY) === '1'; } catch (e) { /* sem armazenamento */ }
    var panelBtn = h('button', { type: 'button', 'data-act': 'toggle-panel', onclick: function () {
      panelHidden = !panelHidden;
      try { localStorage.setItem(PANEL_KEY, panelHidden ? '1' : '0'); } catch (e) { /* ignora */ }
      applyPanel();
      if (canvas) canvas.resized();
    } });
    function applyPanel() {
      mainEl.classList.toggle('panel-hidden', panelHidden);
      panelBtn.textContent = panelHidden ? t('Mostrar painel') : t('Esconder painel');
      panelBtn.setAttribute('aria-expanded', String(!panelHidden));
    }
    var mainEl = h('div', { class: 'designer-main' }, canvasEl,
      ui.splitter(panelAside, function () { if (canvas) canvas.resized(); }), panelAside);
    applyPanel();

    fill(el, h('div', { class: 'designer' },
      h('div', { class: 'designer-bar' },
        h('p', { class: 'crumbs' }, h('a', { href: '#/' }, t('Workflows')), ' › ',
          h('a', { href: ui.router.href('workflow', { wf: id }) }, wf.name || id), ' › ', ro ? t('Diagrama') : t('Desenhar')),
        h('span', { class: 'spacer' }),
        stateEl,
        !ro && h('label', { class: 'btn file', title: t('Substituir o diagrama por um ficheiro .bpmn') }, t('Importar .bpmn…'), importInput),
        h('button', { onclick: exportBpmn }, t('Descarregar .bpmn')),
        !ro && saveBtn,
        panelBtn),
      loaded.missingDiagram && h('div', { class: 'banner warn' }, t('O ficheiro .bpmn não existia; foi criado um diagrama mínimo. Grave para o criar.')),
      mainEl));

    /* ---------- bpmn-js ---------- */
    var Ctor = ro ? window.BpmnViewer : window.BpmnModeler;
    var modeler = new Ctor({ container: canvasEl });
    WF.ctx.modeler = modeler; // depuração e testes
    var importResult = await modeler.importXML(loaded.xml);
    canvas = modeler.get('canvas'); var registry = modeler.get('elementRegistry'), eventBus = modeler.get('eventBus');
    var modeling = ro ? null : modeler.get('modeling');
    var selection = ro ? null : modeler.get('selection');
    if (!ro) canvasEl.append(arrangeBar(modeler));

    var saved = { wf: loaded.wf, graph: loaded.graph };  // última versão gravada, para o resumo de impacto
    var current = null;     // id do elemento mostrado no painel (null = workflow)
    var doSignature = '';   // para saber se os Data Objects ligados mudaram
    var validateTimer = null;

    function setDirty(d) {
      ctx.dirty = !!d;
      saveBtn.disabled = !d;
      stateEl.textContent = d ? t('Alterações por gravar') : '';
    }
    if (loaded.missingDiagram && !ro) setDirty(true);

    ctx.afterMount = function () {
      ui.fitOriginal(canvas);
    };
    function onKey(e) {
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        if (!ro && ctx.dirty) save();
      }
    }
    document.addEventListener('keydown', onKey, true);
    ctx.cleanup = function () {
      document.removeEventListener('keydown', onKey, true);
      clearTimeout(validateTimer);
      modeler.destroy();
      if (WF.ctx.modeler === modeler) WF.ctx.modeler = null;
    };

    /* ---------- painel ---------- */

    function cfgOf(aid) { return wf.activities[aid]; }
    function ensureCfg(aid) {
      return wf.activities[aid] || (wf.activities[aid] = { name: '', inputs: [] });
    }
    function changed() { if (!ro) setDirty(true); scheduleValidate(); }

    function followed(bo) { var c = cfgOf(bo.id); return !!(c && c.follow) && canFollow(bo); }
    // O sub-processo mais exterior, não seguido, que contém o elemento; null se o elemento conta nas instâncias
    function hiddenBy(bo) {
      var out = null;
      for (var p = bo.$parent; p && p.$instanceOf('bpmn:SubProcess'); p = p.$parent) if (!followed(p)) out = p;
      return out;
    }
    // Mostra no diagrama um elemento que pode estar noutro plano (interior de um sub-processo)
    function reveal(target) {
      var root = canvas.findRoot(target);
      if (root && root !== canvas.getRootElement()) canvas.setRootElement(root);
      if (selection) selection.select(target); else show(target.id);
      canvas.scrollToElement(target);
    }

    function field(label, input, hint) {
      return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input, hint && h('small', { class: 'muted' }, hint));
    }

    function renderWorkflowPanel() {
      fill(panelEl,
        h('h2', null, t('Workflow')),
        field(t('Nome'), h('input', { type: 'text', value: wf.name, disabled: ro, oninput: function (e) { wf.name = e.target.value; changed(); } })),
        field(t('Descrição'), h('input', { type: 'text', value: wf.description, disabled: ro, oninput: function (e) { wf.description = e.target.value; changed(); } })),
        field(t('Pasta'), h('input', { type: 'text', value: (wf.path || []).join(' / '), disabled: ro, placeholder: t('ex.: Vendas / Clientes'), list: 'wf-paths', oninput: function (e) { var p = WF.util.parseFolder(e.target.value); if (p.length) wf.path = p; else delete wf.path; changed(); } }),
          t('Organiza a lista de workflows; use «/» para subpastas.')),
        h('datalist', { id: 'wf-paths' }, knownPaths.map(function (p) { return h('option', { value: p }); })),
        field(t('Notas'), h('textarea', { rows: 6, value: wf.notes, disabled: ro, oninput: function (e) { wf.notes = e.target.value; changed(); } })),
        h('p', { class: 'muted small' }, t('Selecione uma atividade no diagrama para definir a condição e os entregáveis (documentos).')),
        h('p', { class: 'muted small' }, t('Identificador:') + ' ', h('code', null, id)));
    }

    function nameField(element) {
      var bo = element.businessObject;
      var input = h('input', { type: 'text', value: bo.name || '', disabled: ro, 'data-role': 'name',
        onchange: function (e) { modeling.updateProperties(element, { name: e.target.value }); } });
      return field(t('Nome'), input);
    }

    function renderElementPanel(element) {
      var bo = element.businessObject;
      var parts = [
        h('div', { class: 'panel-head' },
          h('h2', null, typeLabel(bo.$type)),
          h('button', { class: 'link', title: t('Mostrar os dados do workflow'), onclick: function () { if (selection) selection.select(null); else show(null); } }, t('Workflow ›'))),
        h('p', { class: 'muted small' }, h('code', null, bo.id))
      ];
      if ('name' in bo || bo.$descriptor.properties.some(function (p) { return p.name === 'name'; })) parts.push(nameField(element));

      var hidden = (isActivity(bo) || isTimerEvent(bo)) && hiddenBy(bo);
      if (hidden) {
        var name = { name: hidden.name || hidden.id };
        parts.push(
          h('p', { class: 'small warn' }, canFollow(hidden)
            ? t('Este elemento está dentro do sub-processo «{name}», que não é seguido. Ligue a opção no sub-processo para o configurar.', name)
            : t('Este elemento está dentro do sub-processo «{name}», cujo interior não é seguido nas instâncias.', name)),
          h('button', { 'data-act': 'go-subprocess', onclick: function () { reveal(registry.get(hidden.id)); } }, t('Ir para o sub-processo')));
      } else if (isActivity(bo)) {
        parts.push(h('div', { 'data-role': 'activity' }));
      } else if (bo.$instanceOf('bpmn:DataObjectReference') || bo.$instanceOf('bpmn:DataStoreReference')) {
        var users = registry.filter(function (e) { return e.parent && e.type !== 'label' && isActivity(e.businessObject) && dataInputsOf(e.businessObject).some(function (d) { return d.id === bo.id; }); });
        parts.push(h('p', { class: 'small' }, t('Este documento entra automaticamente na lista de entregáveis das atividades a que está ligado (seta do Data Object para a atividade).')),
          users.length ? h('p', { class: 'small' }, t('Ligado a: {list}', { list: users.map(function (u) { return u.businessObject.name || u.id; }).join(', ') }))
                       : h('p', { class: 'small warn' }, t('Ainda não está ligado a nenhuma atividade.')));
      } else if (isTimerEvent(bo)) {
        parts.push(h('div', { 'data-role': 'timer' }));
      } else if (bo.$instanceOf('bpmn:ExclusiveGateway')) {
        parts.push(h('p', { class: 'small' }, t('Nas instâncias, a decisão é tomada escolhendo um dos fluxos de saída; dê um nome a cada fluxo (ex.: «Sim», «Não»).')));
      } else if (bo.$instanceOf('bpmn:ParallelGateway')) {
        parts.push(h('p', { class: 'small' }, t('Bifurca em ramos paralelos ou espera que todos os ramos de entrada cheguem.')));
      }
      fill(panelEl, parts);
      if (hidden) return;
      if (isActivity(bo)) renderActivityConfig(element);
      else if (isTimerEvent(bo)) renderTimerConfig(element);
    }

    // Vencimento de um evento de fronteira com timer: após o início da atividade, ou fração do prazo dela
    function renderTimerConfig(element) {
      var box = panelEl.querySelector('[data-role=timer]');
      if (!box) return;
      var bo = element.businessObject, tid = element.id, fromDiagram = diagramDuration(bo);
      var cur = (wf.timers || {})[tid];
      var mode = !cur ? 'none' : cur.fraction ? 'fraction' : 'after';
      function set(v) { wf.timers = wf.timers || {}; if (v) wf.timers[tid] = v; else delete wf.timers[tid]; changed(); }
      var body = [];
      if (mode === 'after') body.push(h('div', { class: 'deadline-row' }, intInput(cur.amount, ro, function (n) { cur.amount = n; set(cur); }),
        unitSelect(cur.unit, ro, function (u) { cur.unit = u; set(cur); }), h('span', { class: 'small muted' }, t('após o início da atividade'))));
      if (mode === 'fraction') {
        var fr = cur.fraction.split('/');
        // Só se guarda uma fração válida (1 ≤ n ≤ d); enquanto for inválida, mantém-se a última válida e avisa-se
        var err = h('small', { class: 'calc-err' });
        var upd = function () {
          var n = parseInt(num.value, 10), d = parseInt(den.value, 10);
          if (n > 0 && d > 0 && n <= d) { err.textContent = ''; set({ fraction: n + '/' + d }); }
          else err.textContent = t('Fração inválida: use n/d com 1 ≤ n ≤ d; mantém-se o último valor válido.');
        };
        var num = h('input', { type: 'number', min: 1, step: 1, class: 'amount', value: fr[0], disabled: ro, oninput: upd });
        var den = h('input', { type: 'number', min: 1, step: 1, class: 'amount', value: fr[1], disabled: ro, oninput: upd });
        body.push(h('div', { class: 'deadline-row' }, num, ' / ', den, h('span', { class: 'small muted' }, t('do prazo da atividade'))), err);
      }
      fill(box,
        h('h3', null, t('Vencimento')),
        field(t('Quando vence'), h('select', { disabled: ro, 'data-role': 'timer-mode',
          onchange: function (e) {
            var m = e.target.value;
            set(m === 'after' ? { amount: 5, unit: 'days' } : m === 'fraction' ? { fraction: '1/3' } : null);
            renderTimerConfig(element);
          } },
          h('option', { value: 'none', selected: mode === 'none' }, fromDiagram ? (/^P\d+[DWM]$/.test(fromDiagram) ? t('Valor do diagrama ({value})', { value: fromDiagram }) : t('Valor do diagrama não suportado ({value})', { value: fromDiagram })) : t('Sem vencimento')),
          h('option', { value: 'after', selected: mode === 'after' }, t('Após o início da atividade')),
          h('option', { value: 'fraction', selected: mode === 'fraction' }, t('Fração do prazo da atividade')))),
        body,
        h('p', { class: 'muted small' }, t('Depois de vencido, o evento fica em destaque na instância (a atividade passa a amarela, ou a vermelha se o evento a interrompe); o disparo continua a ser manual.')));
    }

    function renderActivityConfig(element) {
      var box = panelEl.querySelector('[data-role=activity]');
      if (!box) return;
      var aid = element.id, bo = element.businessObject;
      var dataInputs = dataInputsOf(bo);
      doSignature = JSON.stringify(dataInputs);
      var cfg = cfgOf(aid);
      var inputs = model.effectiveInputs(cfg, dataInputs);

      // Antes de editar a lista: fixá-la na configuração (inclui os Data Objects ligados)
      function materialize() {
        var c = ensureCfg(aid);
        c.inputs = model.storedInputs(c, dataInputsOf(bo));
        return c;
      }
      function rerender() { renderActivityConfig(element); }

      // Variável (nome para usar em fórmulas) e fórmula opcional do entregável
      function calcFields(inp, idx) {
        var err = h('span', { class: 'calc-err small' });
        function check(v) {
          err.textContent = '';
          if (!v) return;
          try { WF.formula.parse(v); } catch (e) { err.textContent = e.message; }
        }
        function setKey(k, v) {
          var c = materialize(); v = v.trim(); if (k === 'variable') v = v.replace(/^\$/, '');
          if (v) c.inputs[idx][k] = v; else delete c.inputs[idx][k];
          changed();
        }
        var nameErr = h('span', { class: 'calc-err small' });
        check(inp.formula);
        return h('div', { class: 'calc-opts small' },
          h('label', { title: t('Nome para usar em fórmulas, ex.: prazo-propostas') }, t('Variável') + ' ',
            h('input', { type: 'text', class: 'varname', placeholder: t('variável…'), value: inp.variable || '', disabled: ro,
              oninput: function (e) {
                var v = e.target.value.trim().replace(/^\$/, '');
                nameErr.textContent = v && !WF.formula.validName(v) ? t('Nome inválido: use letras, números, _ e hífens entre letras.') : '';
                setKey('variable', e.target.value);
              } }), nameErr),
          h('label', { class: 'formula-row', title: t('Calcula o valor a partir de outras variáveis. Para subtrair, use espaços: $a - $b') }, t('Fórmula') + ' ',
            h('input', { type: 'text', class: 'formula', placeholder: t('fórmula…'), value: inp.formula || '', disabled: ro,
              oninput: function (e) { check(e.target.value.trim()); setKey('formula', e.target.value); } }), err));
      }

      function limitInput(inp, idx, k, label) {
        return h('label', { class: 'small' }, label + ' ', h('input', { type: 'number', step: 'any', class: 'limit', value: inp[k] == null ? '' : inp[k], disabled: ro,
          oninput: function (e) {
            var c = materialize(), n = e.target.value === '' ? NaN : Number(e.target.value);
            if (isFinite(n)) c.inputs[idx][k] = n; else delete c.inputs[idx][k];
            changed();
          } }));
      }

      // Prazo da atividade: N dias/semanas/meses após a conclusão (prevista ou real) de outra atividade
      function deadlineBox() {
        var d = cfgOf(aid) && cfgOf(aid).deadline;
        if (!d) return [h('p', { class: 'muted small' }, t('Sem prazo.')),
          !ro && h('button', { 'data-act': 'add-deadline', onclick: function () {
            ensureCfg(aid).deadline = { amount: 5, unit: 'days', after: '', basis: 'planned', warn: 0, warnUnit: 'days' }; changed(); rerender();
          } }, t('+ Definir prazo'))];
        // (sem `parent` é a raiz do plano interior de um sub-processo, com o mesmo businessObject)
        var refs = registry.filter(function (e) { return e.parent && e.type !== 'label' && isActivity(e.businessObject) && e.id !== aid && !hiddenBy(e.businessObject); })
          .map(function (e) { return { id: e.id, name: e.businessObject.name || e.id }; });
        if (d.after && d.after.charAt(0) !== '$' && !refs.some(function (r) { return r.id === d.after; })) refs.push({ id: d.after, name: t('(inexistente) {id}', { id: d.after }) });
        // datas com variável, de qualquer atividade: o prazo pode contar a partir do valor delas
        var dates = [], seen = {};
        registry.filter(function (e) { return e.parent && e.type !== 'label' && isActivity(e.businessObject); }).forEach(function (e) {
          model.effectiveInputs(cfgOf(e.id), dataInputsOf(e.businessObject)).forEach(function (i) {
            if (!i.variable || seen[i.variable]) return;
            seen[i.variable] = true;
            if (i.type === 'date' || i.type === 'today') dates.push({ id: '$' + i.variable, name: '$' + i.variable + ' — ' + (i.label || i.id) + ' (' + (e.businessObject.name || e.id) + ')' });
          });
        });
        var byDate = String(d.after || '').charAt(0) === '$';
        if (byDate && !dates.some(function (r) { return r.id === d.after; })) dates.push({ id: d.after, name: t('(inexistente) {id}', { id: d.after }) });
        function option(r) { return h('option', { value: r.id, selected: r.id === d.after }, r.name); }
        return [
          h('div', { class: 'deadline-row' }, intInput(d.amount, ro, function (n) { d.amount = n; changed(); }), unitSelect(d.unit, ro, function (u) { d.unit = u; changed(); }),
            h('select', { class: 'unit', disabled: ro, 'data-role': 'deadline-direction', onchange: function (e) {
                if (e.target.value === 'before') d.before = true; else delete d.before; changed();
              } },
              h('option', { value: 'after', selected: !d.before }, t('após')),
              h('option', { value: 'before', selected: !!d.before }, t('antes de')))),
          field(t('Contar a partir de'), h('select', { disabled: ro, 'data-role': 'deadline-after', onchange: function (e) {
              d.after = e.target.value; if (!d.after || d.after.charAt(0) === '$') d.basis = 'planned'; changed(); rerender();
            } },
            h('option', { value: '', selected: !d.after }, t('Início da instância')),
            dates.length
              ? [h('optgroup', { label: t('Conclusão de uma atividade') }, refs.map(option)), h('optgroup', { label: t('Data de um entregável') }, dates.map(option))]
              : refs.map(option))),
          d.after && !byDate && field(t('Data de referência'), h('select', { disabled: ro, 'data-role': 'deadline-basis', onchange: function (e) { d.basis = e.target.value; changed(); } },
            h('option', { value: 'planned', selected: d.basis !== 'actual' }, t('Conclusão prevista (o prazo dessa atividade)')),
            h('option', { value: 'actual', selected: d.basis === 'actual' }, t('Conclusão real (estimada até ser concluída)')))),
          field(t('Aviso de risco'), h('div', { class: 'deadline-row' }, intInput(d.warn || 0, ro, function (n) { d.warn = n; changed(); }),
            unitSelect(d.warnUnit || 'days', ro, function (u) { d.warnUnit = u; changed(); }), h('span', { class: 'small muted' }, t('antes do prazo (0 = sem aviso)')))),
          !ro && h('button', { class: 'link', 'data-act': 'remove-deadline', onclick: function () { delete cfgOf(aid).deadline; changed(); rerender(); } }, t('Remover prazo'))];
      }

      var list = h('ol', { class: 'inputs' }, inputs.map(function (inp, idx) {
        var move = function (delta) {
          var c = materialize(), j = idx + delta;
          if (j < 0 || j >= c.inputs.length) return;
          var tmp = c.inputs[idx]; c.inputs[idx] = c.inputs[j]; c.inputs[j] = tmp;
          changed(); rerender();
        };
        return h('li', { class: 'input-row' + (inp.dataObject ? ' dataobject' : ''), 'data-id': inp.id },
          h('div', { class: 'input-main' },
            inp.dataObject
              ? h('span', { class: 'do-label', title: t('Data Object do diagrama — o nome edita-se no diagrama') }, h('span', { class: 'bpmn-icon-data-object' }), inp.label || t('(Data Object sem nome)'))
              : h('input', { type: 'text', class: 'label', placeholder: t('Nome do entregável (ex.: Cartão de cidadão)'), value: inp.label, disabled: ro,
                  oninput: function (e) { var c = materialize(); c.inputs[idx].label = e.target.value; changed(); } }),
            h('select', { class: 'itype', title: t('Tipo do entregável'), disabled: ro,
              onchange: function (e) { var c = materialize(); c.inputs[idx].type = e.target.value; if (e.target.value === 'list' || e.target.value === 'checklist') c.inputs[idx].options = c.inputs[idx].options || []; changed(); rerender(); } },
              INPUT_TYPE_CODES.map(function (code) { return h('option', { value: code, selected: code === inp.type }, inputTypeName(code)); })),
            h('label', { class: 'small linkopt', title: t('Tem de estar marcado para concluir a atividade') }, h('input', { type: 'checkbox', class: 'req', checked: !!inp.required, disabled: ro,
              onchange: function (e) { var c = materialize(); c.inputs[idx].required = e.target.checked; changed(); } }), ' ' + t('Obrigatório')),
            h('label', { class: 'small linkopt' }, h('input', { type: 'checkbox', checked: !!inp.link, disabled: ro,
              onchange: function (e) { var c = materialize(); c.inputs[idx].link = e.target.checked; changed(); rerender(); } }), ' ' + t('Link')),
            (inp.type === 'number' || inp.type === 'real' || inp.type === 'money') && h('div', { class: 'limits small' },
              limitInput(inp, idx, 'min', t('Mínimo')), limitInput(inp, idx, 'max', t('Máximo')),
              inp.type === 'money' && h('label', { class: 'small', title: t('Um valor fora dos limites é recusado, ou aceite com um aviso') }, t('Limites') + ' ',
                h('select', { class: 'limitmode', disabled: ro,
                  onchange: function (e) { var c = materialize(); if (e.target.value) c.inputs[idx].limits = e.target.value; else delete c.inputs[idx].limits; changed(); } },
                  h('option', { value: '', selected: inp.limits !== 'warn' }, t('Obrigatórios')),
                  h('option', { value: 'warn', selected: inp.limits === 'warn' }, t('Só aviso'))))),
            (inp.type === 'number' || inp.type === 'real' || inp.type === 'money' || inp.type === 'date' || inp.type === 'today') && calcFields(inp, idx),
            (inp.type === 'list' || inp.type === 'checklist') && h('textarea', { class: 'options', rows: 3, disabled: ro,
              placeholder: t('Uma opção por linha'), value: (inp.options || []).join('\n'),
              oninput: function (e) { var c = materialize(); c.inputs[idx].options = model.cleanOptions(e.target.value.split('\n')); changed(); } }),
            inp.link && h('input', { type: 'url', class: 'uri', placeholder: t('Link de referência (opcional)'), value: inp.uri, disabled: ro,
              oninput: function (e) { var c = materialize(); c.inputs[idx].uri = e.target.value.trim(); changed(); } })),
          !ro && h('div', { class: 'input-tools' },
            h('button', { class: 'icon', title: t('Subir'), disabled: idx === 0, onclick: function () { move(-1); } }, '↑'),
            h('button', { class: 'icon', title: t('Descer'), disabled: idx === inputs.length - 1, onclick: function () { move(1); } }, '↓'),
            inp.dataObject
              ? h('button', { class: 'icon', disabled: true, title: t('Para remover, apague a ligação no diagrama') }, '×')
              : h('button', { class: 'icon danger', title: t('Remover'), onclick: function () {
                  var c = materialize(); c.inputs.splice(idx, 1); changed(); rerender();
                } }, '×')));
      }));

      var follow = followed(bo);
      var followBox = canFollow(bo) && [
        h('label', { class: 'small' }, h('input', { type: 'checkbox', checked: follow, disabled: ro, 'data-role': 'follow',
          onchange: function (e) {
            if (e.target.checked) ensureCfg(aid).follow = true; else delete ensureCfg(aid).follow;
            changed(); rerender();
          } }), ' ' + t('Seguir o interior nas instâncias')),
        h('p', { class: 'muted small' }, t('As atividades interiores passam a ter estado, entregáveis, prazos e responsáveis próprios; o sub-processo conclui-se quando o interior termina.'))];

      // Atividade de chamada: o workflow chamado. Cada chamada é uma instância desse workflow
      var isCall = bo.$instanceOf('bpmn:CallActivity'), calls = (isCall && cfg && cfg.calls) || '';
      var callBox = isCall && (function () {
        var options = workflows.filter(function (r) { return r.id !== id; }).map(function (r) { return { id: r.id, name: (r.wf && r.wf.name) || r.id }; });
        if (calls && !options.some(function (o) { return o.id === calls; })) options.push({ id: calls, name: t('(inexistente) {id}', { id: calls }) });
        return [field(t('Workflow chamado'), h('select', { disabled: ro, 'data-role': 'calls', onchange: function (e) {
            if (e.target.value) ensureCfg(aid).calls = e.target.value; else delete ensureCfg(aid).calls;
            changed(); rerender();
          } },
          h('option', { value: '', selected: !calls }, t('Nenhum (tarefa comum)')),
          options.map(function (o) { return h('option', { value: o.id, selected: o.id === calls }, o.name); }))),
          calls && h('p', { class: 'muted small' }, t('Em cada instância, esta atividade cria ou liga uma instância do workflow chamado e conclui-se quando essa instância terminar. Os entregáveis guardados nela não são usados.'))];
      })();

      // Um sub-processo seguido não é uma tarefa: só tem prazo
      if (follow) {
        fill(box, followBox,
          h('h3', null, t('Prazo')),
          deadlineBox(),
          h('p', { class: 'muted small' }, t('Os entregáveis, departamentos e responsáveis deste sub-processo não são usados enquanto for seguido; ficam guardados.')));
        return;
      }

      fill(box,
        followBox,
        callBox,
        h('h3', null, t('Prazo')),
        deadlineBox(),
        h('h3', null, t('Departamentos')),
        ui.people.departmentChecks(cfg && cfg.departments, ro, function (ids) {
          if (ids.length) ensureCfg(aid).departments = ids; else delete ensureCfg(aid).departments;
          changed(); rerender();
        }),
        h('h3', null, t('Responsáveis')),
        ui.people.checks(cfg && cfg.assignees, ro, function (ids) {
          if (ids.length) ensureCfg(aid).assignees = ids; else delete ensureCfg(aid).assignees;
          changed();
        }, cfg && cfg.departments),
        h('p', { class: 'muted small' }, t('Responsáveis habituais; podem ser trocados em cada instância.')),
        !calls && [h('h3', null, t('Entregáveis') + ' ', h('span', { class: 'muted' }, '(' + inputs.length + ')')),
        inputs.length ? list : h('p', { class: 'muted small' }, t('Sem entregáveis.')),
        !ro && h('button', { onclick: function () {
          var c = materialize();
          c.inputs.push({ id: WF.util.randomId('in_'), label: '', uri: '', link: false, type: 'bool', required: true, dataObject: false });
          changed(); rerender();
          var last = box.querySelectorAll('input.label'); if (last.length) last[last.length - 1].focus();
        } }, t('+ Adicionar entregável')),
        h('p', { class: 'muted small' }, t('Também pode ligar um Data Object do diagrama a esta atividade; entra automaticamente na lista.'))]);
    }

    function show(elementId) {
      var element = elementId && registry.get(elementId);
      if (element && element.type === 'label') element = element.labelTarget;
      var root = canvas.getRootElement();
      if (!element || element === root) { current = null; renderWorkflowPanel(); return; }
      current = element.id;
      renderElementPanel(element);
    }

    /* ---------- validação ---------- */

    function scheduleValidate() {
      clearTimeout(validateTimer);
      validateTimer = setTimeout(validate, 250);
    }

    async function validate() {
      var xml;
      try { xml = (await modeler.saveXML()).xml; } catch (e) { return; }
      var graph = WF.bpmnGraph.scope(WF.bpmnGraph.fromXml(xml), wf.activities);
      var warnings = graph.warnings.slice();
      var byAct = {}, acts = {};
      Object.keys(graph.nodes).forEach(function (nid) {
        var n = graph.nodes[nid];
        if (n.kind === 'activity') {
          var cfg = wf.activities[nid];
          var calls = n.type === 'callActivity' && cfg && cfg.calls;
          byAct[nid] = n.follow || calls ? [] : n.dataInputs;
          if (cfg) acts[nid] = Object.assign({}, cfg, { name: n.name }, (n.follow || calls) && { inputs: [] });
          if (calls && !workflows.some(function (r) { return r.id === calls; })) {
            warnings.push({ element: nid, message: t('A atividade «{name}» chama um workflow que não existe: «{id}».', { name: n.name || nid, id: calls }) });
          }
          if (calls && model.effectiveInputs(cfg, n.dataInputs).length) {
            warnings.push({ element: nid, message: t('A atividade «{name}» chama outro workflow: os entregáveis guardados nela não são usados.', { name: n.name || nid }) });
          }
          if (n.follow && model.effectiveInputs(cfg, n.dataInputs).length) {
            warnings.push({ element: nid, message: t('O sub-processo «{name}» é seguido: os entregáveis guardados nele não são usados.', { name: n.name || nid }) });
          }
        }
        if (n.kind === 'xor' && n.outgoing.length > 1 && n.outgoing.some(function (f) { return !graph.flows[f].name; })) {
          warnings.push({ element: nid, message: n.name ? t('As saídas do gateway «{name}» devem ter nome, para a decisão nas instâncias.', { name: n.name }) : t('As saídas do gateway {name} devem ter nome, para a decisão nas instâncias.', { name: nid }) });
        }
      });
      model.validateWorkflow({ activities: acts, timers: wf.timers }, byAct, graph).forEach(function (w) { warnings.push({ element: w.activity, message: w.message }); });

      fill(warnEl, warnings.length > 0 && [
        h('h3', null, t('Avisos ({n})', { n: warnings.length })),
        h('ul', null, warnings.map(function (w) {
          var target = w.element && registry.get(w.element);
          return h('li', null, target
            ? h('a', { href: 'javascript:void 0', onclick: function () { reveal(target); } }, w.message)
            : w.message);
        }))]);
      return warnings;
    }

    /* ---------- eventos do diagrama ---------- */

    if (selection) {
      eventBus.on('selection.changed', function (e) {
        var sel = e.newSelection || [];
        show(sel.length === 1 ? sel[0].id : null);
      });
    } else {
      eventBus.on('element.click', function (e) { show(e.element.id); });
    }

    if (!ro) {
      eventBus.on('commandStack.changed', function () {
        setDirty(true);
        scheduleValidate();
        if (!current) return;
        var element = registry.get(current);
        if (!element) { show(null); return; }
        var bo = element.businessObject;
        // Nome alterado no diagrama: refletir no painel (sem roubar o foco)
        var nameInput = panelEl.querySelector('[data-role=name]');
        if (nameInput && document.activeElement !== nameInput && nameInput.value !== (bo.name || '')) nameInput.value = bo.name || '';
        if (isActivity(bo)) {
          // Data Objects ligados/desligados: refazer a lista de entregáveis
          if (JSON.stringify(dataInputsOf(bo)) !== doSignature) renderActivityConfig(element);
        }
      });
    }

    /* ---------- gravar, importar, exportar ---------- */

    async function save() {
      var xml = (await modeler.saveXML({ format: true })).xml;
      // a configuração é reconstruída sobre o diagrama completo, para não perder a do interior não seguido
      var full = WF.bpmnGraph.fromXml(xml);
      var nodes = Object.keys(full.nodes).map(function (k) { return full.nodes[k]; }).filter(function (n) { return n.kind === 'activity'; });
      var out = Object.assign({}, wf, { activities: model.rebuildActivities(wf.activities, nodes), timers: model.rebuildTimers(wf.timers, full) });
      var graph = WF.bpmnGraph.scope(full, out.activities);

      // Resumo de impacto: que instâncias mudam de estado com esta gravação?
      if (saved.graph && !loaded.missingDiagram) {
        var rows = (await repo.withCalled(await repo.listInstances(id), id, saved)).filter(function (r) { return r.inst; });
        var affected = WF.engine.impact(saved.graph, saved.wf, graph, out,
          rows.map(function (r) { return { id: r.id, title: r.inst.title || r.id, inst: r.inst, called: r.called }; }), ui.STATUS);
        if (affected.length) {
          var go = await ui.confirm({
            title: t('Impacto nas instâncias'), ok: t('Gravar mesmo assim'),
            body: h('div', { class: 'impact' },
              h('p', null, affected.length === 1 ? t('Esta gravação altera o estado de 1 instância:') : t('Esta gravação altera o estado de {n} instâncias:', { n: affected.length })),
              h('ul', null, affected.slice(0, 12).map(function (a) {
                return h('li', null, h('strong', null, a.title), h('ul', null, a.changes.map(function (c) { return h('li', null, c); })));
              })),
              affected.length > 12 && h('p', { class: 'muted' }, t('… e mais {n}.', { n: affected.length - 12 })))
          });
          if (!go) return false;
        }
      }
      var okSave = await ui.saveWithConflict(function (force) { return repo.saveWorkflow(out, xml, { force: force }); },
        async function () { ctx.dirty = false; await ctx.refresh(); });
      if (!okSave) return false;
      wf = JSON.parse(JSON.stringify(out));
      saved = { wf: JSON.parse(JSON.stringify(out)), graph: graph };
      loaded.missingDiagram = false;
      setDirty(false);
      if (current) show(current); else renderWorkflowPanel();
      ui.toast(t('Workflow gravado.'));
      return true;
    }

    async function exportBpmn() {
      var xml = (await modeler.saveXML({ format: true })).xml;
      download(id + '.bpmn', xml, 'application/xml');
    }

    async function onImport(e) {
      var file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        var text = await file.text();
        var res = await modeler.importXML(text);
        ui.fitOriginal(canvas);
        show(null);
        setDirty(true);
        scheduleValidate();
        ui.toast(res.warnings.length ? t('Diagrama importado com {n} aviso(s). Grave para guardar.', { n: res.warnings.length }) : t('Diagrama importado. Grave para guardar.'));
      } catch (err) {
        ui.toast(t('Não foi possível importar: {error}', { error: err.message }), 'error');
      }
    }

    renderWorkflowPanel();
    if (importResult.warnings && importResult.warnings.length) console.warn('Avisos do bpmn-js:', importResult.warnings);
    validate();
  };
})();
