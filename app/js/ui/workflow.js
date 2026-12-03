/* #/w/<id> — instâncias de um workflow */
(function () {
  var h = WF.util.h, ui = WF.ui, t = WF.i18n.t;

  // Rótulos de estado traduzidos no momento do acesso (a língua pode mudar em execução)
  var STATUS = {};
  Object.defineProperties(STATUS, {
    active: { enumerable: true, get: function () { return t('Em curso'); } },
    done: { enumerable: true, get: function () { return t('Concluída'); } },
    stuck: { enumerable: true, get: function () { return t('Bloqueada'); } },
    cancelled: { enumerable: true, get: function () { return t('Cancelada'); } }
  });
  ui.STATUS = STATUS;
  // Filtro de estado das listagens de instâncias: por omissão só as não concluídas (em curso e bloqueadas)
  ui.OPEN = 'open';
  ui.statusMatch = function (filter, status) {
    if (!filter) return true;
    if (filter === ui.OPEN) return status === 'active' || status === 'stuck';
    return status === filter;
  };
  ui.statusOptions = function (h, selected) {
    return [h('option', { value: ui.OPEN, selected: selected === ui.OPEN }, t('Aberto')),
      h('option', { value: '', selected: selected === '' }, t('Todos os estados'))]
      .concat(Object.keys(STATUS).map(function (k) { return h('option', { value: k, selected: selected === k }, STATUS[k]); }));
  };

  function fmt(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return isNaN(d) ? iso : d.toLocaleString(WF.i18n.locale(), { dateStyle: 'short', timeStyle: 'short' });
  }
  ui.fmtDate = fmt;

  ui.workflow = async function (el, ctx, params) {
    var repo = ctx.repo, id = params.wf;
    var loaded = await repo.loadWorkflow(id);
    var wf = loaded.wf, graph = loaded.graph;
    var insts = await repo.listInstances(id);

    var rows = insts.map(function (r) {
      if (r.error) return { id: r.id, error: r.error };
      var d = WF.engine.derive(graph, wf, r.inst);
      return {
        id: r.id, inst: r.inst, status: d.status, d: d,
        active: d.summary.active.map(function (a) { return d.nodes[a].name || a; })
      };
    });
    var state = { status: ui.OPEN, text: '' };

    async function create() {
      var title = await ui.prompt({ title: t('Nova instância de «{name}»', { name: wf.name || wf.id }), label: t('Título (ex.: nome do caso)'), ok: t('Criar') });
      if (!title) return;
      try {
        var inst = await repo.createInstance(id, title);
        location.hash = ui.router.href('instance', { wf: id, inst: inst.id });
      } catch (e) { ui.toast(e.message, 'error'); }
    }

    var tbody = h('tbody');
    var count = h('span', { class: 'muted' });
    function paint() {
      var q = state.text.toLowerCase();
      var shown = rows.filter(function (r) {
        if (r.error) return (!state.status || state.status === ui.OPEN) && !q;
        return ui.statusMatch(state.status, r.status) && (!q || r.inst.title.toLowerCase().indexOf(q) >= 0);
      });
      count.textContent = t('{shown} de {total}', { shown: shown.length, total: rows.length });
      tbody.replaceChildren.apply(tbody, shown.length ? shown.map(function (r) {
        if (r.error) return h('tr', { class: 'bad' }, h('td', null, r.id), h('td', { colspan: 5 }, t('Ficheiro inválido: {error}', { error: r.error })));
        return h('tr', { class: 'click', onclick: function () { location.hash = ui.router.href('instance', { wf: id, inst: r.id }); } },
          h('td', null, h('a', { href: ui.router.href('instance', { wf: id, inst: r.id }) }, r.inst.title || r.id)),
          h('td', null, h('span', { class: 'badge ' + r.status }, STATUS[r.status])),
          h('td', null, r.active.join(', ')),
          h('td', { class: 'num' }, r.d.summary.done + '/' + r.d.summary.activities),
          h('td', null, fmt(r.inst.updated)),
          h('td', { class: 'num' }, r.d.orphans.length ? h('span', { class: 'warn', title: t('Registos órfãos') }, '⚠ ' + r.d.orphans.length) : ''));
      }) : [h('tr', null, h('td', { colspan: 6, class: 'empty' }, rows.length ? t('Nenhuma instância corresponde ao filtro.') : t('Ainda não há instâncias.')))]);
    }

    var warnings = (graph ? graph.warnings : []).map(function (w) { return w.message; });
    if (loaded.missingDiagram) warnings.unshift(t('O ficheiro do diagrama (.bpmn) não existe; está a ser usado um diagrama mínimo.'));

    WF.util.fill(el,
      h('p', { class: 'crumbs' }, h('a', { href: '#/' }, t('Workflows')), ' › ', wf.name || wf.id),
      h('div', { class: 'page-head' },
        h('h1', null, wf.name || wf.id),
        h('div', { class: 'btns' },
          h('a', { class: 'btn', href: ui.router.href('edit', { wf: id }) }, ctx.readOnly ? t('Ver diagrama') : t('Desenhar')),
          !ctx.readOnly && h('button', { class: 'primary', onclick: create }, t('Nova instância')))),
      wf.description && h('p', { class: 'muted' }, wf.description),
      warnings.length > 0 && h('ul', { class: 'banner warn' }, warnings.map(function (m) { return h('li', null, m); })),
      h('div', { class: 'filters' },
        h('select', { onchange: function (e) { state.status = e.target.value; paint(); } }, ui.statusOptions(h, state.status)),
        h('input', { type: 'search', placeholder: t('Filtrar por título…'), oninput: function (e) { state.text = e.target.value; paint(); } }),
        count),
      h('table', { class: 'list' },
        h('thead', null, h('tr', null, [t('Título'), t('Estado'), t('Atividades ativas'), t('Concluídas'), t('Atualizada'), ''].map(function (c, i) {
          return h('th', { class: i === 3 || i === 5 ? 'num' : '' }, c);
        }))),
        tbody)
    );
    paint();
  };
})();
