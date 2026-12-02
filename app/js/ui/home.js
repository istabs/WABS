/* #/ — lista de workflows */
(function () {
  var h = WF.util.h, ui = WF.ui;

  ui.home = async function (el, ctx) {
    var repo = ctx.repo;
    var rows = await repo.listWorkflows();

    async function create() {
      var name = await ui.prompt({ title: 'Novo workflow', label: 'Nome', ok: 'Criar' });
      if (!name) return;
      try {
        var wf = await repo.createWorkflow(name);
        location.hash = ui.router.href('edit', { wf: wf.id });
      } catch (e) { ui.toast(e.message, 'error'); }
    }

    async function remove(row) {
      var n = row.instanceCount;
      var ok = await ui.confirm({
        title: 'Apagar workflow', danger: true, ok: 'Apagar',
        message: 'Apagar «' + (row.wf ? row.wf.name : row.id) + '»' +
          (n ? ' e as suas ' + n + (n === 1 ? ' instância' : ' instâncias') : '') + '? Os ficheiros são removidos da pasta.'
      });
      if (!ok) return;
      try { await repo.deleteWorkflow(row.id); ui.toast('Workflow apagado.'); ctx.refresh(); }
      catch (e) { ui.toast(e.message, 'error'); }
    }

    WF.util.fill(el,
      h('div', { class: 'page-head' },
        h('h1', null, 'Workflows'),
        !ctx.readOnly && h('button', { class: 'primary', onclick: create }, 'Novo workflow')),
      rows.length ? h('table', { class: 'list' },
        h('thead', null, h('tr', null, h('th', null, 'Nome'), h('th', null, 'Descrição'), h('th', { class: 'num' }, 'Instâncias'), h('th', null, ''))),
        h('tbody', null, rows.map(function (row) {
          if (row.error) return h('tr', { class: 'bad' }, h('td', null, row.id), h('td', { colspan: 2 }, 'Ficheiro inválido: ' + row.error), h('td', null, ''));
          return h('tr', { class: 'click', onclick: function () { location.hash = ui.router.href('workflow', { wf: row.id }); } },
            h('td', null, h('a', { href: ui.router.href('workflow', { wf: row.id }) }, row.wf.name || row.id)),
            h('td', { class: 'muted' }, row.wf.description),
            h('td', { class: 'num' }, String(row.instanceCount)),
            h('td', { class: 'actions' }, !ctx.readOnly && h('button', { class: 'link danger', onclick: function (e) { e.stopPropagation(); remove(row); } }, 'Apagar')));
        }))) :
        h('p', { class: 'empty' }, 'Ainda não há workflows nesta pasta.' + (ctx.readOnly ? '' : ' Crie o primeiro com «Novo workflow».'))
    );
  };
})();
