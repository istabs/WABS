/* Arranque: escolhe o armazenamento, desenha o cabeçalho e encaminha as rotas. */
(function () {
  var h = WF.util.h, ui = WF.ui, S = WF.storage;
  var q = new URLSearchParams(location.search);
  var hdr = document.getElementById('hdr'), app = document.getElementById('app');
  var ctx = { repo: null, storage: null, readOnly: true, demo: false, dirty: false, refresh: function () { return route(); } };
  var token = 0;
  WF.ctx = ctx; // acesso para depuração e testes

  function modeText() { return ctx.demo ? (ctx.storage.volatile ? 'demonstração — não é guardada' : 'demonstração') : ctx.readOnly ? 'só leitura' : 'edição'; }

  function paintHeader(pending) {
    WF.util.fill(hdr,
      h('a', { class: 'brand', href: '#/' }, 'Workflows BPMN'),
      ctx.storage && h('span', { class: 'folder', title: 'Pasta de dados' }, '📁 ' + ctx.storage.name),
      ctx.storage && h('span', { class: 'mode ' + (ctx.demo ? 'demo' : ctx.readOnly ? 'ro' : 'rw') }, modeText()),
      h('span', { class: 'spacer' }),
      ctx.demo && h('a', { class: 'btn', href: '?demo=reset' }, 'Repor demonstração'),
      ctx.demo && h('a', { class: 'btn', href: location.pathname }, 'Sair da demonstração'),
      !ctx.demo && ctx.storage && S.canPick && h('button', { onclick: pick }, 'Trocar pasta…'),
      !ctx.demo && ctx.storage && !S.canPick && fileInput('Abrir outra pasta…')
    );
  }

  function use(storage, demo) {
    ctx.storage = storage; ctx.demo = !!demo; ctx.readOnly = !!storage.readOnly; ctx.dirty = false;
    ctx.repo = new WF.repo.Repo(storage);
    paintHeader();
    return route();
  }

  ctx.use = use;

  async function pick() {
    try { await use(await S.pickFolder()); }
    catch (e) { if (e.name !== 'AbortError') ui.toast(e.message, 'error'); }
  }

  function fileInput(label) {
    return h('label', { class: 'btn file' }, label,
      h('input', { type: 'file', webkitdirectory: true, hidden: true, onchange: function (e) {
        if (e.target.files.length) use(new S.ReadOnlyStorage(e.target.files));
      } }));
  }

  function gate(pending) {
    ctx.repo = null; ctx.storage = null; paintHeader();
    WF.util.fill(app, h('div', { class: 'gate' },
      h('h1', null, 'Workflows BPMN'),
      h('p', null, 'Desenhe workflows em BPMN e acompanhe instâncias. Os dados ficam em ficheiros de texto (.toml e .bpmn) numa pasta do seu computador; não há servidor nem base de dados.'),
      pending && h('p', null, h('button', { class: 'primary', onclick: async function () {
        try { await use(await S.grantFolder(pending)); } catch (e) { ui.toast(e.message, 'error'); }
      } }, 'Reabrir pasta «' + pending.name + '»')),
      S.canPick ? h('p', null, h('button', { class: pending ? '' : 'primary', onclick: pick }, 'Escolher pasta de dados…'),
          h('span', { class: 'muted' }, ' (Chrome, Edge)')) :
        h('div', null,
          h('p', { class: 'banner warn' }, 'Este browser não permite gravar em pastas locais. A pasta é aberta só para leitura; para editar use Chrome ou Edge.'),
          h('p', null, fileInput('Abrir pasta (só leitura)…'))),
      h('p', null, h('a', { href: '?demo' }, 'Experimentar com dados de demonstração'))));
  }

  // Cada página pode definir ctx.cleanup (ao sair) e ctx.afterMount (depois de inserida no DOM).
  async function route() {
    if (!ctx.repo) return;
    var my = ++token;
    if (ctx.cleanup) { try { ctx.cleanup(); } catch (e) { console.error(e); } }
    ctx.cleanup = null; ctx.afterMount = null; ctx.dirty = false;
    var r = ui.router.parse(location.hash);
    var page = { home: ui.home, workflow: ui.workflow, edit: ui.designer, instance: ui.instance }[r.name];
    var box = h('div', { class: 'page' });
    try {
      if (!page) throw new Error('Página não encontrada.');
      await page(box, ctx, r.params);
    } catch (e) {
      console.error(e);
      box.replaceChildren(h('p', { class: 'crumbs' }, h('a', { href: '#/' }, '‹ Workflows')), h('div', { class: 'banner error' }, e.message || String(e)));
    }
    if (my !== token) return;
    app.replaceChildren(box);
    if (ctx.afterMount) { try { ctx.afterMount(); } catch (e) { console.error(e); } }
  }

  // Proteção de alterações por gravar (ctx.dirty, definido pelo editor)
  var lastHash = location.hash, suppress = false;
  window.addEventListener('hashchange', async function () {
    if (suppress) { suppress = false; return; }
    if (ctx.dirty) {
      var go = await ui.confirm({ title: 'Alterações por gravar', message: 'Há alterações ao workflow que não foram gravadas. Sair sem gravar?', ok: 'Sair sem gravar', danger: true });
      if (!go) { suppress = true; location.hash = lastHash; return; }
      ctx.dirty = false;
    }
    lastHash = location.hash;
    route();
  });
  window.addEventListener('beforeunload', function (e) {
    if (ctx.dirty) { e.preventDefault(); e.returnValue = ''; }
  });
  window.addEventListener('focus', async function () {
    if (!ctx.repo || ctx.dirty || document.querySelector('dialog[open]')) return;
    try {
      if (await ctx.repo.changedOnDisk()) { ui.toast('Ficheiros alterados no disco; vista atualizada.'); route(); }
    } catch (e) { /* ignora */ }
  });

  (async function start() {
    try {
      if (q.has('demo')) {
        await use(await S.openDemo(WF.exemplo, q.get('demo') === 'reset'), true);
        if (q.get('demo') === 'reset') history.replaceState(null, '', location.pathname + '?demo' + location.hash);
        return;
      }
      var r = await S.restoreFolder();
      if (r && r.storage) return use(r.storage);
      gate(r && r.handle);
    } catch (e) {
      console.error(e);
      gate(null);
      ui.toast(e.message, 'error');
    }
  })();
})();
