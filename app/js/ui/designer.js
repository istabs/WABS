/*
 * #/w/<id>/edit — editor de workflows: bpmn-js (modeler) à esquerda, painel próprio à direita.
 * O diagrama (.bpmn) é a fonte de verdade das atividades e fluxos; o painel edita o que o BPMN
 * não tem (condição e entradas por atividade) e os dados gerais do workflow.
 * Em modo só leitura usa o viewer e o painel fica desativado.
 */
(function () {
  var h = WF.util.h, fill = WF.util.fill, ui = WF.ui, model = WF.model;

  var TYPE_LABEL = {
    'bpmn:Task': 'Tarefa', 'bpmn:UserTask': 'Tarefa de utilizador', 'bpmn:ManualTask': 'Tarefa manual',
    'bpmn:ServiceTask': 'Tarefa de serviço', 'bpmn:SendTask': 'Tarefa de envio', 'bpmn:ReceiveTask': 'Tarefa de receção',
    'bpmn:ScriptTask': 'Tarefa de script', 'bpmn:BusinessRuleTask': 'Tarefa de regra de negócio',
    'bpmn:SubProcess': 'Sub-processo', 'bpmn:Transaction': 'Transação', 'bpmn:AdHocSubProcess': 'Sub-processo ad hoc',
    'bpmn:CallActivity': 'Atividade de chamada',
    'bpmn:StartEvent': 'Evento de início', 'bpmn:EndEvent': 'Evento de fim',
    'bpmn:IntermediateCatchEvent': 'Evento intermédio', 'bpmn:IntermediateThrowEvent': 'Evento intermédio',
    'bpmn:BoundaryEvent': 'Evento de fronteira',
    'bpmn:ExclusiveGateway': 'Gateway exclusivo', 'bpmn:ParallelGateway': 'Gateway paralelo',
    'bpmn:InclusiveGateway': 'Gateway inclusivo', 'bpmn:EventBasedGateway': 'Gateway baseado em eventos',
    'bpmn:SequenceFlow': 'Fluxo', 'bpmn:DataObjectReference': 'Data Object', 'bpmn:DataStoreReference': 'Data Store',
    'bpmn:DataInputAssociation': 'Associação de dados', 'bpmn:Participant': 'Pool', 'bpmn:Lane': 'Lane',
    'bpmn:TextAnnotation': 'Anotação', 'bpmn:Group': 'Grupo'
  };
  var RULES = [['none', 'Nenhuma'], ['any', 'Pelo menos uma'], ['all', 'Todas'], ['min', 'Pelo menos N']];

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
    var canvasEl = h('div', { class: 'designer-canvas' });
    var panelEl = h('div', { class: 'designer-panel-body' });
    var warnEl = h('div', { class: 'designer-warnings' });
    var saveBtn = h('button', { class: 'primary', disabled: true, onclick: function () { save(); } }, 'Gravar');
    var stateEl = h('span', { class: 'muted' });
    var importInput = h('input', { type: 'file', accept: '.bpmn,.xml,application/xml,text/xml', hidden: true, onchange: onImport });

    fill(el, h('div', { class: 'designer' },
      h('div', { class: 'designer-bar' },
        h('p', { class: 'crumbs' }, h('a', { href: '#/' }, 'Workflows'), ' › ',
          h('a', { href: ui.router.href('workflow', { wf: id }) }, wf.name || id), ' › ', ro ? 'Diagrama' : 'Desenhar'),
        h('span', { class: 'spacer' }),
        stateEl,
        !ro && h('label', { class: 'btn file', title: 'Substituir o diagrama por um ficheiro .bpmn' }, 'Importar .bpmn…', importInput),
        h('button', { onclick: exportBpmn }, 'Descarregar .bpmn'),
        !ro && saveBtn),
      loaded.missingDiagram && h('div', { class: 'banner warn' }, 'O ficheiro .bpmn não existia; foi criado um diagrama mínimo. Grave para o criar.'),
      h('div', { class: 'designer-main' }, canvasEl,
        h('aside', { class: 'designer-panel' + (ro ? ' readonly' : '') }, panelEl, warnEl))));

    /* ---------- bpmn-js ---------- */
    var Ctor = ro ? window.BpmnViewer : window.BpmnModeler;
    var modeler = new Ctor({ container: canvasEl });
    WF.ctx.modeler = modeler; // depuração e testes
    var importResult = await modeler.importXML(loaded.xml);
    var canvas = modeler.get('canvas'), registry = modeler.get('elementRegistry'), eventBus = modeler.get('eventBus');
    var modeling = ro ? null : modeler.get('modeling');
    var selection = ro ? null : modeler.get('selection');

    var saved = { wf: loaded.wf, graph: loaded.graph };  // última versão gravada, para o resumo de impacto
    var current = null;     // id do elemento mostrado no painel (null = workflow)
    var doSignature = '';   // para saber se os Data Objects ligados mudaram
    var validateTimer = null;

    function setDirty(d) {
      ctx.dirty = !!d;
      saveBtn.disabled = !d;
      stateEl.textContent = d ? 'Alterações por gravar' : '';
    }
    if (loaded.missingDiagram && !ro) setDirty(true);

    ctx.afterMount = function () {
      canvas.resized();
      canvas.zoom('fit-viewport', 'auto');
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
      return wf.activities[aid] || (wf.activities[aid] = { name: '', rule: 'none', inputs: [] });
    }
    function changed() { if (!ro) setDirty(true); scheduleValidate(); }

    function field(label, input, hint) {
      return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input, hint && h('small', { class: 'muted' }, hint));
    }

    function renderWorkflowPanel() {
      fill(panelEl,
        h('h2', null, 'Workflow'),
        field('Nome', h('input', { type: 'text', value: wf.name, disabled: ro, oninput: function (e) { wf.name = e.target.value; changed(); } })),
        field('Descrição', h('input', { type: 'text', value: wf.description, disabled: ro, oninput: function (e) { wf.description = e.target.value; changed(); } })),
        field('Notas', h('textarea', { rows: 6, value: wf.notes, disabled: ro, oninput: function (e) { wf.notes = e.target.value; changed(); } })),
        h('p', { class: 'muted small' }, 'Selecione uma atividade no diagrama para definir a condição e as entradas (documentos).'),
        h('p', { class: 'muted small' }, 'Identificador: ', h('code', null, id)));
    }

    function nameField(element) {
      var bo = element.businessObject;
      var input = h('input', { type: 'text', value: bo.name || '', disabled: ro, 'data-role': 'name',
        onchange: function (e) { modeling.updateProperties(element, { name: e.target.value }); } });
      return field('Nome', input);
    }

    function renderElementPanel(element) {
      var bo = element.businessObject;
      var parts = [
        h('div', { class: 'panel-head' },
          h('h2', null, TYPE_LABEL[bo.$type] || bo.$type.replace(/^bpmn:/, '')),
          h('button', { class: 'link', title: 'Mostrar os dados do workflow', onclick: function () { if (selection) selection.select(null); else show(null); } }, 'Workflow ›')),
        h('p', { class: 'muted small' }, h('code', null, bo.id))
      ];
      if ('name' in bo || bo.$descriptor.properties.some(function (p) { return p.name === 'name'; })) parts.push(nameField(element));

      if (isActivity(bo)) {
        parts.push(h('div', { 'data-role': 'activity' }));
      } else if (bo.$instanceOf('bpmn:DataObjectReference') || bo.$instanceOf('bpmn:DataStoreReference')) {
        var users = registry.filter(function (e) { return isActivity(e.businessObject) && dataInputsOf(e.businessObject).some(function (d) { return d.id === bo.id; }); });
        parts.push(h('p', { class: 'small' }, 'Este documento entra automaticamente na lista de entradas das atividades a que está ligado (seta do Data Object para a atividade).'),
          users.length ? h('p', { class: 'small' }, 'Ligado a: ', users.map(function (u) { return u.businessObject.name || u.id; }).join(', '))
                       : h('p', { class: 'small warn' }, 'Ainda não está ligado a nenhuma atividade.'));
      } else if (bo.$instanceOf('bpmn:ExclusiveGateway')) {
        parts.push(h('p', { class: 'small' }, 'Nas instâncias, a decisão é tomada escolhendo um dos fluxos de saída; dê um nome a cada fluxo (ex.: «Sim», «Não»).'));
      } else if (bo.$instanceOf('bpmn:ParallelGateway')) {
        parts.push(h('p', { class: 'small' }, 'Bifurca em ramos paralelos ou espera que todos os ramos de entrada cheguem.'));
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
      var rule = cfg ? cfg.rule : 'none';
      var inputs = model.effectiveInputs(cfg, dataInputs);

      // Antes de editar a lista: fixá-la na configuração (inclui os Data Objects ligados)
      function materialize() {
        var c = ensureCfg(aid);
        c.inputs = model.storedInputs(c, dataInputsOf(bo));
        return c;
      }
      function rerender() { renderActivityConfig(element); }

      var minInput = h('input', { type: 'number', min: 1, step: 1, class: 'min', value: cfg && cfg.min ? cfg.min : 1, disabled: ro,
        oninput: function (e) { ensureCfg(aid).min = Math.max(1, parseInt(e.target.value, 10) || 1); changed(); } });
      var ruleSel = h('select', { disabled: ro, onchange: function (e) {
        var c = ensureCfg(aid);
        c.rule = e.target.value;
        if (c.rule === 'min') c.min = Math.max(1, parseInt(minInput.value, 10) || 1); else delete c.min;
        changed(); rerender();
      } }, RULES.map(function (r) { return h('option', { value: r[0], selected: r[0] === rule }, r[1]); }));

      var list = h('ol', { class: 'inputs' }, inputs.map(function (inp, idx) {
        var move = function (delta) {
          var c = materialize(), j = idx + delta;
          if (j < 0 || j >= c.inputs.length) return;
          var t = c.inputs[idx]; c.inputs[idx] = c.inputs[j]; c.inputs[j] = t;
          changed(); rerender();
        };
        return h('li', { class: 'input-row' + (inp.dataObject ? ' dataobject' : ''), 'data-id': inp.id },
          h('div', { class: 'input-main' },
            inp.dataObject
              ? h('span', { class: 'do-label', title: 'Data Object do diagrama — o nome edita-se no diagrama' }, h('span', { class: 'bpmn-icon-data-object' }), inp.label || '(Data Object sem nome)')
              : h('input', { type: 'text', class: 'label', placeholder: 'Nome da entrada (ex.: Cartão de cidadão)', value: inp.label, disabled: ro,
                  oninput: function (e) { var c = materialize(); c.inputs[idx].label = e.target.value; changed(); } }),
            h('select', { class: 'itype', title: 'Tipo da entrada', disabled: ro,
              onchange: function (e) { var c = materialize(); c.inputs[idx].type = e.target.value; if (e.target.value === 'list' || e.target.value === 'checklist') c.inputs[idx].options = c.inputs[idx].options || []; changed(); rerender(); } },
              model.INPUT_TYPES.map(function (t) { return h('option', { value: t[0], selected: t[0] === inp.type }, t[1]); })),
            h('label', { class: 'small linkopt' }, h('input', { type: 'checkbox', checked: !!inp.link, disabled: ro,
              onchange: function (e) { var c = materialize(); c.inputs[idx].link = e.target.checked; changed(); rerender(); } }), ' Link'),
            (inp.type === 'list' || inp.type === 'checklist') && h('textarea', { class: 'options', rows: 3, disabled: ro,
              placeholder: 'Uma opção por linha', value: (inp.options || []).join('\n'),
              oninput: function (e) { var c = materialize(); c.inputs[idx].options = model.cleanOptions(e.target.value.split('\n')); changed(); } }),
            inp.link && h('input', { type: 'url', class: 'uri', placeholder: 'Link de referência (opcional)', value: inp.uri, disabled: ro,
              oninput: function (e) { var c = materialize(); c.inputs[idx].uri = e.target.value.trim(); changed(); } })),
          !ro && h('div', { class: 'input-tools' },
            h('button', { class: 'icon', title: 'Subir', disabled: idx === 0, onclick: function () { move(-1); } }, '↑'),
            h('button', { class: 'icon', title: 'Descer', disabled: idx === inputs.length - 1, onclick: function () { move(1); } }, '↓'),
            inp.dataObject
              ? h('button', { class: 'icon', disabled: true, title: 'Para remover, apague a ligação no diagrama' }, '×')
              : h('button', { class: 'icon danger', title: 'Remover', onclick: function () {
                  var c = materialize(); c.inputs.splice(idx, 1); changed(); rerender();
                } }, '×')));
      }));

      fill(box,
        h('h3', null, 'Condição para concluir'),
        h('div', { class: 'rule-row' }, ruleSel, rule === 'min' && minInput, rule === 'min' && h('span', { class: 'muted' }, 'entradas marcadas')),
        h('h3', null, 'Entradas ', h('span', { class: 'muted' }, '(' + inputs.length + ')')),
        inputs.length ? list : h('p', { class: 'muted small' }, 'Sem entradas.'),
        !ro && h('button', { onclick: function () {
          var c = materialize();
          c.inputs.push({ id: WF.util.randomId('in_'), label: '', uri: '', link: false, type: 'text', dataObject: false });
          changed(); rerender();
          var last = box.querySelectorAll('input.label'); if (last.length) last[last.length - 1].focus();
        } }, '+ Adicionar entrada'),
        h('p', { class: 'muted small' }, 'Também pode ligar um Data Object do diagrama a esta atividade; entra automaticamente na lista.'));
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
          warnings.push({ element: nid, message: 'As saídas do gateway ' + (n.name ? '«' + n.name + '»' : nid) + ' devem ter nome, para a decisão nas instâncias.' });
        }
      });
      model.validateWorkflow({ activities: acts }, byAct).forEach(function (w) { warnings.push({ element: w.activity, message: w.message }); });

      fill(warnEl, warnings.length > 0 && [
        h('h3', null, 'Avisos (' + warnings.length + ')'),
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
          // Data Objects ligados/desligados: refazer a lista de entradas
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
            title: 'Impacto nas instâncias', ok: 'Gravar mesmo assim',
            body: h('div', { class: 'impact' },
              h('p', null, 'Esta gravação altera o estado de ' + affected.length + (affected.length === 1 ? ' instância' : ' instâncias') + ':'),
              h('ul', null, affected.slice(0, 12).map(function (a) {
                return h('li', null, h('strong', null, a.title), h('ul', null, a.changes.map(function (c) { return h('li', null, c); })));
              })),
              affected.length > 12 && h('p', { class: 'muted' }, '… e mais ' + (affected.length - 12) + '.'))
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
      ui.toast('Workflow gravado.');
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
        canvas.zoom('fit-viewport', 'auto');
        show(null);
        setDirty(true);
        scheduleValidate();
        ui.toast('Diagrama importado' + (res.warnings.length ? ' com ' + res.warnings.length + ' aviso(s)' : '') + '. Grave para guardar.');
      } catch (err) {
        ui.toast('Não foi possível importar: ' + err.message, 'error');
      }
    }

    renderWorkflowPanel();
    if (importResult.warnings && importResult.warnings.length) console.warn('Avisos do bpmn-js:', importResult.warnings);
    validate();
  };
})();
