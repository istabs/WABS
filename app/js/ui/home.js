/* #/ — lista de workflows */
(function () {
  var h = WF.util.h, ui = WF.ui, t = WF.i18n.t;

  // Separadores de entrada: instâncias (#/instances), tarefas (#/tasks), workflows (#/) e utilizadores (#/users)
  ui.entryTabs = function (active) {
    return h('nav', { class: 'tabs' },
      h('a', { class: active === 'instances' ? 'on' : '', href: ui.router.href('instances') }, t('Instâncias')),
      h('a', { class: active === 'tasks' ? 'on' : '', href: ui.router.href('tasks') }, t('Tarefas')),
      h('a', { class: active === 'workflows' ? 'on' : '', href: ui.router.href('home') }, t('Workflows')),
      h('a', { class: active === 'users' ? 'on' : '', href: ui.router.href('users') }, t('Utilizadores')));
  };

  var sort = [{ key: 'name', dir: 'asc' }];   // mantém-se entre visitas (dentro de cada pasta)

  ui.home = async function (el, ctx) {
    var repo = ctx.repo;
    var rows = await repo.listWorkflows();

    async function create() {
      var name = await ui.prompt({ title: t('Novo workflow'), label: t('Nome'), ok: t('Criar') });
      if (!name) return;
      try {
        var wf = await repo.createWorkflow(name);
        location.hash = ui.router.href('edit', { wf: wf.id });
      } catch (e) { ui.toast(e.message, 'error'); }
    }

    async function clone(row) {
      var name = await ui.prompt({ title: t('Clonar workflow'), label: t('Nome'), value: t('{name} (cópia)', { name: row.wf.name || row.id }), ok: t('Clonar') });
      if (!name) return;
      try {
        var wf = await repo.cloneWorkflow(row.id, name);
        ui.toast(t('Workflow clonado.'));
        location.hash = ui.router.href('edit', { wf: wf.id });
      } catch (e) { ui.toast(e.message, 'error'); }
    }

    async function remove(row) {
      var n = row.instanceCount, nm = row.wf ? row.wf.name : row.id;
      var ok = await ui.confirm({
        title: t('Apagar workflow'), danger: true, ok: t('Apagar'),
        message: n === 0 ? t('Apagar «{name}»? Os ficheiros são removidos da pasta.', { name: nm })
          : n === 1 ? t('Apagar «{name}» e a sua instância? Os ficheiros são removidos da pasta.', { name: nm })
          : t('Apagar «{name}» e as suas {n} instâncias? Os ficheiros são removidos da pasta.', { name: nm, n: n })
      });
      if (!ok) return;
      try { await repo.deleteWorkflow(row.id); ui.toast(t('Workflow apagado.')); ctx.refresh(); }
      catch (e) { ui.toast(e.message, 'error'); }
    }

    rows.forEach(function (r) { r.folder = r.wf && r.wf.path ? r.wf.path : []; });
    var columns = {
      folder: { label: function () { return t('Pasta'); }, value: function (r) { return r.folder; } },
      name: { label: function () { return t('Nome'); }, value: function (r) { return r.wf ? (r.wf.name || r.id) : r.id; } },
      description: { label: function () { return t('Descrição'); }, value: function (r) { return r.wf ? r.wf.description : ''; } },
      instances: { label: function () { return t('Instâncias'); }, value: function (r) { return r.error ? null : r.instanceCount; } }
    };
    var thead = h('thead'), tbody = h('tbody');
    var table = h('table', { class: 'list' }, thead, tbody);
    function paint() {
      var ok = WF.util.multiSort(rows.filter(function (r) { return !r.error; }), [{ key: 'folder', dir: 'asc' }].concat(sort), columns);
      var shown = ok.concat(rows.filter(function (r) { return r.error; }));
      thead.replaceChildren(h('tr', null,
        ui.sortHeader(columns, 'name', sort, paint), ui.sortHeader(columns, 'description', sort, paint),
        ui.sortHeader(columns, 'instances', sort, paint, 'num'), h('th', null, '')));
      tbody.replaceChildren.apply(tbody, ui.groupedRows(shown, 4, true, function (row, depth) {
        if (row.error) return h('tr', { class: 'bad' }, h('td', null, row.id), h('td', { colspan: 2 }, t('Ficheiro inválido: {error}', { error: row.error })), h('td', null, ''));
        return h('tr', { class: 'click', onclick: function () { location.hash = ui.router.href('workflow', { wf: row.id }); } },
          h('td', { style: depth ? 'padding-left:' + (8 + depth * 18) + 'px' : null }, h('a', { href: ui.router.href('workflow', { wf: row.id }) }, row.wf.name || row.id)),
          h('td', { class: 'muted' }, row.wf.description),
          h('td', { class: 'num' }, String(row.instanceCount)),
          h('td', { class: 'actions' }, !ctx.readOnly && h('button', { class: 'link', onclick: function (e) { e.stopPropagation(); clone(row); } }, t('Clonar')), ' ', !ctx.readOnly && h('button', { class: 'link danger', onclick: function (e) { e.stopPropagation(); remove(row); } }, t('Apagar'))));
      }));
    }
    paint();

    WF.util.fill(el,
      ui.entryTabs('workflows'),
      h('div', { class: 'page-head' },
        h('h1', null, t('Workflows')),
        !ctx.readOnly && h('button', { class: 'primary', onclick: create }, t('Novo workflow'))),
      rows.length ? table : 
        h('p', { class: 'empty' }, ctx.readOnly ? t('Ainda não há workflows nesta pasta.') : t('Ainda não há workflows nesta pasta. Crie o primeiro com «Novo workflow».'))
    );
  };
})();
