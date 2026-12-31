/* #/tasks — o que há para fazer: uma linha por atividade ativa ou decisão pendente de todas as instâncias */
(function () {
  var h = WF.util.h, ui = WF.ui, t = WF.i18n.t;

  ui.tasks = async function (el, ctx) {
    var all = await ctx.repo.listAllInstances(), today = ui.today();
    var rows = [], wfs = {}, bad = 0;
    all.forEach(function (r) {
      if (r.error || !r.graph) { bad++; return; }
      var wfName = r.wf.name || r.wfId, d = WF.engine.derive(r.graph, r.wf, r.inst, r.called);
      WF.engine.tasks(d, WF.engine.alerts(d, today)).forEach(function (k) {
        wfs[r.wfId] = wfName;
        var name = k.name || (k.kind === 'decision' ? t('Decisão') : k.id);
        if (k.parent) name = ui.nodeName(d, k.parent) + ' › ' + name;
        rows.push({ task: k, name: name, wfId: r.wfId, wfName: wfName, id: r.id, title: r.inst.title || r.id });
      });
    });

    var columns = {
      name: { label: function () { return t('Tarefa'); }, value: function (r) { return r.name; } },
      title: { label: function () { return t('Instância'); }, value: function (r) { return r.title; } },
      wf: { label: function () { return t('Workflow'); }, value: function (r) { return r.wfName; } },
      people: { label: function () { return t('Responsáveis'); }, value: function (r) { return ui.people.names(r.task.assignees); } },
      deadline: { label: function () { return t('Prazo'); }, value: function (r) { return r.task.due; } }
    };
    var me = ui.people.me();
    var state = { person: me ? 'me' : '', deadline: '', wf: '', text: '', sort: [{ key: 'deadline', dir: 'asc' }] };
    var thead = h('thead'), tbody = h('tbody'), count = h('span', { class: 'muted' });

    // ui.deadlineMatch espera os alertas de uma instância: apresenta-se a tarefa na mesma forma
    function alertsOf(k) { return { late: k.level === 'late' ? [k.id] : [], risk: k.level === 'risk' ? [k.id] : [], next: k.due }; }

    function paint() {
      var q = state.text.toLowerCase();
      var shown = WF.util.multiSort(rows.filter(function (r) {
        return (!state.wf || r.wfId === state.wf) && ui.people.match(state.person, r.task.assignees) && ui.deadlineMatch(state.deadline, alertsOf(r.task)) &&
          (!q || r.name.toLowerCase().indexOf(q) >= 0 || r.title.toLowerCase().indexOf(q) >= 0);
      }), state.sort, columns);
      sortBar.refresh();
      count.textContent = t('{shown} de {total}', { shown: shown.length, total: rows.length });
      thead.replaceChildren(h('tr', null, Object.keys(columns).map(function (k) { return ui.sortHeader(columns, k, state.sort, paint); })));
      tbody.replaceChildren.apply(tbody, shown.length ? shown.map(function (r) {
        var k = r.task, href = ui.router.href('instance', { wf: r.wfId, inst: r.id });
        return h('tr', { class: 'click' + (k.level ? ' al-' + k.level : ''), 'data-task': k.id, onclick: function () { location.hash = href; } },
          h('td', null, h('a', { href: href }, (k.kind === 'decision' ? '◇ ' : '') + r.name)),
          h('td', null, r.title),
          h('td', null, h('a', { href: ui.router.href('workflow', { wf: r.wfId }), onclick: function (e) { e.stopPropagation(); } }, r.wfName)),
          h('td', null, ui.people.tags(k.assignees)),
          h('td', null, k.due && h('span', { class: 'dl-cell al-' + (k.level || 'ok'), title: k.estimated ? t('(estimado)') : null },
            ui.fmtDay(k.due) + (k.left != null ? ' · ' + ui.dueText(k.left) : '') + (k.estimated ? '*' : ''))));
      }) : [h('tr', null, h('td', { colspan: 5, class: 'empty' }, rows.length ? t('Nenhuma tarefa corresponde ao filtro.') : t('Não há nada para fazer.')))]);
    }

    var sortBar = ui.sortBar(columns, state.sort, paint);
    WF.util.fill(el,
      ui.entryTabs('tasks'),
      h('div', { class: 'page-head' }, h('h1', null, t('Tarefas'))),
      !me && h('p', { class: 'muted' }, ui.people.list().length
        ? t('Para ver só as suas tarefas, escolha quem é no cabeçalho.')
        : [t('Ainda não há utilizadores nesta pasta.') + ' ', h('a', { href: ui.router.href('users') }, t('Gerir utilizadores'))]),
      bad > 0 && h('div', { class: 'banner warn' }, t('{n} instância(s) com erro não aparecem aqui; veja a lista de instâncias.', { n: bad })),
      h('div', { class: 'filters' },
        ui.people.filter(state.person, function (v) { state.person = v; paint(); }),
        h('select', { onchange: function (e) { state.wf = e.target.value; paint(); } },
          h('option', { value: '' }, t('Todos os workflows')),
          Object.keys(wfs).map(function (k) { return h('option', { value: k }, wfs[k]); })),
        h('select', { 'data-filter': 'deadline', onchange: function (e) { state.deadline = e.target.value; paint(); } }, ui.deadlineOptions(h, state.deadline)),
        h('input', { type: 'search', placeholder: t('Filtrar por tarefa ou instância…'), oninput: function (e) { state.text = e.target.value; paint(); } }),
        count),
      sortBar,
      h('table', { class: 'list' }, thead, tbody));
    paint();
  };
})();
