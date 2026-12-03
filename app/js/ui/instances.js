/* #/instances — lista de todas as instâncias, com o workflow que implementam */
(function () {
  var h = WF.util.h, ui = WF.ui, t = WF.i18n.t;

  ui.instances = async function (el, ctx) {
    var all = await ctx.repo.listAllInstances();
    var rows = all.map(function (r) {
      var wfName = r.wf ? (r.wf.name || r.wfId) : r.wfId;
      if (r.error || !r.graph) return { wfId: r.wfId, wfName: wfName, id: r.id, error: r.error || r.wfError };
      var d = WF.engine.derive(r.graph, r.wf, r.inst);
      return {
        wfId: r.wfId, wfName: wfName, id: r.id, inst: r.inst, status: d.status, d: d,
        active: d.summary.active.map(function (a) { return d.nodes[a].name || a; })
      };
    });
    rows.sort(function (a, b) {
      var ta = a.inst ? a.inst.updated : '', tb = b.inst ? b.inst.updated : '';
      return ta < tb ? 1 : ta > tb ? -1 : 0;
    });
    var wfs = {};
    rows.forEach(function (r) { wfs[r.wfId] = r.wfName; });
    var state = { status: ui.OPEN, wf: '', text: '' };
    var tbody = h('tbody'), count = h('span', { class: 'muted' });

    function paint() {
      var q = state.text.toLowerCase();
      var shown = rows.filter(function (r) {
        if (state.wf && r.wfId !== state.wf) return false;
        if (r.error) return (!state.status || state.status === ui.OPEN) && !q;
        return ui.statusMatch(state.status, r.status) && (!q || (r.inst.title || r.id).toLowerCase().indexOf(q) >= 0);
      });
      count.textContent = t('{shown} de {total}', { shown: shown.length, total: rows.length });
      tbody.replaceChildren.apply(tbody, shown.length ? shown.map(function (r) {
        var wfLink = h('a', { href: ui.router.href('workflow', { wf: r.wfId }), onclick: function (e) { e.stopPropagation(); } }, r.wfName);
        if (r.error) return h('tr', { class: 'bad' }, h('td', null, r.id), h('td', null, wfLink), h('td', { colspan: 5 }, t('Ficheiro inválido: {error}', { error: r.error })));
        var href = ui.router.href('instance', { wf: r.wfId, inst: r.id });
        return h('tr', { class: 'click', onclick: function () { location.hash = href; } },
          h('td', null, h('a', { href: href }, r.inst.title || r.id)),
          h('td', null, wfLink),
          h('td', null, h('span', { class: 'badge ' + r.status }, ui.STATUS[r.status])),
          h('td', null, r.active.join(', ')),
          h('td', { class: 'num' }, r.d.summary.done + '/' + r.d.summary.activities),
          h('td', null, ui.fmtDate(r.inst.updated)),
          h('td', { class: 'num' }, r.d.orphans.length ? h('span', { class: 'warn', title: t('Registos órfãos') }, '⚠ ' + r.d.orphans.length) : ''));
      }) : [h('tr', null, h('td', { colspan: 7, class: 'empty' }, rows.length ? t('Nenhuma instância corresponde ao filtro.') : t('Ainda não há instâncias.')))]);
    }

    WF.util.fill(el,
      ui.entryTabs('instances'),
      h('div', { class: 'page-head' }, h('h1', null, t('Instâncias'))),
      h('div', { class: 'filters' },
        h('select', { onchange: function (e) { state.wf = e.target.value; paint(); } },
          h('option', { value: '' }, t('Todos os workflows')),
          Object.keys(wfs).map(function (k) { return h('option', { value: k }, wfs[k]); })),
        h('select', { onchange: function (e) { state.status = e.target.value; paint(); } }, ui.statusOptions(h, state.status)),
        h('input', { type: 'search', placeholder: t('Filtrar por nome…'), oninput: function (e) { state.text = e.target.value; paint(); } }),
        count),
      h('table', { class: 'list' },
        h('thead', null, h('tr', null, [t('Instância'), t('Workflow'), t('Estado'), t('Atividades ativas'), t('Concluídas'), t('Atualizada'), ''].map(function (c, i) {
          return h('th', { class: i === 4 ? 'num' : '' }, c);
        }))),
        tbody));
    paint();
  };
})();
