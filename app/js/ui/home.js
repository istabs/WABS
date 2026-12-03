/* #/ — lista de workflows */
(function () {
  var h = WF.util.h, ui = WF.ui, t = WF.i18n.t;

  // Separadores de entrada: por workflows (#/) ou por instâncias (#/instances)
  ui.entryTabs = function (active) {
    return h('nav', { class: 'tabs' },
      h('a', { class: active === 'workflows' ? 'on' : '', href: ui.router.href('home') }, t('Por workflows')),
      h('a', { class: active === 'instances' ? 'on' : '', href: ui.router.href('instances') }, t('Por instâncias')));
  };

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

    WF.util.fill(el,
      ui.entryTabs('workflows'),
      h('div', { class: 'page-head' },
        h('h1', null, t('Workflows')),
        !ctx.readOnly && h('button', { class: 'primary', onclick: create }, t('Novo workflow'))),
      rows.length ? h('table', { class: 'list' },
        h('thead', null, h('tr', null, h('th', null, t('Nome')), h('th', null, t('Descrição')), h('th', { class: 'num' }, t('Instâncias')), h('th', null, ''))),
        h('tbody', null, rows.map(function (row) {
          if (row.error) return h('tr', { class: 'bad' }, h('td', null, row.id), h('td', { colspan: 2 }, t('Ficheiro inválido: {error}', { error: row.error })), h('td', null, ''));
          return h('tr', { class: 'click', onclick: function () { location.hash = ui.router.href('workflow', { wf: row.id }); } },
            h('td', null, h('a', { href: ui.router.href('workflow', { wf: row.id }) }, row.wf.name || row.id)),
            h('td', { class: 'muted' }, row.wf.description),
            h('td', { class: 'num' }, String(row.instanceCount)),
            h('td', { class: 'actions' }, !ctx.readOnly && h('button', { class: 'link', onclick: function (e) { e.stopPropagation(); clone(row); } }, t('Clonar')), ' ', !ctx.readOnly && h('button', { class: 'link danger', onclick: function (e) { e.stopPropagation(); remove(row); } }, t('Apagar'))));
        }))) :
        h('p', { class: 'empty' }, ctx.readOnly ? t('Ainda não há workflows nesta pasta.') : t('Ainda não há workflows nesta pasta. Crie o primeiro com «Novo workflow».'))
    );
  };
})();
