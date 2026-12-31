/* Arranque: escolhe o armazenamento, desenha o cabeçalho e encaminha as rotas. */
(function () {
  var h = WF.util.h, ui = WF.ui, S = WF.storage, i18n = WF.i18n, t = i18n.t;
  var q = new URLSearchParams(location.search);
  var hdr = document.getElementById('hdr'), app = document.getElementById('app');
  var ctx = { repo: null, storage: null, readOnly: true, demo: false, dirty: false, refresh: function () { return route(); } };
  var token = 0, lastPending = null; // lastPending: valor usado em gate(), para o redesenhar ao trocar de língua
  WF.ctx = ctx; // acesso para depuração e testes

  function modeText() { return ctx.demo ? (ctx.storage.volatile ? t('demonstração — não é guardada') : t('demonstração')) : ctx.readOnly ? t('só leitura') : t('edição'); }

  // Nome da pasta mostrado (o da demonstração é traduzido; o nome guardado no adaptador fica na língua da criação)
  function folderName() { return ctx.demo ? (ctx.storage.volatile ? t('demonstração (só em memória)') : t('demonstração')) : ctx.storage.name; }

  function langSelect() {
    var sel = h('select', { class: 'lang', title: t('Língua'), 'aria-label': t('Língua'), onchange: function (e) {
      i18n.setLang(e.target.value);
      paintHeader(); paintUpdate();
      if (ctx.repo) ctx.refresh(); else gate(lastPending);
    } }, i18n.LANGS.map(function (l) { return h('option', { value: l[0] }, l[1]); }));
    sel.value = i18n.getLang();
    return sel;
  }

  // «Quem sou eu?»: só aparece se a pasta tiver utilizadores. Com alterações por gravar no editor não se redesenha a página.
  var peopleShown = '';
  function peopleKey() { return JSON.stringify([ui.people.list(), ui.people.me()]); }
  function meSelect() {
    var users = ui.people.list(), me = ui.people.me();
    peopleShown = peopleKey();
    if (!ctx.repo || !users.length) return null;
    var tip = t('Quem é, para filtrar as suas tarefas (guardado só neste browser; não é autenticação)');
    return h('select', { class: 'me', title: tip, 'aria-label': tip, onchange: function (e) {
      ui.people.setMe(e.target.value);
      paintHeader();
      if (!ctx.dirty) ctx.refresh();
    } }, h('option', { value: '', selected: !me }, t('Quem sou eu?')),
      users.map(function (u) { return h('option', { value: u.id, selected: u.id === me }, t('Eu: {name}', { name: u.name })); }));
  }

  function paintHeader(pending) {
    document.title = t('Workflows BPMN');
    WF.util.fill(hdr,
      h('a', { class: 'brand', href: '#/instances' }, h('img', { class: 'brand-icon', src: 'assets/icon-192.png', alt: '', width: 22, height: 22 }), t('Workflows BPMN')),
      h('span', { class: 'version', title: t('Versão') }, 'v' + WF.version),
      ctx.storage && h('span', { class: 'folder node', title: t('Pasta de dados') }, ui.icon('folder'), folderName()),
      ctx.storage && h('span', { class: 'mode ' + (ctx.demo ? 'demo' : ctx.readOnly ? 'ro' : 'rw') }, modeText()),
      h('span', { class: 'spacer' }),
      meSelect(),
      ctx.demo && h('a', { class: 'btn', href: '?demo=reset' }, t('Repor demonstração')),
      ctx.demo && h('a', { class: 'btn', href: location.pathname }, t('Sair da demonstração')),
      S.canPick && h('button', { class: 'docs-folder', title: t('Pasta de documentos: as ligações «docs:caminho» abrem ficheiros relativos a esta pasta'), onclick: pickDocs },
        ui.docs.name() ? '📄 ' + ui.docs.name() : t('Pasta de documentos…')),
      S.canPick && h('button', { class: 'contractmgr-folder', title: t('Pasta de dados do ContractMgr (só leitura): o diário das atividades mostra o que já está no journal do concurso ligado'), onclick: pickContractMgr },
        ui.contractmgr.name() ? '📒 ' + ui.contractmgr.name() : t('Pasta do ContractMgr…')),
      !ctx.demo && ctx.storage && S.canPick && h('button', { onclick: pick }, t('Trocar pasta…')),
      !ctx.demo && ctx.storage && !S.canPick && fileInput(t('Abrir outra pasta…')),
      langSelect()
    );
  }

  function use(storage, demo) {
    // Ao trocar de pasta, a rota atual (#/w/<id>…) refere-se à pasta antiga: volta à página por omissão (Instâncias).
    if (ctx.repo && location.hash !== '#/instances') {
      history.replaceState(null, '', location.pathname + location.search + '#/instances');
      lastHash = location.hash;
    }
    ctx.storage = storage; ctx.demo = !!demo; ctx.readOnly = !!storage.readOnly; ctx.dirty = false;
    ctx.repo = new WF.repo.Repo(storage);
    paintHeader();
    return route();
  }

  ctx.use = use;
  ctx.paintHeader = paintHeader;

  async function pick() {
    try { await use(await S.pickFolder()); }
    catch (e) { if (e.name !== 'AbortError') ui.toast(e.message, 'error'); }
  }

  async function pickDocs() { if (await ui.docs.pick()) paintHeader(); }
  async function pickContractMgr() { if (await ui.contractmgr.pick()) paintHeader(); }

  function fileInput(label) {
    return h('label', { class: 'btn file' }, label,
      h('input', { type: 'file', webkitdirectory: true, hidden: true, onchange: function (e) {
        if (e.target.files.length) use(new S.ReadOnlyStorage(e.target.files));
      } }));
  }

  function gate(pending) {
    lastPending = pending;
    ctx.repo = null; ctx.storage = null; paintHeader();
    WF.util.fill(app, h('div', { class: 'gate' },
      h('h1', null, t('Workflows BPMN')),
      h('p', null, t('Desenhe workflows em BPMN e acompanhe instâncias. Os dados ficam em ficheiros de texto (.toml e .bpmn) numa pasta do seu computador; não há servidor nem base de dados.')),
      pending && h('p', null, h('button', { class: 'primary', onclick: async function () {
        try { await use(await S.grantFolder(pending)); } catch (e) { ui.toast(e.message, 'error'); }
      } }, t('Reabrir pasta «{name}»', { name: pending.name }))),
      S.canPick ? h('p', null, h('button', { class: pending ? '' : 'primary', onclick: pick }, t('Escolher pasta de dados…')),
          h('span', { class: 'muted' }, t(' (Chrome, Edge)'))) :
        h('div', null,
          h('p', { class: 'banner warn' }, t('Este browser não permite gravar em pastas locais. A pasta é aberta só para leitura; para editar use Chrome ou Edge.')),
          h('p', null, fileInput(t('Abrir pasta (só leitura)…')))),
      h('p', null, h('a', { href: '?demo' }, t('Experimentar com dados de demonstração')))));
  }

  // Cada página pode definir ctx.cleanup (ao sair) e ctx.afterMount (depois de inserida no DOM).
  async function route() {
    if (!ctx.repo) return;
    var my = ++token;
    if (ctx.cleanup) { try { ctx.cleanup(); } catch (e) { console.error(e); } }
    ctx.cleanup = null; ctx.afterMount = null; ctx.dirty = false;
    var r = ui.router.parse(location.hash);
    var page = { home: ui.home, instances: ui.instances, tasks: ui.tasks, users: ui.users, workflow: ui.workflow, edit: ui.designer, instance: ui.instance }[r.name];
    var box = h('div', { class: 'page' });
    await ui.people.load(ctx.repo);
    // feriados para as fórmulas; com o ficheiro ilegível não há nenhum (a página Definições mostra o erro)
    try { WF.formula.setHolidays(ctx.repo ? (await ctx.repo.loadSettings()).holidays : []); }
    catch (e) { WF.formula.setHolidays([]); }
    if (my !== token) return;
    if (peopleKey() !== peopleShown) paintHeader();
    try {
      if (!page) throw new Error(t('Página não encontrada.'));
      await page(box, ctx, r.params);
    } catch (e) {
      console.error(e);
      box.replaceChildren(h('p', { class: 'crumbs' }, h('a', { href: '#/' }, t('‹ Workflows'))), h('div', { class: 'banner error' }, e.message || String(e)));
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
      var go = await ui.confirm({ title: t('Alterações por gravar'), message: t('Há alterações ao workflow que não foram gravadas. Sair sem gravar?'), ok: t('Sair sem gravar'), danger: true });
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
      if (await ctx.repo.changedOnDisk()) { ui.toast(t('Ficheiros alterados no disco; vista atualizada.')); route(); }
    } catch (e) { /* ignora */ }
  });

  /* Nova versão da aplicação: boot/sw-register.js avisa (evento `wf-update`) quando o service worker traz outra versão.
   * No ecrã de entrada, sem pasta aberta, a página recarrega logo (uma vez por versão, para nunca entrar em ciclo).
   * Com uma pasta aberta mostra um aviso com «Recarregar»; o `beforeunload` acima protege alterações por gravar. */
  var updateBox = document.getElementById('update'), updateReady = false;
  function paintUpdate() {
    if (!updateReady || !updateBox) return;
    WF.util.fill(updateBox, h('p', { class: 'banner update', role: 'status' },
      h('strong', null, t('Há uma nova versão da aplicação.')), ' ', t('Recarregue a página para a usar.'), ' ',
      h('button', { onclick: function () { location.reload(); } }, t('Recarregar'))));
  }
  document.addEventListener('wf-update', function (e) {
    var build = (e.detail && e.detail.build) || '', seen = '';
    try { seen = sessionStorage.getItem('wf.update'); sessionStorage.setItem('wf.update', build); } catch (err) { seen = build; }
    if (!ctx.repo && seen !== build && !document.querySelector('dialog[open]')) { location.reload(); return; }
    updateReady = true; paintUpdate();
  });

  (async function start() {
    // Página por omissão: Instâncias (a lista de workflows está em #/)
    if (!location.hash) { history.replaceState(null, '', location.pathname + location.search + '#/instances'); lastHash = location.hash; }
    await Promise.all([ui.docs.load(), ui.contractmgr.load()]);
    paintHeader();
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
