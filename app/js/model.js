/* Modelo: entradas efetivas (fusão com Data Objects), validação e criação de registos. */
(function (root, factory) {
  var api = factory(typeof require === 'function' && typeof module === 'object' ? require('./util.js') : root.WF.util);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.WF = root.WF || {}).model = api;
})(typeof self !== 'undefined' ? self : globalThis, function (util) {

  /*
   * Lista efetiva de entradas de uma atividade.
   * cfg        — a configuração do .toml ({inputs: [...]}), ou undefined
   * dataInputs — [{id, name}] dos Data Objects ligados à atividade no diagrama
   * Entradas dataObject cujo Data Object já não está ligado são descartadas;
   * Data Objects ligados que faltam são acrescentados no fim. O rótulo de uma
   * entrada dataObject é sempre o nome atual do Data Object.
   */
  /* ---- tipos de entrada: text (por omissão), date (AAAA-MM-DD), money (#.##0,00 €), bool (só a caixa) ---- */
  var INPUT_TYPES = [['text', 'Texto'], ['date', 'Data'], ['money', 'Dinheiro'], ['number', 'Número'], ['list', 'Lista (uma opção)'], ['checklist', 'Checklist (várias opções)'], ['bool', 'Label (com caixa de validação)']];
  function inputType(t) { if (t === 'label') t = 'bool'; return INPUT_TYPES.some(function (x) { return x[0] === t; }) ? t : 'text'; }

  // Aceita "1.234,50", "1234,5", "1234.50", "€ 12", "12 €"; devolve forma canónica "1234.50" ('' se vazio) ou null se inválido
  function parseMoney(v) {
    var t = String(v == null ? '' : v).replace(/[€\s]/g, '');
    if (!t) return '';
    var neg = t[0] === '-'; if (neg) t = t.slice(1);
    if (/^\d{1,3}(\.\d{3})*(,\d{1,2})?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^\d+(,\d{1,2})?$/.test(t)) t = t.replace(',', '.');
    else if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
    var p = t.split('.'), out = p[0].replace(/^0+(?=\d)/, '') + '.' + ((p[1] || '') + '00').slice(0, 2);
    return (neg && out !== '0.00' ? '-' : '') + out;
  }
  function formatMoney(canon, plain) {
    if (!canon) return '';
    var neg = canon[0] === '-', p = canon.replace('-', '').split('.');
    return (neg ? '-' : '') + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + (p[1] || '00') + (plain ? '' : ' €');
  }
  function validDate(v) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    var d = new Date(v + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === v;
  }
  // -> valor canónico, ou null se inválido para o tipo
  function isChoice(t) { return t === 'list' || t === 'checklist'; }
  // opções: array de strings sem vazias nem repetidas
  function cleanOptions(o) {
    var seen = {};
    return (Array.isArray(o) ? o : []).map(function (x) { return String(x).trim(); })
      .filter(function (x) { if (!x || seen[x]) return false; seen[x] = true; return true; });
  }
  function normalizeValue(type, v, options) {
    v = String(v == null ? '' : v).trim();
    if (type === 'list') return !v ? '' : (options || []).indexOf(v) >= 0 ? v : null;
    if (type === 'date') return !v ? '' : validDate(v) ? v : null;
    if (type === 'money' || type === 'number') return parseMoney(v);
    return v;
  }

  function withOptions(o, src) {
    if (isChoice(o.type)) o.options = cleanOptions(src && src.options);
    return o;
  }

  function effectiveInputs(cfg, dataInputs) {
    var linked = {};
    (dataInputs || []).forEach(function (d) { linked[d.id] = d; });
    var out = [], seen = {};
    ((cfg && cfg.inputs) || []).forEach(function (i) {
      if (i.dataObject) {
        var d = linked[i.id];
        if (!d) return;
        out.push(withOptions({ id: i.id, label: d.name || '', uri: i.uri || '', link: !!i.link, type: inputType(i.type), dataObject: true }, i));
      } else {
        out.push(withOptions({ id: i.id, label: i.label || '', uri: i.uri || '', link: !!i.link, type: inputType(i.type), dataObject: false }, i));
      }
      seen[i.id] = true;
    });
    (dataInputs || []).forEach(function (d) {
      if (!seen[d.id]) out.push({ id: d.id, label: d.name || '', uri: '', link: false, type: 'text', dataObject: true });
    });
    return out;
  }

  /*
   * Avisos de validação do workflow (não bloqueiam a gravação).
   * dataInputsByActivity — {activityId: [{id, name}]}; opcional.
   */
  function validateWorkflow(wf, dataInputsByActivity) {
    var warnings = [];
    Object.keys(wf.activities || {}).forEach(function (aid) {
      var a = wf.activities[aid];
      var label = a.name || aid;
      var n = effectiveInputs(a, (dataInputsByActivity || {})[aid]).length;
      if (a.rule === 'any' && n === 0) {
        warnings.push({ activity: aid, message: 'A atividade «' + label + '» exige pelo menos uma entrada marcada, mas não tem entradas.' });
      }
      if (a.rule === 'min' && a.min > n) {
        warnings.push({ activity: aid, message: 'A atividade «' + label + '» exige ' + a.min + ' entradas marcadas, mas só tem ' + n + '.' });
      }
      var ids = {};
      (a.inputs || []).forEach(function (i) {
        if (ids[i.id]) warnings.push({ activity: aid, message: 'A atividade «' + label + '» tem entradas com o id repetido «' + i.id + '».' });
        ids[i.id] = true;
      });
    });
    return warnings;
  }

  // Entradas efetivas na forma gravada no .toml (Data Objects sem rótulo: vem do diagrama)
  function storedInputs(cfg, dataInputs) {
    return effectiveInputs(cfg, dataInputs).map(function (i) {
      return withOptions(i.dataObject ? { id: i.id, label: '', uri: i.uri, link: i.link, type: i.type, dataObject: true }
                                      : { id: i.id, label: i.label, uri: i.uri, link: i.link, type: i.type, dataObject: false }, i);
    });
  }

  /*
   * Reconstrói a secção activities ao gravar, a partir das atividades do diagrama
   * (nodes: [{id, name, dataInputs}] por ordem do documento). Apaga configurações de
   * atividades que já não existem, atualiza nomes e fixa as entradas de Data Objects.
   */
  function rebuildActivities(acts, nodes) {
    var out = {};
    (nodes || []).forEach(function (n) {
      var cfg = (acts || {})[n.id];
      if (!cfg && !(n.dataInputs || []).length) return;
      var a = { name: n.name || '', rule: cfg ? cfg.rule : 'none' };
      if (a.rule === 'min') a.min = Math.max(1, parseInt(cfg.min, 10) || 1);
      a.inputs = storedInputs(cfg, n.dataInputs);
      out[n.id] = a;
    });
    return out;
  }

  // id = base, base-2, base-3… até não existir em `existing`
  function uniqueId(base, existing) {
    var taken = {};
    (existing || []).forEach(function (e) { taken[e] = true; });
    if (!taken[base]) return base;
    var n = 2;
    while (taken[base + '-' + n]) n++;
    return base + '-' + n;
  }

  function newWorkflow(opts) {
    return {
      schema: 1,
      id: opts.id,
      name: opts.name || opts.id,
      description: opts.description || '',
      updated: opts.now || util.nowIso(),
      notes: '',
      activities: {}
    };
  }

  // id da instância: <data>-<slug do título>, com sufixo se já existir
  function newInstance(opts) {
    var now = opts.now || util.nowIso();
    var base = now.slice(0, 10) + '-' + (util.slug(opts.title) || 'instancia');
    var id = uniqueId(base, opts.existingIds);
    return {
      schema: 1,
      id: id,
      workflow: opts.workflow,
      title: opts.title,
      created: now,
      updated: now,
      cancelled: false,
      notes: '',
      gateways: {},
      activities: {},
      log: [{ at: now, event: 'create', element: '', note: '' }]
    };
  }

  // Diagrama BPMN mínimo (só um evento de início) para workflows novos
  function minimalBpmn(id) {
    var pid = 'Process_' + (util.slug(id).replace(/-/g, '_') || 'wf');
    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" ' +
      'xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" ' +
      'xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" ' +
      'id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">\n' +
      '  <bpmn:process id="' + pid + '" isExecutable="false">\n' +
      '    <bpmn:startEvent id="StartEvent_1" name="Início" />\n' +
      '  </bpmn:process>\n' +
      '  <bpmndi:BPMNDiagram id="BPMNDiagram_1">\n' +
      '    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="' + pid + '">\n' +
      '      <bpmndi:BPMNShape id="StartEvent_1_di" bpmnElement="StartEvent_1">\n' +
      '        <dc:Bounds x="152" y="102" width="36" height="36" />\n' +
      '      </bpmndi:BPMNShape>\n' +
      '    </bpmndi:BPMNPlane>\n' +
      '  </bpmndi:BPMNDiagram>\n' +
      '</bpmn:definitions>\n';
  }

  return {
    INPUT_TYPES: INPUT_TYPES,
    normalizeValue: normalizeValue,
    cleanOptions: cleanOptions,
    formatMoney: formatMoney,
    effectiveInputs: effectiveInputs,
    storedInputs: storedInputs,
    rebuildActivities: rebuildActivities,
    validateWorkflow: validateWorkflow,
    uniqueId: uniqueId,
    newWorkflow: newWorkflow,
    newInstance: newInstance,
    minimalBpmn: minimalBpmn
  };
});
