/*
 * Repositório: carrega e grava workflows e instâncias sobre um adaptador de armazenamento.
 * Guarda o lastModified de cada ficheiro lido/escrito para detetar alterações por fora:
 * gravar sobre um ficheiro alterado lança um erro com code === 'conflict' (a UI decide;
 * repetir com {force: true} substitui).
 */
(function (root, factory) {
  var node = typeof require === 'function' && typeof module === 'object';
  var api = factory(node ? require('./util.js') : root.WF.util, node ? require('./toml-io.js') : root.WF.tomlIo,
    node ? require('./model.js') : root.WF.model, root, node ? require('./engine.js') : null, node ? require('./i18n.js') : root.WF.i18n);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.WF = root.WF || {}).repo = api;
})(typeof self !== 'undefined' ? self : globalThis, function (util, io, model, root, engineNode, i18n) {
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
    var f = opts && opts.graphFn;
    if (f === undefined) f = root.WF && root.WF.bpmnGraph && typeof DOMParser !== 'undefined' ? root.WF.bpmnGraph.fromXml : null;
    this.graphFn = f;
  }

  Repo.prototype.workflowPath = function (id) { return 'workflows/' + id + '.toml'; };
  Repo.prototype.diagramPath = function (id) { return 'workflows/' + id + '.bpmn'; };
  Repo.prototype.instancesDir = function (wfId) { return 'instances/' + wfId; };
  Repo.prototype.instancePath = function (wfId, id) { return 'instances/' + wfId + '/' + id + '.toml'; };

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

  /* ------------------------------ workflows ------------------------------ */

  Repo.prototype.workflowIds = async function () {
    return (await this.s.list('workflows')).filter(function (e) { return e.kind === 'file'; })
      .map(function (e) { return withoutExt(e.name, '.toml'); }).filter(Boolean);
  };

  Repo.prototype.instanceIds = async function (wfId) {
    return (await this.s.list(this.instancesDir(wfId))).filter(function (e) { return e.kind === 'file'; })
      .map(function (e) { return withoutExt(e.name, '.toml'); }).filter(Boolean);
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
    if (this.graphFn) graph = this.graphFn(xml);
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
    Object.keys(this.stamps).forEach(function (p) { if (p.indexOf(self.instancesDir(id) + '/') === 0) delete self.stamps[p]; });
  };

  /* ------------------------------ instâncias ------------------------------ */

  // [{id, inst?, error?}]
  Repo.prototype.listInstances = async function (wfId) {
    var ids = await this.instanceIds(wfId), out = [];
    for (var i = 0; i < ids.length; i++) {
      var row = { id: ids[i] };
      try { row.inst = io.parseInstance((await this._read(this.instancePath(wfId, ids[i]))).text); }
      catch (e) { row.error = msg(e); }
      out.push(row);
    }
    return out;
  };

  // Todas as instâncias de todos os workflows: [{wfId, wf?, graph?, wfError?, id, inst?, error?}]
  Repo.prototype.listAllInstances = async function () {
    var out = [], ids = await this.workflowIds();
    for (var i = 0; i < ids.length; i++) {
      var wfId = ids[i], loaded = null, wfError = '';
      try { loaded = await this.loadWorkflow(wfId); } catch (e) { wfError = msg(e); }
      var rows = await this.listInstances(wfId);
      rows.forEach(function (r) {
        out.push({ wfId: wfId, wf: loaded && loaded.wf, graph: loaded && loaded.graph, wfError: wfError, id: r.id, inst: r.inst, error: r.error });
      });
    }
    return out;
  };

  Repo.prototype.loadInstance = async function (wfId, id) {
    var r = await this._read(this.instancePath(wfId, id));
    if (!r) throw new Error(t('A instância «{id}» não existe.', { id: id }));
    return io.parseInstance(r.text);
  };

  Repo.prototype.saveInstance = async function (inst, opts) {
    await this._write(this.instancePath(inst.workflow, inst.id), io.serializeInstance(inst), !!(opts && opts.force));
    return inst;
  };

  Repo.prototype.createInstance = async function (wfId, title) {
    var inst = model.newInstance({ workflow: wfId, title: title, existingIds: await this.instanceIds(wfId) });
    try { var l = await this.loadWorkflow(wfId); inst = eng().stamp(l.graph, l.wf, inst, inst.created); } catch (e) { /* sem workflow legível: sem marcas de início */ }
    await this._write(this.instancePath(wfId, inst.id), io.serializeInstance(inst), true);
    return inst;
  };

  Repo.prototype.deleteInstance = async function (wfId, id) {
    await this._remove(this.instancePath(wfId, id));
  };

  return { Repo: Repo };
});
