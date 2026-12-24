/*
 * Pessoas: lista de utilizadores da pasta (users.toml), utilizador atual deste browser, etiquetas e filtros.
 * «Eu» é só uma preferência para filtrar; não é autenticação nem controla acessos.
 */
(function () {
  var h = WF.util.h, ui = WF.ui, t = WF.i18n.t;
  var KEY = 'wabs.user', list = [], deps = [];

  function find(id) { return list.filter(function (u) { return u.id === id; })[0]; }
  function stored() { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } }

  var P = ui.people = {
    list: function () { return list.slice(); },
    set: function (users, departments) {
      function byName(a, b) { return WF.util.compareValues(a.name, b.name); }
      list = users.slice().sort(byName);
      deps = (departments || []).slice().sort(byName);
    },
    departments: function () { return deps.slice(); },
    departmentName: function (id) { var d = deps.filter(function (x) { return x.id === id; })[0]; return d ? d.name : t('{id} (removido)', { id: id }); },
    departmentNames: function (ids) { return (ids || []).map(P.departmentName).join(', '); },
    // Ids dos utilizadores que podem ser responsáveis numa atividade destes departamentos.
    // null = sem restrição (nenhum departamento indicado, ou já nenhum deles existe)
    candidates: function (depIds) {
      var found = deps.filter(function (d) { return (depIds || []).indexOf(d.id) >= 0; });
      if (!found.length) return null;
      return list.map(function (u) { return u.id; }).filter(function (id) { return found.some(function (d) { return d.members.indexOf(id) >= 0; }); });
    },
    // Lê users.toml; com o ficheiro ilegível fica sem utilizadores (a página Utilizadores mostra o erro)
    load: async function (repo) {
      try { P.set(await repo.loadUsers(), await repo.loadDepartments()); } catch (e) { console.error(e); P.set([]); }
    },
    // '' se não escolhido, ou se não existir nesta pasta
    me: function () { var id = stored(); return find(id) ? id : ''; },
    setMe: function (id) { try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY); } catch (e) { /* sem armazenamento */ } },
    name: function (id) { var u = find(id); return u ? u.name : t('{id} (removido)', { id: id }); },
    names: function (ids) { return (ids || []).map(P.name).join(', '); }
  };

  // Etiquetas com os nomes («Sem responsável» se não houver ninguém)
  P.tags = function (ids) {
    if (!ids || !ids.length) return h('span', { class: 'muted small' }, t('Sem responsável'));
    var me = P.me();
    return h('span', { class: 'people' }, ids.map(function (id) {
      return h('span', { class: 'person' + (id === me ? ' me' : '') + (find(id) ? '' : ' gone') }, P.name(id));
    }));
  };

  // Caixas de seleção; onchange(ids) a cada alteração. Ids desconhecidos continuam visíveis, para poderem ser retirados.
  // `depIds`: departamentos da atividade; só os seus membros são oferecidos (os já escolhidos continuam visíveis)
  P.checks = function (ids, disabled, onchange, depIds) {
    var cur = (ids || []).slice();
    var allowed = P.candidates(depIds);
    var all = allowed || list.map(function (u) { return u.id; });
    all = all.concat(cur.filter(function (id) { return all.indexOf(id) < 0; }));
    if (!all.length && allowed) return h('p', { class: 'muted small' }, t('Os departamentos desta atividade não têm utilizadores.') + ' ', h('a', { href: ui.router.href('users') }, t('Gerir utilizadores')));
    if (!all.length) return h('p', { class: 'muted small' }, t('Ainda não há utilizadores nesta pasta.') + ' ', h('a', { href: ui.router.href('users') }, t('Gerir utilizadores')));
    return h('div', { class: 'people-checks' }, all.map(function (id) {
      return h('label', null, h('input', { type: 'checkbox', value: id, checked: cur.indexOf(id) >= 0, disabled: !!disabled, onchange: function (e) {
        cur = cur.filter(function (x) { return x !== id; });
        if (e.target.checked) cur.push(id);
        onchange(cur.slice());
      } }), P.name(id), allowed && find(id) && allowed.indexOf(id) < 0 && h('span', { class: 'muted small' }, t('(fora dos departamentos)')));
    }));
  };

  // Caixas de seleção dos departamentos; ids desconhecidos continuam visíveis, para poderem ser retirados
  P.departmentChecks = function (ids, disabled, onchange) {
    var cur = (ids || []).slice();
    var all = deps.map(function (d) { return d.id; });
    all = all.concat(cur.filter(function (x) { return all.indexOf(x) < 0; }));
    if (!all.length) return h('p', { class: 'muted small' }, t('Ainda não há departamentos nesta pasta.') + ' ', h('a', { href: ui.router.href('users') }, t('Gerir utilizadores')));
    return h('div', { class: 'people-checks' }, all.map(function (dep) {
      return h('label', null, h('input', { type: 'checkbox', value: dep, 'data-department': dep, checked: cur.indexOf(dep) >= 0, disabled: !!disabled, onchange: function (e) {
        cur = cur.filter(function (x) { return x !== dep; });
        if (e.target.checked) cur.push(dep);
        onchange(cur.slice());
      } }), P.departmentName(dep));
    }));
  };

  // Filtro por pessoa: '' (todos), 'me', 'none' (sem responsável) ou 'u:<id>'
  P.options = function (selected) {
    var me = P.me(), o = [['', t('Todas as pessoas')]];
    if (me) o.push(['me', t('Eu ({name})', { name: P.name(me) })]);
    o.push(['none', t('Sem responsável')]);
    list.forEach(function (u) { if (u.id !== me) o.push(['u:' + u.id, u.name]); });
    return o.map(function (x) { return h('option', { value: x[0], selected: x[0] === selected }, x[1]); });
  };
  P.match = function (filter, ids) {
    if (!filter) return true;
    if (filter === 'none') return !ids.length;
    return ids.indexOf(filter === 'me' ? P.me() : filter.slice(2)) >= 0;
  };
  // Instância com alguma tarefa atual que corresponda ao filtro?
  P.matchInstance = function (filter, d, al) {
    return !filter || WF.engine.tasks(d, al).some(function (k) { return P.match(filter, k.assignees); });
  };
  P.filter = function (selected, onchange) {
    return h('select', { 'data-filter': 'person', 'aria-label': t('Responsáveis'), onchange: function (e) { onchange(e.target.value); } }, P.options(selected));
  };
})();
