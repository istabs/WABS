/*
 * Adaptadores de armazenamento. Interface comum (todos assíncronos):
 *   name, readOnly
 *   list(dir)        -> [{name, kind:'file'|'dir'}]   ([] se a pasta não existe)
 *   read(path, max)  -> {text, lastModified} | null   (null se não existe; text null se passar de max bytes, opcional)
 *   write(path, txt) -> lastModified                  (cria as pastas necessárias)
 *   remove(path)     -> apaga um ficheiro (ignora se não existe)
 *   removeDir(path)  -> apaga uma pasta e o conteúdo
 * Caminhos relativos à raiz, com "/" (ex.: "workflows/admissao.toml").
 */
(function (root, factory) {
  var api = factory(root, typeof require === 'function' && typeof module === 'object' ? require('./i18n.js') : root.WF.i18n);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.WF = root.WF || {}).storage = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root, i18n) {
  var t = i18n.t;

  function splitPath(p) { return String(p).split('/').filter(Boolean); }
  function byName(a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; }
  function readOnlyError() { return new Error(t('A pasta está aberta só para leitura.')); }
  function isNotFound(e) { return e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError'); }

  /* ---------- pasta real (ou OPFS): qualquer FileSystemDirectoryHandle ---------- */

  function FolderStorage(dirHandle, name) {
    this.root = dirHandle;
    this.name = name || dirHandle.name;
    this.readOnly = false;
  }
  FolderStorage.prototype._dir = async function (path, create) {
    var d = this.root, parts = splitPath(path);
    for (var i = 0; i < parts.length; i++) d = await d.getDirectoryHandle(parts[i], { create: !!create });
    return d;
  };
  FolderStorage.prototype.list = async function (path) {
    try {
      var d = await this._dir(path), out = [];
      for await (var entry of d.entries()) out.push({ name: entry[0], kind: entry[1].kind === 'directory' ? 'dir' : 'file' });
      return out.sort(byName);
    } catch (e) { if (isNotFound(e)) return []; throw e; }
  };
  FolderStorage.prototype.read = async function (path, max) {
    var parts = splitPath(path), name = parts.pop();
    try {
      var d = await this._dir(parts.join('/'));
      var file = await (await d.getFileHandle(name)).getFile();
      return { text: max && file.size > max ? null : await file.text(), lastModified: file.lastModified };
    } catch (e) { if (isNotFound(e)) return null; throw e; }
  };
  FolderStorage.prototype.write = async function (path, text) {
    var parts = splitPath(path), name = parts.pop();
    var d = await this._dir(parts.join('/'), true);
    var fh = await d.getFileHandle(name, { create: true });
    var w = await fh.createWritable();
    await w.write(text);
    await w.close();
    return (await fh.getFile()).lastModified;
  };
  FolderStorage.prototype._removeEntry = async function (path, recursive) {
    var parts = splitPath(path), name = parts.pop();
    try {
      var d = await this._dir(parts.join('/'));
      await d.removeEntry(name, { recursive: !!recursive });
    } catch (e) { if (!isNotFound(e)) throw e; }
  };
  FolderStorage.prototype.remove = function (path) { return this._removeEntry(path, false); };
  FolderStorage.prototype.removeDir = function (path) { return this._removeEntry(path, true); };

  /* ---------- memória (testes) ---------- */

  function MemoryStorage(files, name) {
    this.name = name || t('memória');
    this.readOnly = false;
    this.files = {};
    this.clock = 1000;
    var self = this;
    Object.keys(files || {}).forEach(function (p) { self.files[p] = { text: files[p], lastModified: ++self.clock }; });
  }
  MemoryStorage.prototype.list = async function (dir) {
    var prefix = splitPath(dir).join('/'); prefix = prefix ? prefix + '/' : '';
    var seen = {}, out = [];
    Object.keys(this.files).forEach(function (p) {
      if (p.indexOf(prefix) !== 0) return;
      var rest = p.slice(prefix.length).split('/');
      var key = rest[0] + (rest.length > 1 ? '/' : '');
      if (seen[key]) return;
      seen[key] = true;
      out.push({ name: rest[0], kind: rest.length > 1 ? 'dir' : 'file' });
    });
    return out.sort(byName);
  };
  MemoryStorage.prototype.read = async function (path, max) {
    var f = this.files[splitPath(path).join('/')];
    return f ? { text: max && new TextEncoder().encode(f.text).length > max ? null : f.text, lastModified: f.lastModified } : null;
  };
  MemoryStorage.prototype.write = async function (path, text) {
    if (this.readOnly) throw readOnlyError();
    var f = this.files[splitPath(path).join('/')] = { text: text, lastModified: ++this.clock };
    return f.lastModified;
  };
  MemoryStorage.prototype.remove = async function (path) { delete this.files[splitPath(path).join('/')]; };
  MemoryStorage.prototype.removeDir = async function (path) {
    var prefix = splitPath(path).join('/') + '/', self = this;
    Object.keys(this.files).forEach(function (p) { if (p.indexOf(prefix) === 0) delete self.files[p]; });
  };

  /* ---------- só leitura: <input type=file webkitdirectory> ---------- */

  function ReadOnlyStorage(fileList) {
    this.readOnly = true;
    this.files = {};
    this.name = '';
    var self = this;
    Array.prototype.forEach.call(fileList, function (f) {
      var parts = splitPath(f.webkitRelativePath || f.name);
      if (!self.name) self.name = parts[0];
      self.files[parts.slice(1).join('/')] = f;
    });
  }
  ReadOnlyStorage.prototype.list = MemoryStorage.prototype.list;
  ReadOnlyStorage.prototype.read = async function (path, max) {
    var f = this.files[splitPath(path).join('/')];
    return f ? { text: max && f.size > max ? null : await f.text(), lastModified: f.lastModified } : null;
  };
  ReadOnlyStorage.prototype.write = ReadOnlyStorage.prototype.remove = ReadOnlyStorage.prototype.removeDir = async function () { throw readOnlyError(); };

  /* ---------- só no browser: seletor, IndexedDB, demonstração ---------- */

  var canPick = typeof root.showDirectoryPicker === 'function';

  function withTimeout(p, ms) {
    return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error(t('IndexedDB sem resposta'))); }, ms); })]);
  }
  function openDb() {
    return new Promise(function (resolve, reject) {
      var r = root.indexedDB.open('wf-app', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('kv'); };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
    });
  }
  function kv(mode, fn) {
    return withTimeout(openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var req = fn(db.transaction('kv', mode).objectStore('kv'));
        req.onsuccess = function () { db.close(); resolve(req.result); };
        req.onerror = function () { db.close(); reject(req.error); };
      });
    }), 2000);
  }
  function saveHandle(h, key) { return kv('readwrite', function (s) { return s.put(h, key || 'dir'); }).catch(function () {}); }
  function loadHandle(key) { return kv('readonly', function (s) { return s.get(key || 'dir'); }).catch(function () { return null; }); }
  function forgetHandle(key) { return kv('readwrite', function (s) { return s.delete(key || 'dir'); }).catch(function () {}); }

  // Escolher uma pasta (exige gesto do utilizador)
  async function pickFolder() {
    var h = await root.showDirectoryPicker({ mode: 'readwrite', id: 'workflow-dados' });
    await saveHandle(h);
    return new FolderStorage(h);
  }

  // Reabrir a última pasta: {storage} | {handle} (precisa de requestPermission num clique) | null
  async function restoreFolder() {
    if (!canPick) return null;
    var h = await loadHandle();
    if (!h) return null;
    var perm = 'prompt';
    try { perm = await h.queryPermission({ mode: 'readwrite' }); } catch (e) { return null; }
    if (perm === 'granted') return { storage: new FolderStorage(h) };
    return { handle: h };
  }

  async function grantFolder(handle) {
    var perm = await handle.requestPermission({ mode: 'readwrite' });
    if (perm !== 'granted') throw new Error(t('Permissão recusada.'));
    return new FolderStorage(handle);
  }

  /* ---------- pasta de documentos (só leitura): resolve ligações "docs:caminho" ---------- */

  function DocsFolder(handle) { this.handle = handle; this.name = handle.name; }
  // Permissão de leitura; pedir exige um gesto do utilizador (o clique na ligação)
  DocsFolder.prototype.ensure = async function () {
    if ((await this.handle.queryPermission({ mode: 'read' })) === 'granted') return true;
    return (await this.handle.requestPermission({ mode: 'read' })) === 'granted';
  };
  DocsFolder.prototype.file = async function (path) {
    var parts = splitPath(path), name = parts.pop(), d = this.handle;
    if (!name || parts.concat(name).some(function (x) { return x === '.' || x === '..'; })) throw new Error(t('Caminho inválido.'));
    for (var i = 0; i < parts.length; i++) d = await d.getDirectoryHandle(parts[i]);
    return (await d.getFileHandle(name)).getFile();
  };
  async function pickDocs() {
    var h = await root.showDirectoryPicker({ mode: 'read', id: 'workflow-docs' });
    await saveHandle(h, 'docs');
    return new DocsFolder(h);
  }
  async function restoreDocs() {
    if (!canPick) return null;
    var h = await loadHandle('docs');
    return h ? new DocsFolder(h) : null;
  }

  /* ---------- pasta do ContractMgr (só leitura): o journal dos concursos ligados ---------- */

  // Um armazenamento visto só para leitura: nem tem como escrever
  function readOnlyView(storage) {
    return { name: storage.name, readOnly: true,
      list: function (p) { return storage.list(p); }, read: function (p, max) { return storage.read(p, max); } };
  }
  function ContractMgrFolder(handle) { this.handle = handle; this.name = handle.name; this.storage = readOnlyView(new FolderStorage(handle)); }
  ContractMgrFolder.prototype.ensure = DocsFolder.prototype.ensure;
  async function pickContractMgr() {
    var h = await root.showDirectoryPicker({ mode: 'read', id: 'workflow-contractmgr' });
    await saveHandle(h, 'contractmgr');
    return new ContractMgrFolder(h);
  }
  async function restoreContractMgr() {
    if (!canPick) return null;
    var h = await loadHandle('contractmgr');
    return h ? new ContractMgrFolder(h) : null;
  }

  // Modo demonstração: OPFS semeado com os ficheiros de exemplo.
  // Se o OPFS estiver bloqueado (ex.: página aberta por file://), usa memória volátil.
  async function openDemo(seed, reset) {
    try {
      var top = await root.navigator.storage.getDirectory();
      if (reset) { try { await top.removeEntry('wf-demo', { recursive: true }); } catch (e) { /* não existia */ } }
      var st = new FolderStorage(await top.getDirectoryHandle('wf-demo', { create: true }), t('demonstração'));
      if (!(await st.list('workflows')).length) {
        for (var p of Object.keys(seed || {})) await st.write(p, seed[p]);
      }
      return st;
    } catch (e) {
      var mem = new MemoryStorage(seed, t('demonstração (só em memória)'));
      mem.volatile = true;
      return mem;
    }
  }

  return {
    FolderStorage: FolderStorage, MemoryStorage: MemoryStorage, ReadOnlyStorage: ReadOnlyStorage,
    canPick: canPick, pickFolder: pickFolder, restoreFolder: restoreFolder, grantFolder: grantFolder,
    forgetHandle: forgetHandle, DocsFolder: DocsFolder, pickDocs: pickDocs, restoreDocs: restoreDocs,
    readOnlyView: readOnlyView, pickContractMgr: pickContractMgr, restoreContractMgr: restoreContractMgr, openDemo: openDemo
  };
});
