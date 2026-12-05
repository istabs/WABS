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

  function isActivity(bo) { return bo && bo.$instanceOf && bo.$instanceOf('bpmn:Activity'); }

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

  ui.designer = async function (el, ctx, params) {
    var repo = ctx.repo, ro = ctx.readOnly;
    var loaded = await repo.loadWorkflow(params.wf);
    var wf = JSON.parse(JSON.stringify(loaded.wf));
    var id = wf.id;

    /* ---------- estrutura da página ---------- */
    var fitBtn = h('button', { class: 'fit-btn', title: t('Ajustar o diagrama à janela'), innerHTML: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10h14M6.5 6.5L3 10l3.5 3.5M13.5 6.5L17 10l-3.5 3.5"/></svg>', onclick: function () { ui.fitWidth(canvas); } });
    var origBtn = h('button', { class: 'fit-btn fit-btn-1', title: t('Tamanho original (100%)'), onclick: function () { ui.fitOriginal(canvas); } }, '1:1');
    var canvasEl = h('div', { class: 'designer-canvas' }, fitBtn, origBtn);
    var panelEl = h('div', { class: 'designer-panel-body' });
    var warnEl = h('div', { class: 'designer-warnings' });
    var saveBtn = h('button', { class: 'primary', disabled: true, onclick: function () { save(); } }, t('Gravar'));
    var stateEl = h('span', { class: 'muted' });
    var importInput = h('input', { type: 'file', accept: '.bpmn,.xml,application/xml,text/xml', hidden: true, onchange: onImport });

    var panelAside = h('aside', { class: 'designer-panel' + (ro ? ' readonly' : '') }, panelEl, warnEl);
    var canvas;
    fill(el, h('div', { class: 'designer' },
      h('div', { class: 'designer-bar' },
        h('p', { class: 'crumbs' }, h('a', { href: '#/' }, t('Workflows')), ' › ',
          h('a', { href: ui.router.href('workflow', { wf: id }) }, wf.name || id), ' › ', ro ? t('Diagrama') : t('Desenhar')),
        h('span', { class: 'spacer' }),
        stateEl,
        !ro && h('label', { class: 'btn file', title: t('Substituir o diagrama por um ficheiro .bpmn') }, t('Importar .bpmn…'), importInput),
        h('button', { onclick: exportBpmn }, t('Descarregar .bpmn')),
        !ro && saveBtn),
      loaded.missingDiagram && h('div', { class: 'banner warn' }, t('O ficheiro .bpmn não existia; foi criado um diagrama mínimo. Grave para o criar.')),
      h('div', { class: 'designer-main' }, canvasEl,
        ui.splitter(panelAside, function () { if (canvas) canvas.resized(); }), panelAside)));

    /* ---------- bpmn-js ---------- */
    var Ctor = ro ? window.BpmnViewer : window.BpmnModeler;
    var modeler = new Ctor({ container: canvasEl });
    WF.ctx.modeler = modeler; // depuração e testes
    var importResult = await modeler.importXML(loaded.xml);
    canvas = modeler.get('canvas'); var registry = modeler.get('elementRegistry'), eventBus = modeler.get('eventBus');
    var modeling = ro ? null : modeler.get('modeling');
    var selection = ro ? null : modeler.get('selection');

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

    function field(label, input, hint) {
      return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input, hint && h('small', { class: 'muted' }, hint));
    }

    function renderWorkflowPanel() {
      fill(panelEl,
        h('h2', null, t('Workflow')),
        field(t('Nome'), h('input', { type: 'text', value: wf.name, disabled: ro, oninput: function (e) { wf.name = e.target.value; changed(); } })),
        field(t('Descrição'), h('input', { type: 'text', value: wf.description, disabled: ro, oninput: function (e) { wf.description = e.target.value; changed(); } })),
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

      if (isActivity(bo)) {
        parts.push(h('div', { 'data-role': 'activity' }));
      } else if (bo.$instanceOf('bpmn:DataObjectReference') || bo.$instanceOf('bpmn:DataStoreReference')) {
        var users = registry.filter(function (e) { return isActivity(e.businessObject) && dataInputsOf(e.businessObject).some(function (d) { return d.id === bo.id; }); });
        parts.push(h('p', { class: 'small' }, t('Este documento entra automaticamente na lista de entregáveis das atividades a que está ligado (seta do Data Object para a atividade).')),
          users.length ? h('p', { class: 'small' }, t('Ligado a: {list}', { list: users.map(function (u) { return u.businessObject.name || u.id; }).join(', ') }))
                       : h('p', { class: 'small warn' }, t('Ainda não está ligado a nenhuma atividade.')));
      } else if (bo.$instanceOf('bpmn:ExclusiveGateway')) {
        parts.push(h('p', { class: 'small' }, t('Nas instâncias, a decisão é tomada escolhendo um dos fluxos de saída; dê um nome a cada fluxo (ex.: «Sim», «Não»).')));
      } else if (bo.$instanceOf('bpmn:ParallelGateway')) {
        parts.push(h('p', { class: 'small' }, t('Bifurca em ramos paralelos ou espera que todos os ramos de entrada cheguem.')));
      }
      fill(panelEl, parts);
      if (isActivity(bo)) renderActivityConfig(element);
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
              limitInput(inp, idx, 'min', t('Mínimo')), limitInput(inp, idx, 'max', t('Máximo'))),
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

      fill(box,
        h('h3', null, t('Entregáveis') + ' ', h('span', { class: 'muted' }, '(' + inputs.length + ')')),
        inputs.length ? list : h('p', { class: 'muted small' }, t('Sem entregáveis.')),
        !ro && h('button', { onclick: function () {
          var c = materialize();
          c.inputs.push({ id: WF.util.randomId('in_'), label: '', uri: '', link: false, type: 'bool', required: true, dataObject: false });
          changed(); rerender();
          var last = box.querySelectorAll('input.label'); if (last.length) last[last.length - 1].focus();
        } }, t('+ Adicionar entregável')),
        h('p', { class: 'muted small' }, t('Também pode ligar um Data Object do diagrama a esta atividade; entra automaticamente na lista.')));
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
      var graph = WF.bpmnGraph.fromXml(xml);
      var warnings = graph.warnings.slice();
      var byAct = {}, acts = {};
      Object.keys(graph.nodes).forEach(function (nid) {
        var n = graph.nodes[nid];
        if (n.kind === 'activity') { byAct[nid] = n.dataInputs; if (wf.activities[nid]) acts[nid] = Object.assign({}, wf.activities[nid], { name: n.name }); }
        if (n.kind === 'xor' && n.outgoing.length > 1 && n.outgoing.some(function (f) { return !graph.flows[f].name; })) {
          warnings.push({ element: nid, message: n.name ? t('As saídas do gateway «{name}» devem ter nome, para a decisão nas instâncias.', { name: n.name }) : t('As saídas do gateway {name} devem ter nome, para a decisão nas instâncias.', { name: nid }) });
        }
      });
      model.validateWorkflow({ activities: acts }, byAct).forEach(function (w) { warnings.push({ element: w.activity, message: w.message }); });

      fill(warnEl, warnings.length > 0 && [
        h('h3', null, t('Avisos ({n})', { n: warnings.length })),
        h('ul', null, warnings.map(function (w) {
          var target = w.element && registry.get(w.element);
          return h('li', null, target
            ? h('a', { href: 'javascript:void 0', onclick: function () { if (selection) selection.select(target); else show(target.id); canvas.scrollToElement(target); } }, w.message)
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
      var graph = WF.bpmnGraph.fromXml(xml);
      var nodes = Object.keys(graph.nodes).map(function (k) { return graph.nodes[k]; }).filter(function (n) { return n.kind === 'activity'; });
      var out = Object.assign({}, wf, { activities: model.rebuildActivities(wf.activities, nodes) });

      // Resumo de impacto: que instâncias mudam de estado com esta gravação?
      if (saved.graph && !loaded.missingDiagram) {
        var rows = (await repo.listInstances(id)).filter(function (r) { return r.inst; });
        var affected = WF.engine.impact(saved.graph, saved.wf, graph, out,
          rows.map(function (r) { return { id: r.id, title: r.inst.title || r.id, inst: r.inst }; }), ui.STATUS);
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
