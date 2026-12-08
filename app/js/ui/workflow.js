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
  // Dia 'AAAA-MM-DD' (sem hora) na língua atual
  ui.fmtDay = function (ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
    return m ? new Date(+m[1], m[2] - 1, +m[3]).toLocaleDateString(WF.i18n.locale(), { dateStyle: 'short' }) : '';
  };
  ui.today = function () { return WF.util.localDate(WF.util.nowIso()); };
  // Atividades ativas como etiquetas coloridas pelo alerta (atraso/risco); ids = [id], names = {id: nome}
  ui.activeTags = function (h, ids, names, al) {
    var out = [];
    ids.forEach(function (id, i) {
      if (i) out.push(', ');
      out.push(h('span', { class: 'act-tag' + (al && al.byId[id] ? ' al-' + al.byId[id] : '') }, names[id] || id));
    });
    return out;
  };
  // Célula «Prazo»: próximo prazo por cumprir e contagem de atrasos/riscos
  ui.deadlineCell = function (h, al) {
    if (!al || (!al.next && !al.late.length && !al.risk.length)) return '';
    var worst = al.late.length ? 'late' : al.risk.length ? 'risk' : '';
    return h('span', { class: worst ? 'al-' + worst + ' dl-cell' : 'dl-cell' }, al.next ? ui.fmtDay(al.next) : '',
      al.late.length > 0 && h('span', { class: 'small' }, ' · ' + t('{n} em atraso', { n: al.late.length })),
      al.risk.length > 0 && h('span', { class: 'small' }, ' · ' + t('{n} em risco', { n: al.risk.length })));
  };

  ui.workflow = async function (el, ctx, params) {
    var repo = ctx.repo, id = params.wf;
    var loaded = await repo.loadWorkflow(id);
    var wf = loaded.wf, graph = loaded.graph;
    var insts = await repo.listInstances(id);

    var today = ui.today();
    var rows = insts.map(function (r) {
      if (r.error) return { id: r.id, folder: r.folder || [], error: r.error };
      var d = WF.engine.derive(graph, wf, r.inst);
      return {
        id: r.id, folder: r.folder || [], inst: r.inst, status: d.status, d: d, al: WF.engine.alerts(d, today),
        active: d.summary.active.map(function (a) { return d.nodes[a].name || a; })
      };
    });
    var names = {};
    Object.keys(graph.nodes).forEach(function (k) { names[k] = graph.nodes[k].name; });
    var columns = {
      title: { label: function () { return t('Título'); }, value: function (r) { return r.inst ? (r.inst.title || r.id) : r.id; } },
      folder: { label: function () { return t('Pasta'); }, value: function (r) { return r.folder; } },
      status: { label: function () { return t('Estado'); }, value: function (r) { return r.status; } },
      active: { label: function () { return t('Atividades ativas'); }, value: function (r) { return r.active && r.active.join(', '); } },
      deadline: { label: function () { return t('Prazo'); }, value: function (r) { return r.al && r.al.next; } },
      done: { label: function () { return t('Concluídas'); }, value: function (r) { return r.d && r.d.summary.done; } },
      updated: { label: function () { return t('Atualizada'); }, value: function (r) { return r.inst && r.inst.updated; } },
      created: { label: function () { return t('Criada'); }, value: function (r) { return r.inst && r.inst.created; } }
    };
    var hasFolders = rows.some(function (r) { return r.folder.length; });
    var state = { status: ui.OPEN, text: '', group: hasFolders, sort: [{ key: 'folder', dir: 'asc' }, { key: 'updated', dir: 'desc' }] };

    async function create() {
      var title = await ui.prompt({ title: t('Nova instância de «{name}»', { name: wf.name || wf.id }), label: t('Título (ex.: nome do caso)'), ok: t('Criar') });
      if (!title) return;
      var folder = await ui.askFolder(repo, id, { title: t('Pasta da instância'), ok: t('Criar') });
      if (folder == null) return;
      try {
        var inst = await repo.createInstance(id, title, folder);
        location.hash = ui.router.href('instance', { wf: id, inst: inst.id });
      } catch (e) { ui.toast(e.message, 'error'); }
    }

    var tbody = h('tbody'), thead = h('thead');
    var count = h('span', { class: 'muted' });
    function paint() {
      var q = state.text.toLowerCase();
      var shown = rows.filter(function (r) {
        if (r.error) return (!state.status || state.status === ui.OPEN) && !q;
        return ui.statusMatch(state.status, r.status) && (!q || (r.inst.title || r.id).toLowerCase().indexOf(q) >= 0 || ui.folderText(r.folder).toLowerCase().indexOf(q) >= 0);
      });
      shown = WF.util.multiSort(shown, state.sort, columns);
      if (sortBar) sortBar.refresh();
      count.textContent = t('{shown} de {total}', { shown: shown.length, total: rows.length });
      var keys = ['title', 'folder', 'status', 'active', 'deadline', 'done', 'updated'];
      thead.replaceChildren.apply(thead, [h('tr', null, keys.map(function (k) { return ui.sortHeader(columns, k, state.sort, paint, k === 'done' ? 'num' : ''); }).concat(h('th')))]);
      tbody.replaceChildren.apply(tbody, shown.length ? ui.groupedRows(shown, 8, state.group, function (r, depth) {
        var href = ui.router.href('instance', { wf: id, inst: r.id });
        if (r.error) return h('tr', { class: 'bad' }, h('td', null, r.id), h('td', null, ui.folderText(r.folder)), h('td', { colspan: 6 }, t('Ficheiro inválido: {error}', { error: r.error })));
        return h('tr', { class: 'click', onclick: function () { location.hash = href; } },
          h('td', { style: depth ? 'padding-left:' + (8 + depth * 18) + 'px' : null }, h('a', { href: href }, r.inst.title || r.id)),
          h('td', { class: 'folder' }, ui.folderText(r.folder)),
          h('td', null, h('span', { class: 'badge ' + r.status }, STATUS[r.status])),
          h('td', null, ui.activeTags(h, r.d.summary.active, names, r.al)),
          h('td', null, ui.deadlineCell(h, r.al)),
          h('td', { class: 'num' }, r.d.summary.done + '/' + r.d.summary.activities),
          h('td', null, fmt(r.inst.updated)),
          h('td', { class: 'num' }, r.d.orphans.length ? h('span', { class: 'warn', title: t('Registos órfãos') }, '⚠ ' + r.d.orphans.length) : ''));
      }) : [h('tr', null, h('td', { colspan: 8, class: 'empty' }, rows.length ? t('Nenhuma instância corresponde ao filtro.') : t('Ainda não há instâncias.')))]);
    }

    var sortBar = ui.sortBar(columns, state.sort, paint);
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
        h('input', { type: 'search', placeholder: t('Filtrar por título ou pasta…'), oninput: function (e) { state.text = e.target.value; paint(); } }),
        h('label', null, h('input', { type: 'checkbox', checked: state.group, onchange: function (e) { state.group = e.target.checked; paint(); } }), ' ', t('Agrupar por pastas')),
        count),
      sortBar,
      h('table', { class: 'list' }, thead, tbody)
    );
    paint();
  };
})();
