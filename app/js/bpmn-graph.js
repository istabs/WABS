/*
 * XML BPMN -> grafo simples.
 *   { nodes: { [id]: { id, kind, type, name, incoming:[flowId], outgoing:[flowId], dataInputs:[{id,name}] } },
 *     flows: { [id]: { id, source, target, name } },
 *     warnings: [ { element, message } ] }
 * kind: activity | start | end | xor | and | pass | boundary
 * Sub-processos: os nós interiores têm `parent` e o sub-processo `children`. fromXml devolve o grafo completo;
 * scope(graph, activities) devolve o efetivo, que só mantém o interior dos sub-processos com `follow`.
 * boundary: { attachedTo, interrupting, trigger, duration? } — duration {amount, unit} vem de <timeDuration>P5D</timeDuration> (D/W/M) — nunca é alcançado pelo fluxo; é disparado manualmente na instância
 *
 * fromXml usa DOMParser (browser). assemble() é puro e serve também os testes em Node.
 */
(function (root, factory) {
  var node = typeof require === 'function' && typeof module === 'object';
  var api = factory(node ? require('./i18n.js') : root.WF.i18n);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.WF = root.WF || {}).bpmnGraph = api;
})(typeof self !== 'undefined' ? self : globalThis, function (i18n) {
  var t = i18n.t;

  var ACTIVITY = {
    task: 1, userTask: 1, manualTask: 1, serviceTask: 1, sendTask: 1, receiveTask: 1,
    scriptTask: 1, businessRuleTask: 1, subProcess: 1, callActivity: 1,
    adHocSubProcess: 1, transaction: 1
  };
  var SUBPROCESS = { subProcess: 1, adHocSubProcess: 1, transaction: 1 };
  var FOLLOWABLE = { subProcess: 1, transaction: 1 };   // ad hoc não tem ordem
  var OTHER = {
    startEvent: 'start', endEvent: 'end',
    exclusiveGateway: 'xor', parallelGateway: 'and',
    inclusiveGateway: 'xor', eventBasedGateway: 'xor', complexGateway: 'xor',
    intermediateCatchEvent: 'pass', intermediateThrowEvent: 'pass', boundaryEvent: 'boundary'
  };
  // texto construído de cada vez (a língua pode mudar)
  function unsupportedGateway(ln, label) {
    return ln === 'inclusiveGateway' ? t('Gateway inclusivo {label} não é suportado; é tratado como exclusivo.', { label: label })
      : ln === 'eventBasedGateway' ? t('Gateway baseado em eventos {label} não é suportado; é tratado como exclusivo.', { label: label })
      : ln === 'complexGateway' ? t('Gateway complexo {label} não é suportado; é tratado como exclusivo.', { label: label }) : '';
  }
  // Filhos de <process> que não são nós de fluxo
  var IGNORE = {
    sequenceFlow: 1, laneSet: 1, dataObject: 1, dataObjectReference: 1, dataStoreReference: 1,
    textAnnotation: 1, association: 1, group: 1, documentation: 1, extensionElements: 1,
    property: 1, ioSpecification: 1, auditing: 1, monitoring: 1, category: 1
  };
  // Filhos de um sub-processo que descrevem o próprio sub-processo
  var IGNORE_INNER = {
    incoming: 1, outgoing: 1, dataInputAssociation: 1, dataOutputAssociation: 1,
    standardLoopCharacteristics: 1, multiInstanceLoopCharacteristics: 1, completionCondition: 1,
    resourceRole: 1, performer: 1, humanPerformer: 1, potentialOwner: 1
  };

  function label(n) { return n.name ? t('«{name}»', { name: n.name }) : n.id; }

  /*
   * Constrói o grafo a partir de listas simples.
   * nodeList: [{id, kind, type?, name?, dataInputs?}]   flowList: [{id, source, target, name?}]
   */
  function assemble(nodeList, flowList, warnings) {
    warnings = (warnings || []).slice();
    var nodes = {}, flows = {};
    nodeList.forEach(function (n) {
      nodes[n.id] = {
        id: n.id, kind: n.kind, type: n.type || n.kind, name: n.name || '',
        incoming: [], outgoing: [], dataInputs: n.dataInputs || []
      };
      if (n.parent) nodes[n.id].parent = n.parent;
      if (n.eventTriggered) nodes[n.id].eventTriggered = true;
      if (n.kind === 'boundary') { nodes[n.id].attachedTo = n.attachedTo || ''; nodes[n.id].interrupting = n.interrupting !== false; nodes[n.id].trigger = n.trigger || ''; if (n.duration) nodes[n.id].duration = n.duration; }
    });
    flowList.forEach(function (f) {
      if (!nodes[f.source] || !nodes[f.target]) {
        warnings.push({ element: f.id, scope: f.parent, message: t('Fluxo {id} liga elementos inexistentes ou não suportados; ignorado.', { id: f.id }) });
        return;
      }
      flows[f.id] = { id: f.id, source: f.source, target: f.target, name: f.name || '' };
      nodes[f.source].outgoing.push(f.id);
      nodes[f.target].incoming.push(f.id);
    });
    Object.keys(nodes).forEach(function (id) {
      var p = nodes[nodes[id].parent];
      if (p) (p.children = p.children || []).push(id);
    });
    var hasStart = Object.keys(nodes).some(function (id) { return nodes[id].kind === 'start' && !nodes[id].parent; });
    Object.keys(nodes).forEach(function (id) {
      var n = nodes[id];
      if (n.kind === 'boundary' && !(nodes[n.attachedTo] && nodes[n.attachedTo].kind === 'activity')) {
        warnings.push({ element: id, scope: n.parent, message: t('O evento de fronteira {label} não está ligado a uma atividade; é ignorado.', { label: label(n) }) });
      }
    });
    if (!hasStart) warnings.push({ element: '', message: t('O diagrama não tem evento de início.') });
    return { nodes: nodes, flows: flows, warnings: warnings };
  }

  /*
   * Grafo efetivo segundo a configuração do workflow ({id: {follow}}): mantém o interior dos
   * sub-processos seguidos (marcados com `follow`) e remove o dos outros. Não altera `graph`.
   */
  function scope(graph, activities) {
    var nodes = {}, flows = {}, pruned = {}, extra = [];
    function copy(o) {
      var c = {};
      Object.keys(o).forEach(function (k) { c[k] = Array.isArray(o[k]) ? o[k].slice() : o[k]; });
      return c;
    }
    // `parent` vem sempre antes dos filhos
    Object.keys(graph.nodes).forEach(function (id) {
      var n = graph.nodes[id];
      if (n.parent && (pruned[n.parent] || !(nodes[n.parent] && nodes[n.parent].follow))) { pruned[id] = true; return; }
      var c = nodes[id] = copy(n);
      if (!n.children) return;
      var followable = !!FOLLOWABLE[n.type] && !n.eventTriggered;
      if (followable && activities && activities[id] && activities[id].follow) {
        c.follow = true;
        var inner = n.children.map(function (k) { return graph.nodes[k]; });
        if (!inner.some(function (k) { return k.kind === 'start'; })) {
          extra.push({ element: id, message: t('O sub-processo {label} não tem evento de início; começa pelos elementos sem entradas.', { label: label(n) }) });
        }
        if (!inner.some(function (k) { return k.kind !== 'boundary' && !k.eventTriggered && !k.outgoing.length; })) {
          extra.push({ element: id, message: t('O sub-processo {label} não tem nenhum elemento sem saídas; nunca termina.', { label: label(n) }) });
        }
      } else {
        delete c.children;
        extra.push({ element: id, message: followable
          ? t('O interior do sub-processo {label} é ignorado; conta como uma só atividade. Pode passar a segui-lo nas opções do sub-processo.', { label: label(n) })
          : t('O interior do sub-processo {label} é ignorado; conta como uma só atividade.', { label: label(n) }) });
      }
    });
    Object.keys(graph.flows).forEach(function (id) {
      var f = graph.flows[id];
      if (nodes[f.source] && nodes[f.target]) flows[id] = f;
    });
    var warnings = graph.warnings.filter(function (w) {
      return !pruned[w.element] && !(w.scope && !(nodes[w.scope] && nodes[w.scope].follow));
    });
    return { nodes: nodes, flows: flows, warnings: warnings.concat(extra) };
  }

  function childrenByName(el, name) {
    var out = [];
    for (var i = 0; i < el.children.length; i++) if (el.children[i].localName === name) out.push(el.children[i]);
    return out;
  }

  function fromDocument(doc) {
    var all = doc.getElementsByTagName('*');
    var refNames = {}, processes = [], i;
    for (i = 0; i < all.length; i++) {
      var e = all[i], ln = e.localName;
      if (ln === 'dataObjectReference' || ln === 'dataStoreReference') refNames[e.getAttribute('id')] = e.getAttribute('name') || '';
      if (ln === 'process') processes.push(e);
    }

    var nodes = [], flows = [], warnings = [];
    // o sub-processo fica antes dos seus filhos (a ordem dos nós é a do documento)
    function walk(container, parent) {
      for (var k = 0; k < container.children.length; k++) {
        var el = container.children[k];
        var ln = el.localName, id = el.getAttribute('id'), name = el.getAttribute('name') || '';
        if (ln === 'sequenceFlow') {
          flows.push({ id: id, source: el.getAttribute('sourceRef'), target: el.getAttribute('targetRef'), name: name, parent: parent });
          continue;
        }
        if (IGNORE[ln] || (parent && IGNORE_INNER[ln]) || !id) continue;
        var node = { id: id, type: ln, name: name, dataInputs: [], parent: parent };
        if (ACTIVITY[ln]) {
          node.kind = 'activity';
          var seen = {};
          childrenByName(el, 'dataInputAssociation').forEach(function (a) {
            childrenByName(a, 'sourceRef').forEach(function (s) {
              var ref = (s.textContent || '').trim();
              if (ref in refNames && !seen[ref]) { seen[ref] = true; node.dataInputs.push({ id: ref, name: refNames[ref] }); }
            });
          });
          if (ln === 'subProcess' && el.getAttribute('triggeredByEvent') === 'true') node.eventTriggered = true;
          if (childrenByName(el, 'standardLoopCharacteristics').length || childrenByName(el, 'multiInstanceLoopCharacteristics').length) {
            warnings.push({ element: id, scope: parent, message: t('A marca de repetição (ciclo ou instâncias múltiplas) da atividade {label} é ignorada; conta como uma só execução.', { label: label(node) }) });
          }
        } else if (OTHER[ln]) {
          node.kind = OTHER[ln];
          if (unsupportedGateway(ln, label(node))) warnings.push({ element: id, scope: parent, message: unsupportedGateway(ln, label(node)) });
          if (ln === 'boundaryEvent') {
            node.attachedTo = el.getAttribute('attachedToRef') || '';
            node.interrupting = el.getAttribute('cancelActivity') !== 'false';
            for (var b = 0; b < el.children.length; b++) {
              var bl = el.children[b].localName;
              if (/EventDefinition$/.test(bl)) {
                node.trigger = bl.replace(/EventDefinition$/, '');
                var td = bl === 'timerEventDefinition' ? childrenByName(el.children[b], 'timeDuration')[0] : null;
                var dm = td && /^P(\d+)([DWM])$/.exec((td.textContent || '').trim());
                if (dm) node.duration = { amount: +dm[1], unit: { D: 'days', W: 'weeks', M: 'months' }[dm[2]] };
                else if (td) warnings.push({ element: id, scope: parent, message: t('Duração {value} do evento de fronteira {label} não é suportada (use P5D, P2W ou P1M).', { value: (td.textContent || '').trim(), label: label(node) }) });
                break;
              }
            }
          }
        } else {
          node.kind = 'pass';
          warnings.push({ element: id, scope: parent, message: t('Elemento {type} {label} não é suportado; é tratado como passagem.', { type: ln, label: label(node) }) });
        }
        nodes.push(node);
        if (SUBPROCESS[ln]) walk(el, id);
      }
    }
    processes.forEach(function (p) { walk(p); });
    if (!processes.length) warnings.push({ element: '', message: t('O diagrama não contém nenhum processo.') });
    return assemble(nodes, flows, warnings);
  }

  function fromXml(xml) {
    var doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error(t('XML BPMN inválido.'));
    return fromDocument(doc);
  }

  return { assemble: assemble, scope: scope, fromDocument: fromDocument, fromXml: fromXml };
});
