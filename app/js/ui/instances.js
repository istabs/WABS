/* #/instances — lista de todas as instâncias, com o workflow que implementam */
(function () {
  var h = WF.util.h, ui = WF.ui, t = WF.i18n.t;

  var collapsed = {};   // nós recolhidos da árvore; mantém-se entre visitas
  var hiddenWf = {};    // workflows excluídos pelo filtro da hierarquia

  ui.instances = async function (el, ctx) {
    var all = await ctx.repo.listAllInstances();
    var today = ui.today();
    var rows = all.map(function (r) {
      var wfName = r.wf ? (r.wf.name || r.wfId) : r.wfId;
      var wfPath = r.wf && r.wf.path ? r.wf.path : [];
      if (r.error || !r.graph) return { wfId: r.wfId, wfName: wfName, wfPath: wfPath, id: r.id, folder: r.folder || [], error: r.error || r.wfError };
      var d = WF.engine.derive(r.graph, r.wf, r.inst, r.called);
      return {
        wfId: r.wfId, wfName: wfName, wfPath: wfPath, id: r.id, folder: r.folder || [], inst: r.inst, wf: r.wf, graph: r.graph, status: d.status, d: d, al: WF.engine.alerts(d, today),
        active: d.summary.active.map(function (a) { return ui.nodeName(d, a); })
      };
    });
    var wfs = {}, wfInfo = {};
    rows.forEach(function (r) { wfs[r.wfId] = r.wfName; wfInfo[r.wfId] = { id: r.wfId, name: r.wfName, path: r.wfPath }; });
    var columns = {
      title: { label: function () { return t('Instância'); }, value: function (r) { return r.inst ? (r.inst.title || r.id) : r.id; } },
      wf: { label: function () { return t('Workflow'); }, value: function (r) { return r.wfName; } },
      wfpath: { label: function () { return t('Hierarquia de workflows'); }, value: function (r) { return r.wfPath; } },
      description: { label: function () { return t('Descrição'); }, value: function (r) { return r.inst && r.inst.description; } },
      folder: { label: function () { return t('Pasta'); }, value: function (r) { return r.folder; } },
      status: { label: function () { return t('Estado'); }, value: function (r) { return r.status; } },
      active: { label: function () { return t('Atividades ativas'); }, value: function (r) { return r.active && r.active.join(', '); } },
      deadline: { label: function () { return t('Prazo'); }, value: function (r) { return r.al && r.al.next; } },
      done: { label: function () { return t('Concluídas'); }, value: function (r) { return r.d && r.d.summary.done; } },
      updated: { label: function () { return t('Atualizada'); }, value: function (r) { return r.inst && r.inst.updated; } },
      created: { label: function () { return t('Criada'); }, value: function (r) { return r.inst && r.inst.created; } }
    };
    var state = { status: ui.OPEN, deadline: '', person: '', wf: '', text: '', group: false, tree: true, sort: [{ key: 'updated', dir: 'desc' }] };
    var thead = h('thead'), tbody = h('tbody'), count = h('span', { class: 'muted' });

    function nHidden() { return Object.keys(hiddenWf).filter(function (k) { return hiddenWf[k] && wfInfo[k]; }).length; }
    // Cadeia de nós de uma instância: pastas do workflow > workflow > (pastas da instância)
    function chain(r) {
      return r.wfPath.map(function (s) { return { label: s }; }).concat([{ label: r.wfName, icon: 'workflow' }], state.group ? r.folder.map(function (s) { return { label: s }; }) : []);
    }
    function toggle(key) { if (collapsed[key]) delete collapsed[key]; else collapsed[key] = true; paint(); }
    function rowsOut(shown, rowFn) {
      if (state.tree) return ui.treeRows(shown, 10, chain, collapsed, toggle, rowFn);
      return ui.groupedRows(shown, 10, state.group, rowFn);
    }

    function paint() {
      var q = state.text.toLowerCase();
      var shown = rows.filter(function (r) {
        if (state.wf && r.wfId !== state.wf) return false;
        if (hiddenWf[r.wfId]) return false;
        if (r.error) return (!state.status || state.status === ui.OPEN) && !q && !state.deadline && !state.person;
        return ui.statusMatch(state.status, r.status) && ui.people.matchInstance(state.person, r.d, r.al) && ui.deadlineMatch(state.deadline, r.al) && (!q || (r.inst.title || r.id).toLowerCase().indexOf(q) >= 0 || (r.inst.description || '').toLowerCase().indexOf(q) >= 0 || ui.folderText(r.folder).toLowerCase().indexOf(q) >= 0);
      });
      var order = state.sort;
      if (state.tree) order = [{ key: 'wfpath', dir: 'asc' }, { key: 'wf', dir: 'asc' }].concat(state.group ? [{ key: 'folder', dir: 'asc' }] : [], state.sort);
      shown = WF.util.multiSort(shown, order, columns);
      treeBtns.hidden = !state.tree;
      filterBtn.textContent = t('Hierarquia…') + (nHidden() ? ' (' + (Object.keys(wfInfo).length - nHidden()) + '/' + Object.keys(wfInfo).length + ')' : '');
      filterBtn.classList.toggle('on', nHidden() > 0);
      if (sortBar) sortBar.refresh();
      count.textContent = t('{shown} de {total}', { shown: shown.length, total: rows.length });
      var keys = ['title', 'description', 'wf', 'folder', 'status', 'active', 'deadline', 'done', 'updated'];
      thead.replaceChildren(h('tr', null, keys.map(function (k) { return ui.sortHeader(columns, k, state.sort, paint, k === 'done' ? 'num' : ''); }), h('th')));
      tbody.replaceChildren.apply(tbody, shown.length ? rowsOut(shown, function (r, depth) {
        var wfLink = h('a', { href: ui.router.href('workflow', { wf: r.wfId }), onclick: function (e) { e.stopPropagation(); } }, r.wfName);
        if (r.error) return h('tr', { class: 'bad' }, h('td', null, r.id), h('td'), h('td', null, wfLink), h('td', null, ui.folderText(r.folder)), h('td', { colspan: 6 }, t('Ficheiro inválido: {error}', { error: r.error })));
        var href = ui.router.href('instance', { wf: r.wfId, inst: r.id });
        return h('tr', { class: 'click' + (ui.alertLevel(r.al) ? ' al-' + ui.alertLevel(r.al) : ''), onclick: function () { location.hash = href; } },
          h('td', { style: depth ? 'padding-left:' + (8 + depth * 18) + 'px' : null }, h('a', { href: href }, r.inst.title || r.id)),
          ui.descriptionCell(ctx, r, r.wf, r.graph, paint),
          h('td', null, wfLink),
          ui.folderCell(ctx, r, r.wfId, paint),
          h('td', null, h('span', { class: 'badge ' + r.status }, ui.STATUS[r.status])),
          h('td', null, ui.activeTags(h, r.d, r.al)),
          h('td', null, ui.deadlineCell(h, r.d, r.al)),
          h('td', { class: 'num' }, r.d.summary.done + '/' + r.d.summary.activities),
          h('td', null, ui.fmtDate(r.inst.updated)),
          h('td', { class: 'num' }, r.d.orphans.length ? h('span', { class: 'warn', title: t('Registos órfãos') }, '⚠ ' + r.d.orphans.length) : ''));
      }) : [h('tr', null, h('td', { colspan: 10, class: 'empty' }, rows.length ? t('Nenhuma instância corresponde ao filtro.') : t('Ainda não há instâncias.')))]);
    }

    var sortBar = ui.sortBar(columns, state.sort, paint);

    // Painel para escolher que ramos da hierarquia de workflows se veem
    var panel = h('div', { class: 'tree-filter', hidden: true });
    var filterBtn = h('button', { type: 'button', class: 'secondary', 'aria-expanded': 'false', onclick: function () {
      panel.hidden = !panel.hidden; filterBtn.setAttribute('aria-expanded', String(!panel.hidden)); if (!panel.hidden) drawPanel();
    } }, t('Hierarquia…'));
    function wfsUnder(prefix) {
      return Object.keys(wfInfo).map(function (k) { return wfInfo[k]; }).filter(function (w) {
        return prefix.every(function (s, i) { return w.path[i] === s; });
      });
    }
    function drawPanel() {
      var infos = Object.keys(wfInfo).map(function (k) { return wfInfo[k]; });
      infos.sort(function (a, b) { return WF.util.compareValues(a.path.concat(a.name), b.path.concat(b.name)); });
      var built = {}, root = h('ul', { class: 'tree-list' });
      function box(label, ws, icon, prefix) {
        var off = ws.filter(function (w) { return hiddenWf[w.id]; }).length;
        var cb = h('input', { type: 'checkbox', checked: off === 0, onchange: function (e) {
          ws.forEach(function (w) { if (e.target.checked) delete hiddenWf[w.id]; else hiddenWf[w.id] = true; });
          drawPanel(); paint();
        } });
        cb.indeterminate = off > 0 && off < ws.length;
        return h('label', null, cb, ui.icon(icon), label);
      }
      function ul(prefix) {
        var key = prefix.join('\u0001');
        if (!prefix.length) return root;
        if (built[key]) return built[key];
        var parent = ul(prefix.slice(0, -1)), inner = h('ul', { class: 'tree-list' });
        parent.append(h('li', null, box(prefix[prefix.length - 1], wfsUnder(prefix), 'folder', prefix), inner));
        return (built[key] = inner);
      }
      infos.forEach(function (w) {
        ul(w.path).append(h('li', null, box(w.name, [w], 'workflow', w.path)));
      });
      panel.replaceChildren(
        h('div', { class: 'tree-actions' },
          h('button', { type: 'button', class: 'link', onclick: function () { hiddenWf = {}; drawPanel(); paint(); } }, t('Todos')),
          h('button', { type: 'button', class: 'link', onclick: function () { infos.forEach(function (w) { hiddenWf[w.id] = true; }); drawPanel(); paint(); } }, t('Nenhum'))),
        root);
    }
    var treeBtns = h('span', { class: 'tree-btns' },
      h('button', { type: 'button', class: 'link', onclick: function () { ui.treeKeys(rows, chain).forEach(function (k) { delete collapsed[k]; }); paint(); } }, t('Expandir tudo')),
      h('button', { type: 'button', class: 'link', onclick: function () { ui.treeKeys(rows, chain).forEach(function (k) { collapsed[k] = true; }); paint(); } }, t('Recolher tudo')));
    WF.util.fill(el,
      ui.entryTabs('instances'),
      h('div', { class: 'page-head' }, h('h1', null, t('Instâncias'))),
      h('div', { class: 'filters' },
        h('select', { onchange: function (e) { state.wf = e.target.value; paint(); } },
          h('option', { value: '' }, t('Todos os workflows')),
          Object.keys(wfs).map(function (k) { return h('option', { value: k }, wfs[k]); })),
        h('select', { onchange: function (e) { state.status = e.target.value; paint(); } }, ui.statusOptions(h, state.status)),
        h('select', { 'data-filter': 'deadline', onchange: function (e) { state.deadline = e.target.value; paint(); } }, ui.deadlineOptions(h, state.deadline)),
        ui.people.filter(state.person, function (v) { state.person = v; paint(); }),
        h('input', { type: 'search', placeholder: t('Filtrar por nome ou pasta…'), oninput: function (e) { state.text = e.target.value; paint(); } }),
        h('label', null, h('input', { type: 'checkbox', checked: state.tree, onchange: function (e) { state.tree = e.target.checked; paint(); } }), ' ', t('Hierarquia de workflows')),
        h('label', null, h('input', { type: 'checkbox', checked: state.group, onchange: function (e) { state.group = e.target.checked; paint(); } }), ' ', t('Agrupar por pastas')),
        filterBtn, treeBtns, count),
      panel,
      sortBar,
      h('table', { class: 'list' }, thead, tbody));
    paint();
  };
})();
