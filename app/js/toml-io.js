/*
 * Leitura (smol-toml) e escrita (serializador próprio) de workflows e instâncias.
 * Os parse* devolvem objetos normalizados (campos por defeito preenchidos);
 * os serialize* emitem sempre a mesma disposição canónica.
 */
(function (root, factory) {
  var api = factory(typeof require === 'function' && typeof module === 'object' ? require('./i18n.js') : root.WF.i18n);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.WF = root.WF || {}).tomlIo = api;
})(typeof self !== 'undefined' ? self : globalThis, function (i18n) {
  var t = i18n.t;

  var T = (typeof TOML !== 'undefined') ? TOML : require('../../vendor/smol-toml/smol-toml.js');

  var ISO_Z = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;

  /* ------------------------------ leitura ------------------------------ */

  function dateStr(v) {
    if (v == null) return '';
    // TomlDate sobrepõe toISOString (devolve o texto original): normalizar pelo instante.
    if (v instanceof Date) return new Date(v.getTime()).toISOString().replace(/\.\d{3}Z$/, 'Z');
    return String(v);
  }
  function str(v) { return v == null ? '' : String(v); }
  // Um bloco """\n…\n""" guarda o texto com um '\n' final a mais: retira-o.
  function notesStr(v) { return str(v).replace(/\n$/, ''); }
  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date); }
  function obj(v) { return isObj(v) ? v : {}; }

  var JOURNAL_TEXT_MAX = 300;

  function checkSchema(raw, what) {
    var s = raw.schema == null ? 1 : raw.schema;
    if (s !== 1) throw new Error(what === 'workflow' ? t('workflow: versão de esquema não suportada ({s})', { s: s }) : t('instância: versão de esquema não suportada ({s})', { s: s }));
  }
  function required(raw, key, what) {
    if (typeof raw[key] !== 'string' || !raw[key])
      throw new Error(what === 'workflow' ? t('workflow: campo obrigatório em falta: {key}', { key: key }) : t('instância: campo obrigatório em falta: {key}', { key: key }));
    if (key === 'id' || key === 'workflow') checkName(raw[key], key);
    return raw[key];
  }
  // id de workflow/instância é usado em caminhos de ficheiro: sem separadores, '.', '..' nem controlo
  function isName(v) {
    return typeof v === 'string' && v !== '' && v[0] !== '.' && !/[\/\\\u0000-\u001f]/.test(v);
  }
  function checkName(v, key) {
    if (!isName(v))
      throw new Error(t('Valor inválido em «{key}»: não pode conter / \\ nem começar por ponto.', { key: key }));
  }

  // Ligação a uma instância de outro workflow (atividade de chamada): {workflow, instance}; null se inválida
  function parseLink(v) {
    v = obj(v);
    return isName(v.workflow) && isName(v.instance) ? { workflow: v.workflow, instance: v.instance } : null;
  }

  var UNITS = ['days', 'weeks', 'months'];
  function unitOf(v, def) { v = str(v); return UNITS.indexOf(v) >= 0 ? v : def; }
  // Quantidade: número ≥ 0 ou texto numérico ('5'); frações arredondadas à unidade, para não se perder ao regravar
  function count(v) {
    if (typeof v === 'string' && /^\s*\d+(\.\d+)?\s*$/.test(v)) v = Number(v);
    return typeof v === 'number' && isFinite(v) && v >= 0 ? Math.round(v) : null;
  }

  // Prazo de uma atividade; null se for inválido (sem quantidade)
  function parseDeadline(v) {
    v = obj(v);
    var amount = count(v.amount);
    if (amount === null) return null;
    var warn = count(v.warn);
    var out = { amount: amount, unit: unitOf(v.unit, 'days'), after: str(v.after), basis: str(v.basis) === 'actual' ? 'actual' : 'planned',
      warn: warn || 0, warnUnit: unitOf(v.warn_unit, 'days') };
    if (v.before === true) out.before = true;
    return out;
  }
  // Vencimento de um timer de fronteira: {fraction:'n/d'} ou {amount, unit}; null se inválido
  function parseTimer(v) {
    v = obj(v);
    if (v.fraction !== undefined) {
      var m = /^(\d+)\/(\d+)$/.exec(str(v.fraction).trim());
      return m && +m[1] > 0 && +m[1] <= +m[2] ? { fraction: +m[1] + '/' + +m[2] } : null;
    }
    var amount = count(v.amount);
    return amount === null ? null : { amount: amount, unit: unitOf(v.unit, 'days') };
  }

  // Pasta do workflow: "Vendas/Clientes" -> ['Vendas','Clientes'] (mesmas regras das pastas das instâncias)
  function pathOf(v) {
    var parts = Array.isArray(v) ? v : String(v == null ? '' : v).split(/[\/\\>]/);
    return parts.map(function (p) { return String(p).replace(/[:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().replace(/^\.+/, ''); }).filter(Boolean);
  }

  function parseWorkflow(text) {
    var raw = T.parse(text);
    checkSchema(raw, 'workflow');
    var wf = {
      schema: 1,
      id: required(raw, 'id', 'workflow'),
      name: str(raw.name),
      description: str(raw.description),
      updated: dateStr(raw.updated),
      notes: notesStr(raw.notes),
      activities: {}
    };
    var path = pathOf(str(raw.path));   // hierarquia de pastas do workflow (só organiza a lista)
    if (path.length) wf.path = path;
    var acts = obj(raw.activities);
    Object.keys(acts).forEach(function (aid) {
      var a = obj(acts[aid]);
      // Formato antigo: `rule` por atividade. all → todos obrigatórios; none/any/min → nenhum
      // (any/min não se exprimem com obrigatoriedade por entregável).
      var legacyReq = a.rule == null ? null : String(a.rule) === 'all';
      var act = { name: str(a.name), inputs: [] };
      (Array.isArray(a.inputs) ? a.inputs : []).forEach(function (i) {
        i = obj(i);
        if (typeof i.id !== 'string' || !i.id) throw new Error(t('atividade {aid}: entregável sem id', { aid: aid }));
        var isDo = i.dataObject === true;
        var ty = str(i.type); if (ty === 'label') ty = 'bool'; // 'label' = antigo nome de 'bool'
        act.inputs.push({ id: i.id, label: isDo ? '' : str(i.label), uri: str(i.uri),
          link: i.link === true || (i.link === undefined && !!str(i.uri)),
          type: ['text', 'date', 'today', 'money', 'number', 'real', 'list', 'checklist', 'bool'].indexOf(ty) >= 0 ? ty : 'text',
          required: typeof i.required === 'boolean' ? i.required : legacyReq == null ? true : legacyReq, dataObject: isDo });
        var last = act.inputs[act.inputs.length - 1];
        if (last.type === 'number' || last.type === 'real' || last.type === 'money' || last.type === 'date' || last.type === 'today') {
          if (str(i['var'])) last.variable = str(i['var']);
          if (str(i.formula)) last.formula = str(i.formula);
        }
        if (last.type === 'number' || last.type === 'real' || last.type === 'money') {
          ['min', 'max'].forEach(function (k) { if (typeof i[k] === 'number' && isFinite(i[k])) last[k] = i[k]; });
        }
        if (last.type === 'money' && i.limits === 'warn') last.limits = 'warn';
        if (last.type === 'list' || last.type === 'checklist') last.options = (Array.isArray(i.options) ? i.options : []).map(str).filter(Boolean);
      });
      if (a.follow === true) act.follow = true;   // sub-processo: seguir o interior
      if (isName(a.calls)) act.calls = a.calls;    // atividade de chamada: id do workflow chamado
      var dl = a.deadline === undefined ? null : parseDeadline(a.deadline);
      if (dl) act.deadline = dl;
      var deps = idList(a.departments);
      if (deps && deps.length) act.departments = deps;
      var asg = idList(a.assignees);   // responsáveis habituais (ids de users.toml)
      if (asg && asg.length) act.assignees = asg;
      wf.activities[aid] = act;
    });
    var tms = obj(raw.timers), tk = Object.keys(tms);
    tk.forEach(function (id) {
      var tm = parseTimer(tms[id]);
      if (tm) (wf.timers = wf.timers || {})[id] = tm;
    });
    return wf;
  }

  // Passagens anteriores de um ciclo, como estavam no momento do retrabalho. Entradas sem data, gateway ou fluxo são ignoradas.
  function parsePass(raw) {
    var p = obj(raw), out = { at: dateStr(p.at), gateway: str(p.gateway), flow: str(p.flow), activities: {}, gateways: {}, boundaries: {} };
    if (!out.at || !out.gateway || !out.flow) return null;
    if (p.at_day_only === true) out.atDayOnly = true;
    var acts = obj(p.activities);
    Object.keys(acts).forEach(function (id) {
      var a = obj(acts[id]), x = { started: dateStr(a.started), done: dateStr(a.done) };
      if (x.started && a.started_day_only === true) x.startedDayOnly = true;
      if (x.done && a.done_day_only === true) x.doneDayOnly = true;
      if (a.forced === true) x.forced = true;
      if (a.skipped === true) x.skipped = true;
      if (x.done && a.auto === true) x.auto = true;
      if (x.started || x.done) out.activities[id] = x;
    });
    var gws = obj(p.gateways);
    Object.keys(gws).forEach(function (id) {
      var g = obj(gws[id]);
      if (!str(g.flow)) return;
      var x = out.gateways[id] = { flow: str(g.flow), at: dateStr(g.at) };
      if (x.at && g.day_only === true) x.dayOnly = true;
    });
    var bds = obj(p.boundaries), bdo = obj(p.boundary_day_only);
    Object.keys(bds).forEach(function (id) {
      var at = dateStr(bds[id]);
      if (!at) return;
      out.boundaries[id] = at;
      if (bdo[id] === true) (out.boundaryDayOnly = out.boundaryDayOnly || {})[id] = true;
    });
    return out;
  }

  // Entradas do diário de uma atividade: sem id (ou repetido) ou sem texto, a entrada ignora-se
  function parseJournal(list) {
    var seen = Object.create(null);
    return (Array.isArray(list) ? list : []).map(function (raw) {
      var e = obj(raw), text = Array.from(str(e.text)).slice(0, JOURNAL_TEXT_MAX).join('');
      var id = str(e.id);
      if (!id || !text || seen[id]) return null;
      seen[id] = true;
      var entry = { id: id, at: dateStr(e.at), by: str(e.by), byName: str(e.by_name), text: text, body: notesStr(e.body) };
      if (entry.at && e.at_day_only === true) entry.atDayOnly = true;
      return entry;
    }).filter(Boolean);
  }

  function parseInstance(text) {
    var raw = T.parse(text);
    checkSchema(raw, 'instância');
    var inst = {
      schema: 1,
      id: required(raw, 'id', 'instância'),
      workflow: required(raw, 'workflow', 'instância'),
      title: str(raw.title),
      created: dateStr(raw.created),
      updated: dateStr(raw.updated),
      cancelled: raw.cancelled === true,
      notes: notesStr(raw.notes),
      gateways: {},
      activities: {},
      log: []
    };
    if (raw.created_day_only === true && inst.created) inst.createdDayOnly = true;
    if (str(raw.description)) inst.description = str(raw.description);
    // instância criada por uma atividade de chamada de outra: {workflow, instance, activity}
    var by = parseLink(raw.called_by);
    if (by && str(obj(raw.called_by).activity)) { by.activity = str(raw.called_by.activity); inst.calledBy = by; }
    var bds = obj(raw.boundaries);
    if (Object.keys(bds).length) {
      inst.boundaries = {};
      Object.keys(bds).forEach(function (b) { inst.boundaries[b] = dateStr(bds[b]); });
      var bdo = obj(raw.boundary_day_only);
      var days = Object.keys(bdo).filter(function (b) { return bdo[b] === true && inst.boundaries[b]; });
      if (days.length) {
        inst.boundaryDayOnly = {};
        days.forEach(function (b) { inst.boundaryDayOnly[b] = true; });
      }
    }
    var passes = (Array.isArray(raw.passes) ? raw.passes : []).map(parsePass).filter(Boolean);
    if (passes.length) inst.passes = passes;
    // datas de eventos de fim indicadas à mão
    var eds = obj(raw.end_dates);
    if (Object.keys(eds).length) {
      inst.endDates = {};
      Object.keys(eds).forEach(function (k) { inst.endDates[k] = dateStr(eds[k]); });
      var edo = obj(raw.end_day_only);
      var endDays = Object.keys(edo).filter(function (k) { return edo[k] === true && inst.endDates[k]; });
      if (endDays.length) {
        inst.endDayOnly = {};
        endDays.forEach(function (k) { inst.endDayOnly[k] = true; });
      }
    }
    var gds = obj(raw.gateway_dates);
    if (Object.keys(gds).length) {
      inst.gatewayDates = {};
      Object.keys(gds).forEach(function (g) { inst.gatewayDates[g] = dateStr(gds[g]); });
      var gdo = obj(raw.gateway_day_only);
      var onlyDay = Object.keys(gdo).filter(function (g) { return gdo[g] === true && inst.gatewayDates[g]; });
      if (onlyDay.length) {
        inst.gatewayDayOnly = {};
        onlyDay.forEach(function (g) { inst.gatewayDayOnly[g] = true; });
      }
    }
    var gws = obj(raw.gateways);
    Object.keys(gws).forEach(function (g) { inst.gateways[g] = str(gws[g]); });
    var acts = obj(raw.activities);
    Object.keys(acts).forEach(function (aid) {
      var a = obj(acts[aid]);
      var act = {
        done: dateStr(a.done),
        forced: a.forced === true,
        skipped: a.skipped === true,
        checks: {}
      };
      if (a.started !== undefined && dateStr(a.started)) act.started = dateStr(a.started);
      if (act.started && a.started_day_only === true) act.startedDayOnly = true;
      if (act.done && a.done_day_only === true) act.doneDayOnly = true;
      if (!act.done && a.reopened_done !== undefined && dateStr(a.reopened_done)) {
        act.reopenedDone = dateStr(a.reopened_done);
        act.reopenedChecks = str(a.reopened_checks);
        if (a.reopened_day_only === true) act.reopenedDayOnly = true;
      }
      var asg = idList(a.assignees);   // ausente = herda do workflow; [] = ninguém
      if (asg) act.assignees = asg;
      var called = parseLink(a.called);
      if (called) act.called = called;
      var past = (Array.isArray(a.called_past) ? a.called_past : []).map(parseLink).filter(Boolean);
      if (past.length) act.calledPast = past;
      var checks = obj(a.checks);
      Object.keys(checks).forEach(function (cid) {
        var c = obj(checks[cid]);
        act.checks[cid] = { checked: c.checked === true, at: dateStr(c.at), uri: str(c.uri), note: str(c.note), value: str(c.value) };
        if (Array.isArray(c.values)) act.checks[cid].values = c.values.map(str);
      });
      var journal = parseJournal(a.journal);
      if (journal.length) act.journal = journal;
      inst.activities[aid] = act;
    });
    (Array.isArray(raw.log) ? raw.log : []).forEach(function (e) {
      e = obj(e);
      inst.log.push({ at: dateStr(e.at), event: str(e.event), element: str(e.element), note: str(e.note) });
    });
    return inst;
  }

  // Lista de ids sem vazios nem repetidos; null se não for uma lista
  function idList(v) {
    if (!Array.isArray(v)) return null;
    return v.map(str).filter(function (x, i, all) { return x && all.indexOf(x) === i; });
  }

  // users.toml -> [{id, name}]
  function parseUsers(text) {
    var raw = T.parse(text), seen = Object.create(null);
    if (raw.schema != null && raw.schema !== 1) throw new Error(t('utilizadores: versão de esquema não suportada ({s})', { s: raw.schema }));
    return (Array.isArray(raw.users) ? raw.users : []).map(obj).filter(function (u) {
      var id = str(u.id);
      if (!id || seen[id]) return false;
      return (seen[id] = true);
    }).map(function (u) { return { id: str(u.id), name: str(u.name) || str(u.id) }; });
  }

  // users.toml -> [{id, name, members: [ids de utilizadores]}]
  function parseDepartments(text) {
    var raw = T.parse(text), seen = Object.create(null);
    return (Array.isArray(raw.departments) ? raw.departments : []).map(obj).filter(function (d) {
      var id = str(d.id);
      if (!id || seen[id]) return false;
      return (seen[id] = true);
    }).map(function (d) { return { id: str(d.id), name: str(d.name) || str(d.id), members: idList(d.members) || [] }; });
  }

  // settings.toml -> {holidays: [{date: 'AAAA-MM-DD', name, yearly}]}; datas inválidas ou repetidas são ignoradas
  function parseSettings(text) {
    var raw = T.parse(text), seen = Object.create(null);
    if (raw.schema != null && raw.schema !== 1) throw new Error(t('definições: versão de esquema não suportada ({s})', { s: raw.schema }));
    return { holidays: (Array.isArray(raw.holidays) ? raw.holidays : []).map(obj).map(function (x) {
      return { date: str(x.date).slice(0, 10), name: str(x.name), yearly: x.yearly === true };
    }).filter(function (x) {
      var ms = Date.parse(x.date + 'T00:00:00Z');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(x.date) || isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== x.date || seen[x.date]) return false;
      return (seen[x.date] = true);
    }) };
  }

  /* ------------------------------ escrita ------------------------------ */

  var ESC = { '\\': '\\\\', '"': '\\"', '\b': '\\b', '\t': '\\t', '\n': '\\n', '\f': '\\f', '\r': '\\r' };
  function esc(c) {
    if (ESC[c]) return ESC[c];
    return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4);
  }

  function q(s) { return '"' + String(s).replace(/[\\"\u0000-\u001f\u007f]/g, esc) + '"'; }

  // Texto multilinha: \n e \t ficam literais, o resto escapa-se.
  function mq(s) {
    var body = String(s)
      .replace(/[\\\u0000-\u0008\u000b-\u001f\u007f]/g, esc)
      .replace(/"""/g, '""\\"');
    return '"""\n' + body + '\n"""';
  }

  function key(k) { return /^[A-Za-z0-9_-]+$/.test(k) ? k : q(k); }
  function dt(s) { return ISO_Z.test(s) ? s : q(s); }

  function kv(name, value) { return name + ' = ' + value; }

  function inputLine(i) {
    var p = [kv('id', q(i.id))];
    if (i.dataObject) p.push('dataObject = true');
    else p.push(kv('label', q(i.label || '')));
    if (i.type && i.type !== 'text') p.push(kv('type', q(i.type)));
    if (i.options && (i.type === 'list' || i.type === 'checklist')) p.push('options = [' + i.options.map(q).join(', ') + ']');
    if (i.type === 'number' || i.type === 'real' || i.type === 'money') {
      if (typeof i.min === 'number') p.push(kv('min', String(i.min)));
      if (typeof i.max === 'number') p.push(kv('max', String(i.max)));
    }
    if (i.type === 'money' && i.limits === 'warn') p.push(kv('limits', q(i.limits)));
    if (i.variable) p.push(kv('var', q(i.variable)));
    if (i.formula) p.push(kv('formula', q(i.formula)));
    if (i.required === false) p.push('required = false');
    if (i.link) p.push('link = true');
    if (i.uri) p.push(kv('uri', q(i.uri)));
    return '  { ' + p.join(', ') + ' },';
  }

  function deadlineLine(d) {
    var p = [kv('amount', String(d.amount)), kv('unit', q(d.unit || 'days'))];
    if (d.before) p.push('before = true');
    if (d.after) p.push(kv('after', q(d.after)));
    if (d.basis === 'actual') p.push(kv('basis', q('actual')));
    if (d.warn > 0) { p.push(kv('warn', String(d.warn))); if (d.warnUnit && d.warnUnit !== 'days') p.push(kv('warn_unit', q(d.warnUnit))); }
    return 'deadline = { ' + p.join(', ') + ' }';
  }

  function assigneesLine(ids) { return 'assignees = [' + ids.map(q).join(', ') + ']'; }

  function serializeUsers(users, departments) {
    return ['schema = 1'].concat((users || []).map(function (u) {
      return ['[[users]]', kv('id', q(u.id)), kv('name', q(u.name || u.id))].join('\n');
    }), (departments || []).map(function (d) {
      return ['[[departments]]', kv('id', q(d.id)), kv('name', q(d.name || d.id)), 'members = [' + (d.members || []).map(q).join(', ') + ']'].join('\n');
    })).join('\n\n') + '\n';
  }

  function serializeSettings(settings) {
    return ['schema = 1'].concat(((settings && settings.holidays) || []).map(function (x) {
      var l = ['[[holidays]]', kv('date', q(x.date)), kv('name', q(x.name || ''))];
      if (x.yearly) l.push('yearly = true');
      return l.join('\n');
    })).join('\n\n') + '\n';
  }

  function serializeWorkflow(wf) {
    var head = ['schema = 1', kv('id', q(wf.id)), kv('name', q(wf.name || ''))];
    if (wf.description) head.push(kv('description', q(wf.description)));
    var path = pathOf(wf.path || []);
    if (path.length) head.push(kv('path', q(path.join('/'))));
    if (wf.updated) head.push(kv('updated', dt(wf.updated)));
    if (wf.notes) head.push(kv('notes', mq(wf.notes)));
    var blocks = [head.join('\n')];
    Object.keys(wf.activities || {}).forEach(function (aid) {
      var a = wf.activities[aid];
      var l = ['[activities.' + key(aid) + ']'];
      if (a.name) l.push(kv('name', q(a.name)));
      if (a.follow) l.push(kv('follow', 'true'));
      if (a.calls) l.push(kv('calls', q(a.calls)));
      if (a.deadline) l.push(deadlineLine(a.deadline));
      if (a.departments && a.departments.length) l.push('departments = [' + a.departments.map(q).join(', ') + ']');
      if (a.assignees && a.assignees.length) l.push(assigneesLine(a.assignees));
      if (a.inputs && a.inputs.length) {
        l.push('inputs = [');
        a.inputs.forEach(function (i) { l.push(inputLine(i)); });
        l.push(']');
      }
      blocks.push(l.join('\n'));
    });
    Object.keys(wf.timers || {}).forEach(function (id) {
      var tm = wf.timers[id];
      blocks.push(['[timers.' + key(id) + ']'].concat(tm.fraction ? [kv('fraction', q(tm.fraction))]
        : [kv('amount', String(tm.amount)), kv('unit', q(tm.unit || 'days'))]).join('\n'));
    });
    return blocks.join('\n\n') + '\n';
  }

  function linkText(x, activity) {
    return '{ ' + [kv('workflow', q(x.workflow)), kv('instance', q(x.instance))].concat(activity ? [kv('activity', q(activity))] : []).join(', ') + ' }';
  }

  function serializeInstance(inst) {
    var head = ['schema = 1', kv('id', q(inst.id)), kv('workflow', q(inst.workflow)), kv('title', q(inst.title || ''))];
    if (inst.description) head.push(kv('description', q(inst.description)));
    if (inst.calledBy) head.push(kv('called_by', linkText(inst.calledBy, inst.calledBy.activity)));
    if (inst.created) head.push(kv('created', dt(inst.created)));
    if (inst.created && inst.createdDayOnly) head.push(kv('created_day_only', 'true'));
    if (inst.updated) head.push(kv('updated', dt(inst.updated)));
    head.push(kv('cancelled', inst.cancelled ? 'true' : 'false'));
    if (inst.notes) head.push(kv('notes', mq(inst.notes)));
    var blocks = [head.join('\n')];

    var gk = Object.keys(inst.gateways || {});
    if (gk.length) {
      blocks.push(['[gateways]'].concat(gk.map(function (g) { return kv(key(g), q(inst.gateways[g])); })).join('\n'));
    }

    var gdk = Object.keys(inst.gatewayDates || {}).filter(function (g) { return inst.gatewayDates[g]; });
    if (gdk.length) {
      blocks.push(['[gateway_dates]'].concat(gdk.map(function (g) { return kv(key(g), dt(inst.gatewayDates[g])); })).join('\n'));
    }

    var gdo = gdk.filter(function (g) { return (inst.gatewayDayOnly || {})[g]; });
    if (gdo.length) {
      blocks.push(['[gateway_day_only]'].concat(gdo.map(function (g) { return kv(key(g), 'true'); })).join('\n'));
    }

    var ek = Object.keys(inst.endDates || {}).filter(function (k) { return inst.endDates[k]; });
    if (ek.length) {
      blocks.push(['[end_dates]'].concat(ek.map(function (k) { return kv(key(k), dt(inst.endDates[k])); })).join('\n'));
    }

    var edk = ek.filter(function (k) { return (inst.endDayOnly || {})[k]; });
    if (edk.length) {
      blocks.push(['[end_day_only]'].concat(edk.map(function (k) { return kv(key(k), 'true'); })).join('\n'));
    }

    var bk = Object.keys(inst.boundaries || {});
    if (bk.length) {
      blocks.push(['[boundaries]'].concat(bk.map(function (b) { return kv(key(b), dt(inst.boundaries[b])); })).join('\n'));
    }

    var bdk = bk.filter(function (b) { return (inst.boundaryDayOnly || {})[b]; });
    if (bdk.length) {
      blocks.push(['[boundary_day_only]'].concat(bdk.map(function (b) { return kv(key(b), 'true'); })).join('\n'));
    }

    Object.keys(inst.activities || {}).forEach(function (aid) {
      var a = inst.activities[aid];
      var ck = Object.keys(a.checks || {});
      var l = [];
      if (a.started) l.push(kv('started', dt(a.started)));
      if (a.started && a.startedDayOnly) l.push('started_day_only = true');
      if (a.done) l.push(kv('done', dt(a.done)));
      if (a.done && a.doneDayOnly) l.push('done_day_only = true');
      if (a.reopenedDone) {
        l.push(kv('reopened_done', dt(a.reopenedDone)), kv('reopened_checks', q(a.reopenedChecks || '')));
        if (a.reopenedDayOnly) l.push('reopened_day_only = true');
      }
      if (a.forced) l.push('forced = true');
      if (a.skipped) l.push('skipped = true');
      if (a.assignees) l.push(assigneesLine(a.assignees));
      if (a.called) l.push(kv('called', linkText(a.called)));
      if (a.calledPast && a.calledPast.length) l.push(kv('called_past', '[' + a.calledPast.map(function (x) { return linkText(x); }).join(', ') + ']'));
      if (l.length || !ck.length) blocks.push(['[activities.' + key(aid) + ']'].concat(l).join('\n'));
      ck.forEach(function (cid) {
        var c = a.checks[cid];
        var cl = ['[activities.' + key(aid) + '.checks.' + key(cid) + ']', kv('checked', c.checked ? 'true' : 'false')];
        if (c.at) cl.push(kv('at', dt(c.at)));
        if (c.uri) cl.push(kv('uri', q(c.uri)));
        if (c.value) cl.push(kv('value', q(c.value)));
        if (c.values && c.values.length) cl.push('values = [' + c.values.map(q).join(', ') + ']');
        if (c.note) cl.push(kv('note', q(c.note)));
        blocks.push(cl.join('\n'));
      });
      (a.journal || []).slice().sort(function (x, y) { return x.at < y.at ? -1 : x.at > y.at ? 1 : 0; }).forEach(function (e) {
        var jl = ['[[activities.' + key(aid) + '.journal]]', kv('id', q(e.id))];
        if (e.at) jl.push(kv('at', dt(e.at)));
        if (e.at && e.atDayOnly) jl.push('at_day_only = true');
        if (e.by) jl.push(kv('by', q(e.by)));
        if (e.byName) jl.push(kv('by_name', q(e.byName)));
        jl.push(kv('text', q(e.text)));
        if (e.body) jl.push(kv('body', mq(e.body)));
        blocks.push(jl.join('\n'));
      });
    });

    (inst.passes || []).forEach(function (p) {
      var l = ['[[passes]]', kv('at', dt(p.at))];
      if (p.atDayOnly) l.push('at_day_only = true');
      l.push(kv('gateway', q(p.gateway)), kv('flow', q(p.flow)));
      blocks.push(l.join('\n'));
      Object.keys(p.activities || {}).forEach(function (id) {
        var a = p.activities[id], al = ['[passes.activities.' + key(id) + ']'];
        if (a.started) al.push(kv('started', dt(a.started)));
        if (a.started && a.startedDayOnly) al.push('started_day_only = true');
        if (a.done) al.push(kv('done', dt(a.done)));
        if (a.done && a.doneDayOnly) al.push('done_day_only = true');
        if (a.forced) al.push('forced = true');
        if (a.skipped) al.push('skipped = true');
        if (a.done && a.auto) al.push('auto = true');
        blocks.push(al.join('\n'));
      });
      Object.keys(p.gateways || {}).forEach(function (id) {
        var g = p.gateways[id], gl = ['[passes.gateways.' + key(id) + ']', kv('flow', q(g.flow))];
        if (g.at) gl.push(kv('at', dt(g.at)));
        if (g.at && g.dayOnly) gl.push('day_only = true');
        blocks.push(gl.join('\n'));
      });
      var bk = Object.keys(p.boundaries || {});
      if (bk.length) blocks.push(['[passes.boundaries]'].concat(bk.map(function (b) { return kv(key(b), dt(p.boundaries[b])); })).join('\n'));
      var bdk = bk.filter(function (b) { return (p.boundaryDayOnly || {})[b]; });
      if (bdk.length) blocks.push(['[passes.boundary_day_only]'].concat(bdk.map(function (b) { return kv(key(b), 'true'); })).join('\n'));
    });

    (inst.log || []).forEach(function (e) {
      var l = ['[[log]]', kv('at', dt(e.at)), kv('event', q(e.event))];
      if (e.element) l.push(kv('element', q(e.element)));
      if (e.note) l.push(kv('note', q(e.note)));
      blocks.push(l.join('\n'));
    });

    return blocks.join('\n\n') + '\n';
  }

  return {
    parseWorkflow: parseWorkflow,
    parseInstance: parseInstance,
    parseUsers: parseUsers,
    parseDepartments: parseDepartments,
    serializeUsers: serializeUsers,
    parseSettings: parseSettings,
    serializeSettings: serializeSettings,
    serializeWorkflow: serializeWorkflow,
    serializeInstance: serializeInstance
  };
});
