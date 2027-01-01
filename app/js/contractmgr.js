/*
 * Pasta de dados do ContractMgr, só de leitura: os concursos (tenders/<id>.toml) ligados a uma instância e as entradas
 * do journal deles que vieram do diário de uma atividade (README, "Activity journal and ContractMgr").
 *
 *   concurso ligado    sync = true, sync_workflow e sync_instance nomeiam a instância
 *   entrada importada  [[journal]] com source = "wabs:<workflow>/<instância>/<atividade>/<id da entrada do diário>"
 *   já importada       [synced] "journal.<id>" (fica mesmo que a entrada seja depois apagada no journal)
 *
 * Tudo o que vem desta pasta é não confiável: valores de tipo errado ignoram-se, um ficheiro ilegível não impede os outros.
 */
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('../../vendor/smol-toml/smol-toml.js') : root.TOML, node ? require('./util.js') : root.WF.util);
  if (node) module.exports = api;
  else (root.WF = root.WF || {}).contractmgr = api;
})(typeof self !== 'undefined' ? self : globalThis, function (T, util) {

  var MAX_FILE = 5 * 1024 * 1024;   // o limite do ContractMgr

  function text(v) { return typeof v === 'string' ? v : ''; }
  function isTable(v) { return v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date); }
  // 'AAAA-MM-DD' de um dia TOML (ou do mesmo em texto); '' se não for um dia
  function day(v) {
    var s = '';
    try { s = v instanceof Date ? v.toISOString() : text(v); } catch (e) { /* data impossível */ }
    var m = /^\d{4}-\d{2}-\d{2}/.exec(s);
    return m ? m[0] : '';
  }

  // {workflow, instance, activity, id} de um `source`, ou null se não vier do WABS
  function parseSource(v) {
    var m = /^wabs:([^/]+)\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(text(v));
    return m ? { workflow: m[1], instance: m[2], activity: m[3], id: m[4] } : null;
  }

  // Um concurso, só com o que o WABS usa. Lança Error se o TOML for inválido.
  function parseTender(id, src) {
    var raw = T.parse(src), synced = isTable(raw.synced) ? raw.synced : {}, imported = Object.create(null);
    Object.keys(synced).forEach(function (k) { if (k.indexOf('journal.') === 0) imported[k.slice(8)] = true; });
    var entries = [];
    (Array.isArray(raw.journal) ? raw.journal : []).forEach(function (e) {
      var from = isTable(e) && parseSource(e.source);
      if (!from) return;   // só interessam as que vieram do WABS
      entries.push({ from: from, date: day(e.date), byName: text(e.author_name), text: text(e.description), html: text(e.body),
        also: (Array.isArray(e.also) ? e.also : []).filter(function (x) { return typeof x === 'string'; }) });
    });
    return { id: id, name: text(raw.aka) || text(raw.internal_id) || text(raw.reference) || id, sync: raw.sync === true,
      workflow: text(raw.sync_workflow), instance: text(raw.sync_instance), imported: imported, entries: entries };
  }

  /*
   * Lê todos os concursos -> {tenders, problems: [{path, reason}]} (reason '' = maior que o limite).
   * cache (Map, opcional): evita interpretar de novo os ficheiros que não mudaram.
   */
  async function read(storage, cache) {
    var files = (await storage.list('tenders')).filter(function (f) { return f.kind === 'file' && /^[^.].*\.toml$/.test(f.name); });
    var out = { tenders: [], problems: [] };
    var all = await Promise.all(files.map(async function (f) {
      var path = 'tenders/' + f.name;
      try {
        var r = await storage.read(path, MAX_FILE);
        if (!r) return null;   // apagado entretanto
        if (r.text === null) return { problem: { path: path, reason: '' } };
        var was = cache && cache.get(path);
        if (was && was.at === r.lastModified && was.length === r.text.length) return was.result;
        var result;
        try { result = { tender: parseTender(f.name.slice(0, -5), r.text) }; }
        catch (e) { result = { problem: { path: path, reason: String(e.message).split('\n')[0] } }; }
        if (cache) cache.set(path, { at: r.lastModified, length: r.text.length, result: result });
        return result;
      } catch (e) { return { problem: { path: path, reason: String((e && e.message) || e) } }; }
    }));
    all.forEach(function (r) {
      if (r && r.tender) out.tenders.push(r.tender);
      else if (r) out.problems.push(r.problem);
    });
    return out;
  }

  // Os concursos marcados que nomeiam esta instância (nenhum, um, ou vários lotes)
  function linked(tenders, workflow, instance) {
    return tenders.filter(function (x) { return x.sync && x.workflow === workflow && x.instance === instance; });
  }

  /*
   * Junta o diário de uma atividade (notes, como na instância) às entradas do journal que vieram dela.
   * ref: {workflow, instance, activity}; tenders: de read(), ou null se a pasta não está disponível.
   * -> [{id, at, dayOnly, date, byName, text, body | html, state, journals, pending}], mais recentes primeiro.
   *   state: 'journal' (está no journal de `journals`), 'gone' (importada, mas já não está no journal),
   *          'pending' (por sincronizar) ou '' (sem pasta ou sem concurso ligado)
   *   pending: nomes dos concursos ligados a que ainda falta chegar
   * Uma entrada que está no journal mostra-se como está lá: é essa a versão que vale.
   */
  function merge(notes, tenders, ref) {
    var links = linked(tenders || [], ref.workflow, ref.instance), found = new Map();
    (tenders || []).forEach(function (x) {
      x.entries.forEach(function (e) {
        var f = e.from;
        if (f.workflow !== ref.workflow || f.instance !== ref.instance || f.activity !== ref.activity) return;
        if (!found.has(f.id)) found.set(f.id, { entry: e, ids: {}, names: [] });
        var hit = found.get(f.id);
        [x.id].concat(e.also).forEach(function (id) {
          var o = tenders.filter(function (y) { return y.id === id; })[0];
          if (o && !hit.ids['$' + id]) { hit.ids['$' + id] = true; hit.names.push(o.name); }
        });
      });
    });
    function row(id, note, hit) {
      var missing = note ? links.filter(function (x) { return !(hit && hit.ids['$' + x.id]) && !x.imported[id]; }) : [];
      var r = { id: id, at: note ? note.at : '', dayOnly: !!(note && note.atDayOnly), date: '', byName: note ? note.byName : '', text: note ? note.text : '', body: note ? note.body : '', html: '',
        journals: hit ? hit.names : [], pending: missing.map(function (x) { return x.name; }) };
      var gone = links.some(function (x) { return x.imported[id]; });
      r.state = hit ? 'journal' : gone ? 'gone' : missing.length ? 'pending' : '';
      if (hit) {
        var e = hit.entry;
        r.byName = e.byName; r.text = e.text; r.body = ''; r.html = e.html;
        // a hora só vale se o dia não foi alterado no journal
        if (e.date && !(note && util.localDate(note.at) === e.date)) { r.at = ''; r.date = e.date; }
      }
      return r;
    }
    var rows = notes.map(function (n) { var hit = found.get(n.id); found.delete(n.id); return row(n.id, n, hit); });
    found.forEach(function (hit, id) { rows.push(row(id, null, hit)); });
    var when = function (r) { return r.at || r.date; };
    return rows.map(function (r, i) { return { r: r, i: i }; }).sort(function (a, b) {
      return when(a.r) < when(b.r) ? 1 : when(a.r) > when(b.r) ? -1 : b.i - a.i;
    }).map(function (x) { return x.r; });
  }

  return { MAX_FILE: MAX_FILE, parseSource: parseSource, parseTender: parseTender, read: read, linked: linked, merge: merge };
});
