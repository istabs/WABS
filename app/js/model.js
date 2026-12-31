/* Modelo: entregáveis efetivos (fusão com Data Objects), validação e criação de registos. */
(function (root, factory) {
  var node = typeof require === 'function' && typeof module === 'object';
  var api = factory(node ? require('./util.js') : root.WF.util, node ? require('./i18n.js') : root.WF.i18n, node ? require('./formula.js') : root.WF.formula);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.WF = root.WF || {}).model = api;
})(typeof self !== 'undefined' ? self : globalThis, function (util, i18n, F) {
  var t = i18n.t;

  /*
   * Lista efetiva de entregáveis de uma atividade.
   * cfg        — a configuração do .toml ({inputs: [...]}), ou undefined
   * dataInputs — [{id, name}] dos Data Objects ligados à atividade no diagrama
   * Entregáveis dataObject cujo Data Object já não está ligado são descartados;
   * Data Objects ligados que faltam são acrescentados no fim. O rótulo de uma
   * entrada dataObject é sempre o nome atual do Data Object.
   */
  /* ---- tipos de entrada: text (por omissão), date (AAAA-MM-DD), money (#.##0,00 €), bool (só a caixa) ---- */
  // Os rótulos (índice 1) são getters: traduzidos no momento da leitura, para seguirem a língua atual.
  var INPUT_TYPES = [
    ['text', function () { return t('Texto'); }], ['date', function () { return t('Data'); }], ['today', function () { return t('Data (hoje)'); }], ['money', function () { return t('Dinheiro'); }],
    ['number', function () { return t('Número inteiro'); }], ['real', function () { return t('Número real'); }], ['list', function () { return t('Lista (uma opção)'); }],
    ['checklist', function () { return t('Checklist (várias opções)'); }], ['bool', function () { return t('Label (com caixa de validação)'); }]
  ].map(function (p) { var fn = p[1], a = [p[0], null]; Object.defineProperty(a, 1, { get: fn, enumerable: true }); return a; });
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
  // Inteiro: "1234", "1.234", "-5" -> "1234" / "-5" ('' se vazio, null se inválido)
  function parseInteger(v) {
    var s = String(v == null ? '' : v).replace(/\s/g, '');
    if (!s) return '';
    var neg = s[0] === '-'; if (neg) s = s.slice(1);
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    else if (!/^\d+$/.test(s)) return null;
    s = s.replace(/^0+(?=\d)/, '');
    return neg && s !== '0' ? '-' + s : s;
  }
  // Real: "1.234,5678", "1234,5", "1234.5" -> "1234.5678" (sem zeros à direita; '' se vazio, null se inválido)
  function parseReal(v) {
    var s = String(v == null ? '' : v).replace(/\s/g, '');
    if (!s) return '';
    var neg = s[0] === '-'; if (neg) s = s.slice(1);
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d+(,\d+)?$/.test(s)) s = s.replace(',', '.');
    else if (!/^\d+(\.\d+)?$/.test(s)) return null;
    var p = s.split('.'), ip = p[0].replace(/^0+(?=\d)/, ''), fp = (p[1] || '').replace(/0+$/, '');
    var out = fp ? ip + '.' + fp : ip;
    return neg && out !== '0' ? '-' + out : out;
  }
  // Canónico (inteiro ou real) -> "1.234,5"
  function formatNumber(canon) {
    if (!canon && canon !== 0) return '';
    var neg = String(canon)[0] === '-', p = String(canon).replace('-', '').split('.');
    p[1] = (p[1] || '').replace(/0+$/, ''); // 5.00 -> 5
    return (neg ? '-' : '') + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (p[1] ? ',' + p[1] : '');
  }
  // Valor canónico -> texto para mostrar, conforme o tipo
  function displayValue(type, canon) {
    return type === 'money' ? formatMoney(canon) : type === 'number' || type === 'real' ? formatNumber(canon) : canon || '';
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
    if (type === 'date' || type === 'today') return !v ? '' : validDate(v) ? v : null;
    if (type === 'money') return parseMoney(v);
    if (type === 'number') return parseInteger(v);
    if (type === 'real') return parseReal(v);
    return v;
  }

  function isNumeric(t) { return t === 'number' || t === 'real' || t === 'money'; }
  // limite válido: número finito (ou vazio → sem limite)
  function cleanLimit(v) { if (v === '' || v == null) return null; var n = Number(v); return isFinite(n) ? n : null; }

  function withOptions(o, src) {
    if (isChoice(o.type)) o.options = cleanOptions(src && src.options);
    if ((isNumeric(o.type) || o.type === 'date' || o.type === 'today') && src) {
      var vn = typeof src.variable === 'string' ? src.variable.trim() : '', fm = typeof src.formula === 'string' ? src.formula.trim() : '';
      if (vn) o.variable = vn;
      if (fm) o.formula = fm;
    }
    if (isNumeric(o.type) && src) {
      var lo = cleanLimit(src.min), hi = cleanLimit(src.max);
      if (lo !== null) o.min = lo;
      if (hi !== null) o.max = hi;
    }
    // limites de dinheiro: obrigatórios (por omissão) ou só aviso
    if (src && limitsWarn({ type: o.type, limits: src.limits })) o.limits = 'warn';
    return o;
  }

  // Só o dinheiro pode ter limites que apenas avisam (o valor fora deles é aceite)
  function limitsWarn(inp) { return inp.type === 'money' && inp.limits === 'warn'; }

  // Valor canónico (número/dinheiro) dentro dos limites do entregável? -> mensagem (erro ou aviso) ou ''
  function checkRange(inp, canon) {
    if (!isNumeric(inp.type) || canon === '' || canon == null) return '';
    var v = parseFloat(canon), f = function (n) { return inp.type === 'money' ? formatMoney(n.toFixed(2)) : formatNumber(String(n)); };
    var lo = cleanLimit(inp.min), hi = cleanLimit(inp.max);
    var soft = limitsWarn(inp);
    if (lo !== null && v < lo) return soft ? t('Atenção: valor abaixo do mínimo de {min}.', { min: f(lo) }) : t('O valor tem de ser pelo menos {min}.', { min: f(lo) });
    if (hi !== null && v > hi) return soft ? t('Atenção: valor acima do máximo de {max}.', { max: f(hi) }) : t('O valor tem de ser no máximo {max}.', { max: f(hi) });
    return '';
  }

  function effectiveInputs(cfg, dataInputs) {
    var linked = {};
    (dataInputs || []).forEach(function (d) { linked[d.id] = d; });
    var out = [], seen = {};
    ((cfg && cfg.inputs) || []).forEach(function (i) {
      if (i.dataObject) {
        var d = linked[i.id];
        if (!d) return;
        out.push(withOptions({ id: i.id, label: d.name || '', uri: i.uri || '', link: !!i.link, type: inputType(i.type), required: i.required !== false, dataObject: true }, i));
      } else {
        out.push(withOptions({ id: i.id, label: i.label || '', uri: i.uri || '', link: !!i.link, type: inputType(i.type), required: i.required !== false, dataObject: false }, i));
      }
      seen[i.id] = true;
    });
    (dataInputs || []).forEach(function (d) {
      if (!seen[d.id]) out.push({ id: d.id, label: d.name || '', uri: '', link: false, type: 'bool', required: true, dataObject: true });
    });
    return out;
  }

  /*
   * Avisos de validação do workflow (não bloqueiam a gravação).
   * dataInputsByActivity — {activityId: [{id, name}]}; opcional.
   * graph — grafo BPMN (bpmn-graph), opcional: permite verificar referências de prazos e timers.
   */
  function validateWorkflow(wf, dataInputsByActivity, graph) {
    var warnings = [];
    Object.keys(wf.activities || {}).forEach(function (aid) {
      var a = wf.activities[aid];
      var label = a.name || aid;
      var ids = {};
      (a.inputs || []).forEach(function (i) {
        if (i.variable && !F.validName(i.variable))
          warnings.push({ activity: aid, message: t('Nome de variável inválido «{name}» na atividade «{label}» (use letras, números, _ e hífens entre letras).', { name: i.variable, label: label }) });
        if (i.formula) {
          try { F.parse(i.formula); } catch (e) {
            warnings.push({ activity: aid, message: t('Fórmula do entregável «{name}» da atividade «{label}»: {error}', { name: i.label || i.id, label: label, error: e.message }) });
          }
        }
        if (isNumeric(i.type) && cleanLimit(i.min) !== null && cleanLimit(i.max) !== null && Number(i.min) > Number(i.max))
          warnings.push({ activity: aid, message: t('O entregável «{name}» da atividade «{label}» tem o mínimo maior que o máximo.', { name: i.label || i.id, label: label }) });
        if (ids[i.id]) warnings.push({ activity: aid, message: t('A atividade «{label}» tem entregáveis com o id repetido «{id}».', { label: label, id: i.id }) });
        ids[i.id] = true;
      });
    });
    variableWarnings(wf, warnings);
    deadlineWarnings(wf, graph, warnings);
    return warnings;
  }

  // Variáveis repetidas, referências a variáveis inexistentes e ciclos entre fórmulas (todo o workflow)
  function variableWarnings(wf, warnings) {
    var byName = {}, entries = [];
    Object.keys(wf.activities || {}).forEach(function (aid) {
      var a = wf.activities[aid];
      (a.inputs || []).forEach(function (i) {
        if (!i.variable || !F.validName(i.variable)) { if (i.formula) entries.push({ aid: aid, i: i }); return; }
        if (byName[i.variable]) warnings.push({ activity: aid, message: t('A variável «{name}» está definida em mais de um entregável.', { name: i.variable }) });
        else byName[i.variable] = { aid: aid, i: i };
        entries.push({ aid: aid, i: i });
      });
    });
    var deps = {};
    entries.forEach(function (e) {
      if (!e.i.formula) return;
      var p; try { p = F.parse(e.i.formula); } catch (x) { return; }
      var key = e.i.variable || '';
      p.vars.forEach(function (v) {
        if (!byName[v]) warnings.push({ activity: e.aid, message: t('A fórmula de «{name}» usa a variável «{v}», que não existe.', { name: e.i.label || e.i.id, v: v }) });
      });
      if (key) deps[key] = p.vars.filter(function (v) { return byName[v]; });
    });
    var state = {};
    function visit(n, path) {
      if (state[n] === 2) return;
      if (state[n] === 1) { warnings.push({ activity: byName[n].aid, message: t('Ciclo entre fórmulas: {path}', { path: path.concat(n).join(' → ') }) }); return; }
      state[n] = 1;
      (deps[n] || []).forEach(function (m) { visit(m, path.concat(n)); });
      state[n] = 2;
    }
    Object.keys(deps).forEach(function (n) { visit(n, []); });
  }

  // Entregáveis efetivos na forma gravada no .toml (Data Objects sem rótulo: vem do diagrama)
  function storedInputs(cfg, dataInputs) {
    return effectiveInputs(cfg, dataInputs).map(function (i) {
      return withOptions(i.dataObject ? { id: i.id, label: '', uri: i.uri, link: i.link, type: i.type, required: i.required, dataObject: true }
                                      : { id: i.id, label: i.label, uri: i.uri, link: i.link, type: i.type, required: i.required, dataObject: false }, i);
    });
  }

  /*
   * Reconstrói a secção activities ao gravar, a partir das atividades do diagrama
   * (nodes: [{id, name, dataInputs}] por ordem do documento). Apaga configurações de
   * atividades que já não existem, atualiza nomes e fixa os entregáveis de Data Objects.
   */
  function rebuildActivities(acts, nodes) {
    var out = {};
    (nodes || []).forEach(function (n) {
      var cfg = (acts || {})[n.id];
      if (!cfg && !(n.dataInputs || []).length) return;
      var a = { name: n.name || '' };
      if (cfg && cfg.follow) a.follow = true;
      if (cfg && cfg.calls) a.calls = cfg.calls;
      if (cfg && cfg.deadline) a.deadline = Object.assign({}, cfg.deadline);
      if (cfg && cfg.departments && cfg.departments.length) a.departments = cfg.departments.slice();
      if (cfg && cfg.assignees && cfg.assignees.length) a.assignees = cfg.assignees.slice();
      a.inputs = storedInputs(cfg, n.dataInputs);
      out[n.id] = a;
    });
    return out;
  }

  // Mantém só os vencimentos de timers de fronteira que ainda existem no grafo (ordem do diagrama)
  function rebuildTimers(timers, graph) {
    var out = {};
    Object.keys((graph && graph.nodes) || {}).forEach(function (id) {
      var n = graph.nodes[id];
      if (n.kind === 'boundary' && n.trigger === 'timer' && timers && timers[id]) out[id] = Object.assign({}, timers[id]);
    });
    return out;
  }

  /* ---- prazos ---- */
  var DAYS = { days: 1, weeks: 7, months: 30 };   // meses aproximados, só para comparar durações em avisos
  function approxDays(n, unit) { return n * (DAYS[unit] || 1); }

  // Avisos dos prazos e dos vencimentos de timers. graph (opcional): grafo BPMN, para verificar referências.
  function deadlineWarnings(wf, graph, warnings) {
    var acts = wf.activities || {}, nodes = graph && graph.nodes;
    function nm(aid) { return (acts[aid] && acts[aid].name) || (nodes && nodes[aid] && nodes[aid].name) || aid; }
    var deps = {}, dates = {}, seen = {};
    // variáveis de entregáveis do tipo data (vale a primeira definição, como nas fórmulas)
    Object.keys(nodes || acts).forEach(function (aid) {
      if (nodes && nodes[aid].kind !== 'activity') return;
      effectiveInputs(acts[aid], nodes && nodes[aid].dataInputs).forEach(function (i) {
        if (!i.variable || seen[i.variable]) return;
        seen[i.variable] = true;
        if (i.type === 'date' || i.type === 'today') dates[i.variable] = true;
      });
    });
    Object.keys(acts).forEach(function (aid) {
      var d = acts[aid].deadline;
      if (!d) return;
      var byDate = String(d.after || '').charAt(0) === '$';
      if (byDate) {
        if (!dates[d.after.slice(1)])
          warnings.push({ activity: aid, message: t('O prazo da atividade «{label}» usa «{ref}», que não é a variável de uma data.', { label: nm(aid), ref: d.after }) });
      } else if (d.after) {
        if (nodes && (!nodes[d.after] || nodes[d.after].kind !== 'activity'))
          warnings.push({ activity: aid, message: t('O prazo da atividade «{label}» refere uma atividade que não existe.', { label: nm(aid) }) });
        else {
          deps[aid] = d.after;
          if (d.basis !== 'actual' && !(acts[d.after] && acts[d.after].deadline))
            warnings.push({ activity: aid, message: t('O prazo da atividade «{label}» conta a partir da data prevista de «{ref}», que não tem prazo.', { label: nm(aid), ref: nm(d.after) }) });
        }
      }
      if (!byDate && !d.before && d.warn > 0 && approxDays(d.warn, d.warnUnit) > approxDays(d.amount, d.unit))
        warnings.push({ activity: aid, message: t('A antecedência de aviso da atividade «{label}» é maior que o prazo.', { label: nm(aid) }) });
    });
    var state = {};
    function visit(n, path) {
      if (state[n] === 2) return;
      if (state[n] === 1) { warnings.push({ activity: n, message: t('Ciclo entre prazos: {path}', { path: path.concat(n).map(nm).join(' → ') }) }); return; }
      state[n] = 1;
      if (deps[n] && acts[deps[n]] && acts[deps[n]].deadline) visit(deps[n], path.concat(n));
      state[n] = 2;
    }
    Object.keys(deps).forEach(function (n) { visit(n, []); });
    Object.keys(wf.timers || {}).forEach(function (id) {
      var tm = wf.timers[id], b = nodes && nodes[id];
      if (nodes && !b) return;
      var owner = b && b.attachedTo, label = (b && b.name) || id;
      if (tm.fraction) {
        if (!/^\d+\/\d+$/.test(tm.fraction) || +tm.fraction.split('/')[0] < 1 || +tm.fraction.split('/')[0] > +tm.fraction.split('/')[1])
          warnings.push({ activity: owner || id, message: t('A fração do evento «{label}» é inválida (use n/d, ex.: 1/3).', { label: label }) });
        else if (owner && !(acts[owner] && acts[owner].deadline))
          warnings.push({ activity: owner, message: t('O evento «{label}» usa uma fração do prazo, mas a atividade «{activity}» não tem prazo.', { label: label, activity: nm(owner) }) });
      }
    });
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
    var inst = {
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
    if (opts.description) inst.description = opts.description;
    if (opts.calledBy) inst.calledBy = { workflow: opts.calledBy.workflow, instance: opts.calledBy.instance, activity: opts.calledBy.activity };
    return inst;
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
    checkRange: checkRange,
    cleanOptions: cleanOptions,
    formatMoney: formatMoney,
    limitsWarn: limitsWarn,
    formatNumber: formatNumber,
    displayValue: displayValue,
    effectiveInputs: effectiveInputs,
    storedInputs: storedInputs,
    rebuildActivities: rebuildActivities,
    rebuildTimers: rebuildTimers,
    validateWorkflow: validateWorkflow,
    uniqueId: uniqueId,
    newWorkflow: newWorkflow,
    newInstance: newInstance,
    minimalBpmn: minimalBpmn
  };
});
