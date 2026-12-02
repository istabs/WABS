/*
 * XML BPMN -> grafo simples.
 *   { nodes: { [id]: { id, kind, type, name, incoming:[flowId], outgoing:[flowId], dataInputs:[{id,name}] } },
 *     flows: { [id]: { id, source, target, name } },
 *     warnings: [ { element, message } ] }
 * kind: activity | start | end | xor | and | pass | boundary
 * boundary: { attachedTo, interrupting, trigger } — nunca é alcançado pelo fluxo; é disparado manualmente na instância
 *
 * fromXml usa DOMParser (browser). assemble() é puro e serve também os testes em Node.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.WF = root.WF || {}).bpmnGraph = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {

  var ACTIVITY = {
    task: 1, userTask: 1, manualTask: 1, serviceTask: 1, sendTask: 1, receiveTask: 1,
    scriptTask: 1, businessRuleTask: 1, subProcess: 1, callActivity: 1,
    adHocSubProcess: 1, transaction: 1
  };
  var SUBPROCESS = { subProcess: 1, adHocSubProcess: 1, transaction: 1 };
  var OTHER = {
    startEvent: 'start', endEvent: 'end',
    exclusiveGateway: 'xor', parallelGateway: 'and',
    inclusiveGateway: 'xor', eventBasedGateway: 'xor', complexGateway: 'xor',
    intermediateCatchEvent: 'pass', intermediateThrowEvent: 'pass', boundaryEvent: 'boundary'
  };
  var UNSUPPORTED_GATEWAY = { inclusiveGateway: 'inclusivo', eventBasedGateway: 'baseado em eventos', complexGateway: 'complexo' };
  // Filhos de <process> que não são nós de fluxo
  var IGNORE = {
    sequenceFlow: 1, laneSet: 1, dataObject: 1, dataObjectReference: 1, dataStoreReference: 1,
    textAnnotation: 1, association: 1, group: 1, documentation: 1, extensionElements: 1,
    property: 1, ioSpecification: 1, auditing: 1, monitoring: 1, category: 1
  };

  function label(n) { return n.name ? '«' + n.name + '»' : n.id; }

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
      if (n.kind === 'boundary') { nodes[n.id].attachedTo = n.attachedTo || ''; nodes[n.id].interrupting = n.interrupting !== false; nodes[n.id].trigger = n.trigger || ''; }
    });
    flowList.forEach(function (f) {
      if (!nodes[f.source] || !nodes[f.target]) {
        warnings.push({ element: f.id, message: 'Fluxo ' + f.id + ' liga elementos inexistentes ou não suportados; ignorado.' });
        return;
      }
      flows[f.id] = { id: f.id, source: f.source, target: f.target, name: f.name || '' };
      nodes[f.source].outgoing.push(f.id);
      nodes[f.target].incoming.push(f.id);
    });
    var hasStart = Object.keys(nodes).some(function (id) { return nodes[id].kind === 'start'; });
    Object.keys(nodes).forEach(function (id) {
      var n = nodes[id];
      if (n.kind === 'boundary' && !(nodes[n.attachedTo] && nodes[n.attachedTo].kind === 'activity')) {
        warnings.push({ element: id, message: 'O evento de fronteira ' + (n.name ? '«' + n.name + '»' : id) + ' não está ligado a uma atividade; é ignorado.' });
      }
    });
    if (!hasStart) warnings.push({ element: '', message: 'O diagrama não tem evento de início.' });
    return { nodes: nodes, flows: flows, warnings: warnings };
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
    processes.forEach(function (p) {
      for (var k = 0; k < p.children.length; k++) {
        var el = p.children[k];
        var ln = el.localName, id = el.getAttribute('id'), name = el.getAttribute('name') || '';
        if (ln === 'sequenceFlow') {
          flows.push({ id: id, source: el.getAttribute('sourceRef'), target: el.getAttribute('targetRef'), name: name });
          continue;
        }
        if (IGNORE[ln] || !id) continue;
        var node = { id: id, type: ln, name: name, dataInputs: [] };
        if (ACTIVITY[ln]) {
          node.kind = 'activity';
          var seen = {};
          childrenByName(el, 'dataInputAssociation').forEach(function (a) {
            childrenByName(a, 'sourceRef').forEach(function (s) {
              var ref = (s.textContent || '').trim();
              if (ref in refNames && !seen[ref]) { seen[ref] = true; node.dataInputs.push({ id: ref, name: refNames[ref] }); }
            });
          });
          if (SUBPROCESS[ln]) {
            var inner = false;
            for (var c = 0; c < el.children.length; c++) {
              var cl = el.children[c].localName;
              if (ACTIVITY[cl] || OTHER[cl] || cl === 'sequenceFlow') { inner = true; break; }
            }
            if (inner) warnings.push({ element: id, message: 'O interior do sub-processo ' + label(node) + ' é ignorado; conta como uma só atividade.' });
          }
        } else if (OTHER[ln]) {
          node.kind = OTHER[ln];
          if (UNSUPPORTED_GATEWAY[ln]) warnings.push({ element: id, message: 'Gateway ' + UNSUPPORTED_GATEWAY[ln] + ' ' + label(node) + ' não é suportado; é tratado como exclusivo.' });
          if (ln === 'boundaryEvent') {
            node.attachedTo = el.getAttribute('attachedToRef') || '';
            node.interrupting = el.getAttribute('cancelActivity') !== 'false';
            for (var b = 0; b < el.children.length; b++) {
              var bl = el.children[b].localName;
              if (/EventDefinition$/.test(bl)) { node.trigger = bl.replace(/EventDefinition$/, ''); break; }
            }
          }
        } else {
          node.kind = 'pass';
          warnings.push({ element: id, message: 'Elemento ' + ln + ' ' + label(node) + ' não é suportado; é tratado como passagem.' });
        }
        nodes.push(node);
      }
    });
    if (!processes.length) warnings.push({ element: '', message: 'O diagrama não contém nenhum processo.' });
    return assemble(nodes, flows, warnings);
  }

  function fromXml(xml) {
    var doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('XML BPMN inválido.');
    return fromDocument(doc);
  }

  return { assemble: assemble, fromDocument: fromDocument, fromXml: fromXml };
});
