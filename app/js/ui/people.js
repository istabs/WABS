/*
 * Pessoas: lista de utilizadores da pasta (users.toml), utilizador atual deste browser, etiquetas e filtros.
 * «Eu» é só uma preferência para filtrar; não é autenticação nem controla acessos.
 */
(function () {
  var h = WF.util.h, ui = WF.ui, t = WF.i18n.t;
  var KEY = 'wabs.user', list = [];

  function find(id) { return list.filter(function (u) { return u.id === id; })[0]; }
  function stored() { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } }

  var P = ui.people = {
    list: function () { return list.slice(); },
    set: function (users) { list = users.slice().sort(function (a, b) { return WF.util.compareValues(a.name, b.name); }); },
    // Lê users.toml; com o ficheiro ilegível fica sem utilizadores (a página Utilizadores mostra o erro)
    load: async function (repo) {
      try { P.set(await repo.loadUsers()); } catch (e) { console.error(e); P.set([]); }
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
  P.checks = function (ids, disabled, onchange) {
    var cur = (ids || []).slice();
    var all = list.map(function (u) { return u.id; });
    all = all.concat(cur.filter(function (id) { return all.indexOf(id) < 0; }));
    if (!all.length) return h('p', { class: 'muted small' }, t('Ainda não há utilizadores nesta pasta.') + ' ', h('a', { href: ui.router.href('users') }, t('Gerir utilizadores')));
    return h('div', { class: 'people-checks' }, all.map(function (id) {
      return h('label', null, h('input', { type: 'checkbox', value: id, checked: cur.indexOf(id) >= 0, disabled: !!disabled, onchange: function (e) {
        cur = cur.filter(function (x) { return x !== id; });
        if (e.target.checked) cur.push(id);
        onchange(cur.slice());
      } }), P.name(id));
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
