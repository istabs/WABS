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
  // Instante em que só o dia foi indicado: sem hora
  ui.fmtWhen = function (iso, dayOnly) { return dayOnly ? ui.fmtDay(WF.util.localDate(iso)) : fmt(iso); };
  // Dia 'AAAA-MM-DD' (sem hora) na língua atual
  ui.fmtDay = function (ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
    return m ? new Date(+m[1], m[2] - 1, +m[3]).toLocaleDateString(WF.i18n.locale(), { dateStyle: 'short' }) : '';
  };
  ui.today = function () { return WF.util.localDate(WF.util.nowIso()); };
  // Dias até ao prazo em texto: «faltam 3 dias», «vence hoje», «2 dias de atraso»
  ui.dueText = function (left) {
    if (left === 0) return t('vence hoje');
    if (left > 0) return left === 1 ? t('falta 1 dia') : t('faltam {n} dias', { n: left });
    return left === -1 ? t('1 dia de atraso') : t('{n} dias de atraso', { n: -left });
  };
  // Pior alerta de uma instância: 'late', 'risk' ou ''
  ui.alertLevel = function (al) { return !al ? '' : al.late.length ? 'late' : al.risk.length ? 'risk' : ''; };
  // Filtro de prazos das listagens
  ui.deadlineMatch = function (filter, al) {
    if (!filter) return true;
    if (!al) return false;
    if (filter === 'alert') return al.late.length + al.risk.length > 0;
    if (filter === 'late') return al.late.length > 0;
    if (filter === 'risk') return al.risk.length > 0;
    return !!al.next && !al.late.length && !al.risk.length; // 'ok'
  };
  ui.deadlineOptions = function (h, selected) {
    return [['', t('Todos os prazos')], ['alert', t('Em risco ou em atraso')], ['late', t('Em atraso')], ['risk', t('Em risco')], ['ok', t('Dentro do prazo')]]
      .map(function (o) { return h('option', { value: o[0], selected: selected === o[0] }, o[1]); });
  };
  // Nome de uma atividade ou decisão derivada, precedido dos sub-processos que a contêm: «S › atividade»
  ui.nodeName = function (d, id) {
    var out = [];
    for (var k = id; k; k = d.nodes[k].parent) out.unshift(d.nodes[k].name || k);
    return out.join(' › ');
  };

  /*
   * Atividades ativas de uma instância como etiquetas: nome + dias até ao prazo, com a cor do alerta
   * (vermelho = em atraso, amarelo = em risco, verde = dentro do prazo, neutro = sem prazo).
   * «*» marca um prazo estimado; «⏱» um evento de fronteira (timer) vencido por disparar.
   */
  ui.activeTags = function (h, d, al) {
    var timerOwner = {};
    Object.keys(al.timersDue).forEach(function (b) { timerOwner[d.nodes[b].attachedTo] = true; });
    return d.summary.active.map(function (id) {
      var n = d.nodes[id], dl = n.deadline, level = al.byId[id] || (dl ? 'ok' : '');
      var tip = [];
      if (dl) tip.push(t('Prazo: {date}', { date: ui.fmtDay(dl.due) }) + (dl.estimated ? ' ' + t('(estimado)') : ''));
      if (n.assignees.length) tip.push(t('Responsáveis: {names}', { names: ui.people.names(n.assignees) }));
      if (timerOwner[id]) tip.push(t('Evento de fronteira vencido, por disparar'));
      return h('span', { class: 'act-tag' + (level ? ' al-' + level : ''), title: tip.join('\n') || null },
        timerOwner[id] && '⏱ ', ui.nodeName(d, id),
        dl && al.left[id] != null && h('span', { class: 'act-due' }, ' · ' + ui.dueText(al.left[id]) + (dl.estimated ? '*' : '')));
    });
  };
  // Célula «Prazo»: o próximo prazo por cumprir (data, dias que faltam ou de atraso) e as contagens da instância
  ui.deadlineCell = function (h, d, al) {
    if (!al) return '';
    var late = al.late.length, risk = al.risk.length, doneLate = Object.keys(al.lateBy).length;
    if (!al.next && !late && !risk && !doneLate) return '';
    var nx = al.nextId && d.nodes[al.nextId];
    return h('div', { class: 'dl-box' },
      al.next && h('span', { class: 'dl-cell al-' + (al.byId[al.nextId] || 'ok'), title: nx ? (nx.name || al.nextId) + (nx.deadline.estimated ? ' ' + t('(estimado)') : '') : null },
        ui.fmtDay(al.next) + ' · ' + ui.dueText(al.left[al.nextId]) + (nx && nx.deadline.estimated ? '*' : '')),
      (late > 0 || risk > 0 || doneLate > 0) && h('div', { class: 'dl-counts small' },
        late > 0 && h('span', { class: 'al-late' }, t('{n} em atraso', { n: late })),
        risk > 0 && h('span', { class: 'al-risk' }, t('{n} em risco', { n: risk })),
        doneLate > 0 && h('span', { class: 'muted' }, t('{n} concluída(s) com atraso', { n: doneLate }))));
  };

  /* ---- edição direta nas listas: descrição e pasta, com um botão de edição na própria célula ---- */
  function editButton(label, onEdit) {
    return h('button', { type: 'button', class: 'link cell-edit', title: label, 'aria-label': label,
      onclick: function (e) { e.stopPropagation(); onEdit(); } }, '✎');
  }
  // r: linha da listagem ({id, inst, folder}); `repaint` volta a pintar a tabela depois de gravar
  ui.descriptionCell = function (ctx, r, wf, graph, repaint) {
    return h('td', null, h('div', { class: 'cell-edit-box' },
      h('span', { class: 'inst-desc' }, r.inst.description || ''),
      !ctx.readOnly && !r.inst.cancelled && editButton(t('Editar descrição'), async function () {
        var v = await ui.prompt({ title: t('Descrição de «{name}»', { name: r.inst.title || r.id }), label: t('Descrição'), value: r.inst.description || '', maxlength: 200, allowEmpty: true, ok: t('Guardar') });
        if (v === null) return;
        var next;
        try { next = WF.engine.actions.setDescription(graph, wf, r.inst, { description: v }); }
        catch (e) { ui.toast(e.message, 'error'); return; }
        if (next === r.inst) return;
        var saved = await ui.saveWithConflict(function (force) { return ctx.repo.saveInstance(next, { force: force }); }, ctx.refresh);
        if (saved) { r.inst = next; repaint(); }
      })));
  };
  ui.folderCell = function (ctx, r, wfId, repaint) {
    return h('td', { class: 'folder' }, h('div', { class: 'cell-edit-box' },
      h('span', null, ui.folderText(r.folder)),
      !ctx.readOnly && editButton(t('Mudar de pasta'), async function () {
        var f = await ui.askFolder(ctx.repo, wfId, { title: t('Mover instância'), ok: t('Mover'), value: r.folder.join('/') });
        if (f == null) return;
        try { r.folder = await ctx.repo.moveInstance(wfId, r.id, f); repaint(); ui.toast(t('Instância movida.')); }
        catch (e) { ui.toast(e.message, 'error'); }
      })));
  };

  ui.workflow = async function (el, ctx, params) {
    var repo = ctx.repo, id = params.wf;
    var loaded = await repo.loadWorkflow(id);
    var wf = loaded.wf, graph = loaded.graph;
    var insts = await repo.withCalled(await repo.listInstances(id), id, loaded);

    var today = ui.today();
    var rows = insts.map(function (r) {
      if (r.error) return { id: r.id, folder: r.folder || [], error: r.error };
      var d = WF.engine.derive(graph, wf, r.inst, r.called);
      return {
        id: r.id, folder: r.folder || [], inst: r.inst, status: d.status, d: d, al: WF.engine.alerts(d, today),
        active: d.summary.active.map(function (a) { return ui.nodeName(d, a); })
      };
    });
    var columns = {
      title: { label: function () { return t('Título'); }, value: function (r) { return r.inst ? (r.inst.title || r.id) : r.id; } },
      description: { label: function () { return t('Descrição'); }, value: function (r) { return r.inst && r.inst.description; } },
      folder: { label: function () { return t('Pasta'); }, value: function (r) { return r.folder; } },
      status: { label: function () { return t('Estado'); }, value: function (r) { return r.status; } },
      active: { label: function () { return t('Atividades ativas'); }, value: function (r) { return r.active && r.active.join(', '); } },
      deadline: { label: function () { return t('Prazo'); }, value: function (r) { return r.al && r.al.next; } },
      done: { label: function () { return t('Concluídas'); }, value: function (r) { return r.d && r.d.summary.done; } },
      updated: { label: function () { return t('Atualizada'); }, value: function (r) { return r.inst && r.inst.updated; } },
      created: { label: function () { return t('Criada'); }, value: function (r) { return r.inst && r.inst.created; } }
    };
    var hasFolders = rows.some(function (r) { return r.folder.length; });
    var state = { status: ui.OPEN, deadline: '', person: '', text: '', group: hasFolders, sort: [{ key: 'folder', dir: 'asc' }, { key: 'updated', dir: 'desc' }] };

    async function create() {
      var v = await ui.prompt({ title: t('Nova instância de «{name}»', { name: wf.name || wf.id }), label: t('Título (ex.: nome do caso)'), extraLabel: t('Descrição (opcional)'), ok: t('Criar') });
      if (!v) return;
      var folder = await ui.askFolder(repo, id, { title: t('Pasta da instância'), ok: t('Criar') });
      if (folder == null) return;
      try {
        var inst = await repo.createInstance(id, v.value, folder, v.extra);
        location.hash = ui.router.href('instance', { wf: id, inst: inst.id });
      } catch (e) { ui.toast(e.message, 'error'); }
    }

    var tbody = h('tbody'), thead = h('thead');
    var count = h('span', { class: 'muted' });
    function paint() {
      var q = state.text.toLowerCase();
      var shown = rows.filter(function (r) {
        if (r.error) return (!state.status || state.status === ui.OPEN) && !q && !state.deadline && !state.person;
        return ui.statusMatch(state.status, r.status) && ui.people.matchInstance(state.person, r.d, r.al) && ui.deadlineMatch(state.deadline, r.al) && (!q || (r.inst.title || r.id).toLowerCase().indexOf(q) >= 0 || (r.inst.description || '').toLowerCase().indexOf(q) >= 0 || ui.folderText(r.folder).toLowerCase().indexOf(q) >= 0);
      });
      shown = WF.util.multiSort(shown, state.sort, columns);
      if (sortBar) sortBar.refresh();
      count.textContent = t('{shown} de {total}', { shown: shown.length, total: rows.length });
      var keys = ['title', 'description', 'folder', 'status', 'active', 'deadline', 'done', 'updated'];
      thead.replaceChildren.apply(thead, [h('tr', null, keys.map(function (k) { return ui.sortHeader(columns, k, state.sort, paint, k === 'done' ? 'num' : ''); }).concat(h('th')))]);
      tbody.replaceChildren.apply(tbody, shown.length ? ui.groupedRows(shown, 9, state.group, function (r, depth) {
        var href = ui.router.href('instance', { wf: id, inst: r.id });
        if (r.error) return h('tr', { class: 'bad' }, h('td', null, r.id), h('td'), h('td', null, ui.folderText(r.folder)), h('td', { colspan: 6 }, t('Ficheiro inválido: {error}', { error: r.error })));
        return h('tr', { class: 'click' + (ui.alertLevel(r.al) ? ' al-' + ui.alertLevel(r.al) : ''), onclick: function () { location.hash = href; } },
          h('td', { style: depth ? 'padding-left:' + (8 + depth * 18) + 'px' : null }, h('a', { href: href }, r.inst.title || r.id)),
          ui.descriptionCell(ctx, r, wf, graph, paint),
          ui.folderCell(ctx, r, id, paint),
          h('td', null, h('span', { class: 'badge ' + r.status }, STATUS[r.status])),
          h('td', null, ui.activeTags(h, r.d, r.al)),
          h('td', null, ui.deadlineCell(h, r.d, r.al)),
          h('td', { class: 'num' }, r.d.summary.done + '/' + r.d.summary.activities),
          h('td', null, fmt(r.inst.updated)),
          h('td', { class: 'num' }, r.d.orphans.length ? h('span', { class: 'warn', title: t('Registos órfãos') }, '⚠ ' + r.d.orphans.length) : ''));
      }) : [h('tr', null, h('td', { colspan: 9, class: 'empty' }, rows.length ? t('Nenhuma instância corresponde ao filtro.') : t('Ainda não há instâncias.')))]);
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
        h('select', { 'data-filter': 'deadline', onchange: function (e) { state.deadline = e.target.value; paint(); } }, ui.deadlineOptions(h, state.deadline)),
        ui.people.filter(state.person, function (v) { state.person = v; paint(); }),
        h('input', { type: 'search', placeholder: t('Filtrar por título ou pasta…'), oninput: function (e) { state.text = e.target.value; paint(); } }),
        h('label', null, h('input', { type: 'checkbox', checked: state.group, onchange: function (e) { state.group = e.target.checked; paint(); } }), ' ', t('Agrupar por pastas')),
        count),
      sortBar,
      h('table', { class: 'list' }, thead, tbody)
    );
    paint();
  };
})();
