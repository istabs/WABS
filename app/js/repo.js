/*
 * Repositório: carrega e grava workflows e instâncias sobre um adaptador de armazenamento.
 * Guarda o lastModified de cada ficheiro lido/escrito para detetar alterações por fora:
 * gravar sobre um ficheiro alterado lança um erro com code === 'conflict' (a UI decide;
 * repetir com {force: true} substitui).
 */
(function (root, factory) {
  var node = typeof require === 'function' && typeof module === 'object';
  var api = factory(node ? require('./util.js') : root.WF.util, node ? require('./toml-io.js') : root.WF.tomlIo,
    node ? require('./model.js') : root.WF.model, root, node ? require('./engine.js') : null, node ? require('./i18n.js') : root.WF.i18n,
    node ? require('./bpmn-graph.js') : root.WF.bpmnGraph);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.WF = root.WF || {}).repo = api;
})(typeof self !== 'undefined' ? self : globalThis, function (util, io, model, root, engineNode, i18n, bpmnGraph) {
  var t = i18n.t;
  function eng() { return engineNode || root.WF.engine; }

  function conflict(path) {
    var e = new Error(t('O ficheiro {path} foi alterado fora da aplicação.', { path: path }));
    e.code = 'conflict'; e.path = path;
    return e;
  }
  function withoutExt(name, ext) { return name.slice(-ext.length) === ext ? name.slice(0, -ext.length) : null; }
  function msg(e) { return e && e.message ? e.message : String(e); }

  function Repo(storage, opts) {
    this.s = storage;
    this.readOnly = !!storage.readOnly;
    this.stamps = {};
    this.locs = {};   // workflow -> {id da instância: pasta [segmentos]} (a pasta é a hierarquia; não vai no .toml)
    var f = opts && opts.graphFn;
    if (f === undefined) f = root.WF && root.WF.bpmnGraph && typeof DOMParser !== 'undefined' ? root.WF.bpmnGraph.fromXml : null;
    this.graphFn = f;
  }

  Repo.prototype.workflowPath = function (id) { return 'workflows/' + id + '.toml'; };
  Repo.prototype.diagramPath = function (id) { return 'workflows/' + id + '.bpmn'; };
  Repo.prototype.instancesDir = function (wfId) { return 'instances/' + wfId; };
  // Instâncias vivem em instances/<wf>/<pasta…>/<id>.toml, com pastas de profundidade arbitrária
  Repo.prototype.instancePath = function (wfId, id, folder) {
    if (!folder) folder = (this.locs[wfId] || {})[id] || [];
    return this.instancesDir(wfId) + '/' + folder.concat(id + '.toml').join('/');
  };

  Repo.prototype._read = async function (path) {
    var r = await this.s.read(path);
    this.stamps[path] = r ? r.lastModified : null;
    return r;
  };

  Repo.prototype._write = async function (path, text, force) {
    if (this.readOnly) throw new Error(t('A pasta está aberta só para leitura.'));
    if (!force && path in this.stamps) {
      var cur = await this.s.read(path);
      if ((cur ? cur.lastModified : null) !== this.stamps[path]) throw conflict(path);
    }
    this.stamps[path] = await this.s.write(path, text);
  };

  Repo.prototype._remove = async function (path) { await this.s.remove(path); delete this.stamps[path]; };

  // true se algum ficheiro lido/escrito foi alterado, criado ou apagado por fora
  Repo.prototype.changedOnDisk = async function () {
    var paths = Object.keys(this.stamps);
    for (var i = 0; i < paths.length; i++) {
      var cur = await this.s.read(paths[i]);
      if ((cur ? cur.lastModified : null) !== this.stamps[paths[i]]) return true;
    }
    return false;
  };

  /* ------------------------------ utilizadores ------------------------------ */

  var USERS = 'users.toml';

  // [{id, name}] ([] se o ficheiro não existir)
  Repo.prototype.loadUsers = async function () {
    var r = await this._read(USERS);
    return r ? io.parseUsers(r.text) : [];
  };
  // Departamentos (grupos de utilizadores), no mesmo ficheiro
  Repo.prototype.loadDepartments = async function () {
    var r = await this._read(USERS);
    return r ? io.parseDepartments(r.text) : [];
  };
  // Grava o ficheiro inteiro: `opts.departments` tem de trazer os departamentos a manter
  Repo.prototype.saveUsers = async function (users, opts) {
    await this._write(USERS, io.serializeUsers(users, opts && opts.departments), !!(opts && opts.force));
    return users;
  };

  /* ------------------------------ definições ------------------------------ */

  var SETTINGS = 'settings.toml';

  // {holidays: [...]} (sem feriados se o ficheiro não existir)
  Repo.prototype.loadSettings = async function () {
    var r = await this._read(SETTINGS);
    return r ? io.parseSettings(r.text) : { holidays: [] };
  };
  Repo.prototype.saveSettings = async function (settings, opts) {
    await this._write(SETTINGS, io.serializeSettings(settings), !!(opts && opts.force));
    return settings;
  };

  /* ------------------------------ workflows ------------------------------ */

  Repo.prototype.workflowIds = async function () {
    return (await this.s.list('workflows')).filter(function (e) { return e.kind === 'file'; })
      .map(function (e) { return withoutExt(e.name, '.toml'); }).filter(Boolean);
  };

  // Percorre instances/<wf>/ recursivamente: {items:[{id, folder}], folders:[[segmentos]…]} (folders inclui pastas vazias).
  // Os ids são únicos por workflow; se repetidos em pastas diferentes, vale a primeira encontrada.
  Repo.prototype.scanInstances = async function (wfId) {
    var self = this, items = [], dups = [], folders = [], seen = Object.create(null);
    async function walk(folder) {
      var entries = await self.s.list(self.instancesDir(wfId) + (folder.length ? '/' + folder.join('/') : ''));
      var dirs = [];
      entries.forEach(function (e) {
        if (e.kind === 'dir') { if (e.name[0] !== '.') dirs.push(e.name); return; }
        var id = withoutExt(e.name, '.toml');
        if (!id) return;
        if (!seen[id]) { seen[id] = folder; items.push({ id: id, folder: folder }); }
        else dups.push({ id: id, folder: folder, of: seen[id] });
      });
      for (var i = 0; i < dirs.length; i++) { var f = folder.concat(dirs[i]); folders.push(f); await walk(f); }
    }
    await walk([]);
    var loc = this.locs[wfId] = Object.create(null);
    items.forEach(function (it) { loc[it.id] = it.folder; });
    return { items: items, dups: dups, folders: folders };
  };

  Repo.prototype.instanceIds = async function (wfId) {
    return (await this.scanInstances(wfId)).items.map(function (it) { return it.id; });
  };

  // Pastas existentes (com as de nível superior implícitas): [[segmentos]…] ordenadas
  Repo.prototype.instanceFolders = async function (wfId) {
    return (await this.scanInstances(wfId)).folders.slice().sort(function (a, b) { return util.compareValues(a, b); });
  };

  // [{id, wf?, error?, instanceCount}]
  Repo.prototype.listWorkflows = async function () {
    var self = this, out = [];
    var ids = await this.workflowIds();
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i], row = { id: id };
      try {
        var r = await this._read(this.workflowPath(id));
        row.wf = io.parseWorkflow(r.text);
      } catch (e) { row.error = msg(e); }
      row.instanceCount = (await self.instanceIds(id)).length;
      out.push(row);
    }
    return out;
  };

  // {wf, xml, graph, missingDiagram}
  Repo.prototype.loadWorkflow = async function (id) {
    var r = await this._read(this.workflowPath(id));
    if (!r) throw new Error(t('O workflow «{id}» não existe.', { id: id }));
    var wf = io.parseWorkflow(r.text);
    var d = await this._read(this.diagramPath(id));
    var xml = d ? d.text : model.minimalBpmn(id);
    var graph = null;
    if (this.graphFn) graph = bpmnGraph.scope(this.graphFn(xml), wf.activities);
    return { wf: wf, xml: xml, graph: graph, missingDiagram: !d };
  };

  // Grava primeiro o .bpmn e depois o .toml
  Repo.prototype.saveWorkflow = async function (wf, xml, opts) {
    var force = !!(opts && opts.force);
    wf.updated = util.nowIso();
    if (xml != null) await this._write(this.diagramPath(wf.id), xml, force);
    await this._write(this.workflowPath(wf.id), io.serializeWorkflow(wf), force);
    return wf;
  };

  Repo.prototype.createWorkflow = async function (name, description) {
    var base = util.slug(name) || 'workflow';
    var id = model.uniqueId(base, await this.workflowIds());
    var wf = model.newWorkflow({ id: id, name: name, description: description });
    await this._write(this.workflowPath(id), io.serializeWorkflow(wf), true);
    await this._write(this.diagramPath(id), model.minimalBpmn(id), true);
    return wf;
  };

  // Copia o workflow (diagrama, atividades e entregáveis, notas) com novo nome e id; não copia instâncias.
  Repo.prototype.cloneWorkflow = async function (id, name) {
    if (this.readOnly) throw new Error(t('A pasta está aberta só para leitura.'));
    var src = await this.loadWorkflow(id);
    var newId = model.uniqueId(util.slug(name) || 'workflow', await this.workflowIds());
    var wf = JSON.parse(JSON.stringify(src.wf));
    wf.id = newId; wf.name = name; wf.updated = util.nowIso();
    await this._write(this.workflowPath(newId), io.serializeWorkflow(wf), true);
    await this._write(this.diagramPath(newId), src.xml, true);
    return wf;
  };

  Repo.prototype.deleteWorkflow = async function (id) {
    if (this.readOnly) throw new Error(t('A pasta está aberta só para leitura.'));
    var self = this;
    await this._remove(this.workflowPath(id));
    await this._remove(this.diagramPath(id));
    await this.s.removeDir(this.instancesDir(id));
    delete this.locs[id];
    Object.keys(this.stamps).forEach(function (p) { if (p.indexOf(self.instancesDir(id) + '/') === 0) delete self.stamps[p]; });
  };

  /* ------------------------------ instâncias ------------------------------ */

  // [{id, folder, inst?, error?}]
  Repo.prototype.listInstances = async function (wfId) {
    var scan = await this.scanInstances(wfId), items = scan.items, out = [];
    for (var i = 0; i < items.length; i++) {
      var row = { id: items[i].id, folder: items[i].folder };
      try { row.inst = io.parseInstance((await this._read(this.instancePath(wfId, row.id, row.folder))).text); }
      catch (e) { row.error = msg(e); }
      out.push(row);
    }
    // Mesmo id noutra pasta: o ficheiro fica ignorado (o primeiro encontrado prevalece), mas é mostrado como erro
    scan.dups.forEach(function (d) {
      out.push({ id: d.id, folder: d.folder, duplicate: true,
        error: t('Id duplicado: já existe em «{path}»; este ficheiro é ignorado (mude-lhe o nome ou apague-o).', { path: d.of.join('/') || '/' }) });
    });
    return out;
  };

  /* ---- instâncias chamadas (atividades de chamada) ---- */

  function linksOf(inst) {
    var acts = inst.activities || {};
    return Object.keys(acts).map(function (a) { return acts[a].called; }).filter(Boolean);
  }
  // Procura síncrona, sobre o que já foi lido, para engine.resolveCalled
  function lookupIn(memo) {
    return function (wfId, id) {
      var inst = memo.instances[wfId + '/' + id], l = memo.workflows[wfId];
      return inst ? { graph: l && l.graph, wf: l && l.wf, inst: inst } : null;
    };
  }

  // Leituras partilhadas entre várias chamadas a calledOf: {workflows: {id: {wf, graph}|null}, instances: {'wf/id': inst|null}}.
  // O que já estiver aqui não volta a ser lido do disco (nem perde a marca usada para detetar conflitos).
  Repo.prototype.calledMemo = function () { return { workflows: Object.create(null), instances: Object.create(null) }; };

  // Estado das instâncias chamadas por `inst`, direta ou indiretamente (4.º argumento de engine.derive; {} se não chama nenhuma)
  Repo.prototype.calledOf = async function (inst, memo) {
    memo = memo || this.calledMemo();
    var own = inst.workflow + '/' + inst.id, queue = linksOf(inst), seen = Object.create(null);
    if (!queue.length) return {};
    seen[own] = true;
    if (!(own in memo.instances)) memo.instances[own] = inst;
    while (queue.length) {
      var l = queue.shift(), k = l.workflow + '/' + l.instance;
      if (seen[k]) continue;
      seen[k] = true;
      if (!(k in memo.instances)) {
        try { memo.instances[k] = await this.loadInstance(l.workflow, l.instance); } catch (e) { memo.instances[k] = null; }
      }
      if (!memo.instances[k]) continue;
      if (!(l.workflow in memo.workflows)) {
        try { memo.workflows[l.workflow] = await this.loadWorkflow(l.workflow); } catch (e) { memo.workflows[l.workflow] = null; }
      }
      queue = queue.concat(linksOf(memo.instances[k]));
    }
    return eng().resolveCalled(inst, lookupIn(memo));
  };

  // Junta `called` às linhas de listInstances(wfId). loaded: {wf, graph} desse workflow, já lido
  Repo.prototype.withCalled = async function (rows, wfId, loaded) {
    var memo = this.calledMemo();
    memo.workflows[wfId] = loaded;
    rows.forEach(function (r) { if (r.inst) memo.instances[wfId + '/' + r.id] = r.inst; });
    for (var i = 0; i < rows.length; i++) if (rows[i].inst) rows[i].called = await this.calledOf(rows[i].inst, memo);
    return rows;
  };

  // Todas as instâncias de todos os workflows: [{wfId, wf?, graph?, wfError?, id, inst?, called?, error?}]
  Repo.prototype.listAllInstances = async function () {
    var out = [], ids = await this.workflowIds(), memo = this.calledMemo();
    for (var i = 0; i < ids.length; i++) {
      var wfId = ids[i], loaded = null, wfError = '';
      try { loaded = await this.loadWorkflow(wfId); } catch (e) { wfError = msg(e); }
      memo.workflows[wfId] = loaded;
      var rows = await this.listInstances(wfId);
      rows.forEach(function (r) {
        out.push({ wfId: wfId, wf: loaded && loaded.wf, graph: loaded && loaded.graph, wfError: wfError, id: r.id, folder: r.folder, inst: r.inst, error: r.error });
        if (r.inst) memo.instances[wfId + '/' + r.id] = r.inst;
      });
    }
    // já está tudo lido: não é preciso voltar ao disco
    out.forEach(function (r) { if (r.inst) r.called = linksOf(r.inst).length ? eng().resolveCalled(r.inst, lookupIn(memo)) : {}; });
    return out;
  };

  Repo.prototype._ensureLoc = async function (wfId, id) {
    if (!(this.locs[wfId] && id in this.locs[wfId])) await this.scanInstances(wfId);
  };

  Repo.prototype.instanceFolder = async function (wfId, id) {
    await this._ensureLoc(wfId, id);
    return ((this.locs[wfId] || {})[id] || []).slice();
  };

  Repo.prototype.loadInstance = async function (wfId, id) {
    await this._ensureLoc(wfId, id);
    var r = await this._read(this.instancePath(wfId, id));
    if (!r) throw new Error(t('A instância «{id}» não existe.', { id: id }));
    return io.parseInstance(r.text);
  };

  Repo.prototype.saveInstance = async function (inst, opts) {
    await this._ensureLoc(inst.workflow, inst.id);
    await this._write(this.instancePath(inst.workflow, inst.id), io.serializeInstance(inst), !!(opts && opts.force));
    return inst;
  };

  // `folder`: texto "2026/Cliente A" ou lista de segmentos (profundidade arbitrária); omitido = raiz
  // `calledBy`: {workflow, instance, activity} da atividade de chamada que a cria (opcional)
  Repo.prototype.createInstance = async function (wfId, title, folder, description, calledBy) {
    var fol = util.parseFolder(folder);
    var inst = model.newInstance({ workflow: wfId, title: title, description: description, calledBy: calledBy, existingIds: await this.instanceIds(wfId) });
    try { var l = await this.loadWorkflow(wfId); inst = eng().stamp(l.graph, l.wf, inst, inst.created); } catch (e) { /* sem workflow legível: sem marcas de início */ }
    await this._write(this.instancePath(wfId, inst.id, fol), io.serializeInstance(inst), true);
    (this.locs[wfId] = this.locs[wfId] || Object.create(null))[inst.id] = fol;
    return inst;
  };

  // Muda a instância de pasta (grava na nova, apaga a antiga); [] = raiz
  Repo.prototype.moveInstance = async function (wfId, id, folder) {
    if (this.readOnly) throw new Error(t('A pasta está aberta só para leitura.'));
    var fol = util.parseFolder(folder), from = await this.instanceFolder(wfId, id);
    if (util.folderLabel(fol) === util.folderLabel(from)) return fol;
    var oldPath = this.instancePath(wfId, id, from), newPath = this.instancePath(wfId, id, fol);
    var r = await this._read(oldPath);
    if (!r) throw new Error(t('A instância «{id}» não existe.', { id: id }));
    await this._write(newPath, r.text, true);
    await this._remove(oldPath);
    this.locs[wfId][id] = fol;
    return fol;
  };

  Repo.prototype.deleteInstance = async function (wfId, id) {
    await this._ensureLoc(wfId, id);
    await this._remove(this.instancePath(wfId, id));
    if (this.locs[wfId]) delete this.locs[wfId][id];
  };

  return { Repo: Repo };
});
