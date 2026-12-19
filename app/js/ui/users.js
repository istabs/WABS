/* #/users — utilizadores da pasta de dados (users.toml) */
(function () {
  var h = WF.util.h, ui = WF.ui, t = WF.i18n.t;

  ui.users = async function (el, ctx) {
    var repo = ctx.repo;
    // Lido aqui (e não de ui.people) para um ficheiro ilegível dar erro em vez de ser substituído por uma lista vazia
    var users = await repo.loadUsers();

    async function save(next, msg) {
      var ok = await ui.saveWithConflict(function (force) { return repo.saveUsers(next, { force: force }); });
      if (ok) ui.toast(msg);
      await ctx.refresh();
    }
    function taken(name, except) {
      return users.some(function (u) { return u.id !== except && u.name.toLowerCase() === name.toLowerCase(); });
    }
    async function askName(title, ok, value, except) {
      var name = await ui.prompt({ title: title, label: t('Nome'), ok: ok, value: value || '' });
      if (!name) return null;
      if (taken(name, except)) { ui.toast(t('Já existe um utilizador com este nome.'), 'error'); return null; }
      return name;
    }

    async function add() {
      var name = await askName(t('Novo utilizador'), t('Criar'));
      if (!name) return;
      var id = WF.model.uniqueId(WF.util.slug(name) || 'utilizador', users.map(function (u) { return u.id; }));
      await save(users.concat({ id: id, name: name }), t('Utilizador criado.'));
    }
    async function rename(u) {
      var name = await askName(t('Mudar o nome'), t('Guardar'), u.name, u.id);
      if (!name || name === u.name) return;
      await save(users.map(function (x) { return x.id === u.id ? { id: x.id, name: name } : x; }), t('Nome alterado.'));
    }
    async function remove(u) {
      var ok = await ui.confirm({ title: t('Remover utilizador'), danger: true, ok: t('Remover'),
        message: t('Remover «{name}»? As atividades que lhe estão atribuídas não mudam: passam a mostrar «{id} (removido)».', { name: u.name, id: u.id }) });
      if (ok) await save(users.filter(function (x) { return x.id !== u.id; }), t('Utilizador removido.'));
    }

    var me = ui.people.me();
    var sorted = users.slice().sort(function (a, b) { return WF.util.compareValues(a.name, b.name); });
    WF.util.fill(el,
      ui.entryTabs('users'),
      h('div', { class: 'page-head' }, h('h1', null, t('Utilizadores')),
        !ctx.readOnly && h('button', { class: 'primary', 'data-act': 'add-user', onclick: add }, t('Novo utilizador'))),
      h('p', { class: 'muted' }, t('Pessoas a quem se podem atribuir atividades. Não há autenticação: qualquer pessoa com acesso à pasta vê e altera tudo.')),
      users.length ? h('table', { class: 'list' },
        h('thead', null, h('tr', null, h('th', null, t('Nome')), h('th', null, t('Identificador')), h('th'))),
        h('tbody', null, sorted.map(function (u) {
          return h('tr', { 'data-user': u.id },
            h('td', null, u.name, u.id === me && h('span', { class: 'person me' }, t('Eu'))),
            h('td', null, h('code', null, u.id)),
            h('td', { class: 'actions' },
              !ctx.readOnly && h('button', { class: 'link', onclick: function () { rename(u); } }, t('Mudar o nome')), ' ',
              !ctx.readOnly && h('button', { class: 'link danger', onclick: function () { remove(u); } }, t('Remover'))));
        }))) : h('p', { class: 'empty' }, t('Ainda não há utilizadores nesta pasta.')));
  };
})();
