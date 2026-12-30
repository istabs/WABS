/* #/users — definições da pasta de dados: utilizadores e departamentos (users.toml) e feriados (settings.toml) */
(function () {
  var h = WF.util.h, ui = WF.ui, t = WF.i18n.t;
  var usersOpen = false; // a lista de utilizadores começa fechada; mantém-se como ficar enquanto a página estiver aberta

  ui.users = async function (el, ctx) {
    var repo = ctx.repo;
    // Lido aqui (e não de ui.people) para um ficheiro ilegível dar erro em vez de ser substituído por uma lista vazia
    var users = await repo.loadUsers(), departments = await repo.loadDepartments(), settings = await repo.loadSettings();

    async function save(next, msg, nextDeps) {
      var ok = await ui.saveWithConflict(function (force) { return repo.saveUsers(next, { force: force, departments: nextDeps || departments }); });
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
      if (ok) await save(users.filter(function (x) { return x.id !== u.id; }), t('Utilizador removido.'),
        departments.map(function (d) { return Object.assign({}, d, { members: d.members.filter(function (m) { return m !== u.id; }) }); }));
    }

    /* ---------- departamentos ---------- */
    async function askDepartmentName(title, ok, value, except) {
      var name = await ui.prompt({ title: title, label: t('Nome'), ok: ok, value: value || '' });
      if (!name) return null;
      if (departments.some(function (d) { return d.id !== except && d.name.toLowerCase() === name.toLowerCase(); })) { ui.toast(t('Já existe um departamento com este nome.'), 'error'); return null; }
      return name;
    }
    function withDepartment(id, patch) { return departments.map(function (d) { return d.id === id ? Object.assign({}, d, patch) : d; }); }
    async function addDepartment() {
      var name = await askDepartmentName(t('Novo departamento'), t('Criar'));
      if (!name) return;
      var id = WF.model.uniqueId(WF.util.slug(name) || 'departamento', departments.map(function (d) { return d.id; }));
      await save(users, t('Departamento criado.'), departments.concat({ id: id, name: name, members: [] }));
    }
    async function renameDepartment(d) {
      var name = await askDepartmentName(t('Mudar o nome'), t('Guardar'), d.name, d.id);
      if (!name || name === d.name) return;
      await save(users, t('Nome alterado.'), withDepartment(d.id, { name: name }));
    }
    async function editMembers(d) {
      var next = d.members;
      ui.people.set(users, departments);
      var ok = await ui.confirm({ title: t('Membros de «{name}»', { name: d.name }), ok: t('Guardar'),
        body: ui.people.checks(d.members, false, function (ids) { next = ids; }) });
      if (ok) await save(users, t('Membros alterados.'), withDepartment(d.id, { members: next }));
    }
    async function removeDepartment(d) {
      var ok = await ui.confirm({ title: t('Remover departamento'), danger: true, ok: t('Remover'),
        message: t('Remover «{name}»? Os utilizadores mantêm-se. As atividades que o indicam passam a mostrar «{id} (removido)».', { name: d.name, id: d.id }) });
      if (ok) await save(users, t('Departamento removido.'), departments.filter(function (x) { return x.id !== d.id; }));
    }
    function departmentsOf(u) { return departments.filter(function (d) { return d.members.indexOf(u.id) >= 0; }).map(function (d) { return d.id; }); }
    async function editUserDepartments(u) {
      var next = departmentsOf(u);
      ui.people.set(users, departments);
      var ok = await ui.confirm({ title: t('Departamentos de «{name}»', { name: u.name }), ok: t('Guardar'),
        body: ui.people.departmentChecks(next, false, function (ids) { next = ids; }) });
      if (!ok) return;
      await save(users, t('Departamentos alterados.'), departments.map(function (d) {
        var members = d.members.filter(function (m) { return m !== u.id; }), was = members.length !== d.members.length, is = next.indexOf(d.id) >= 0;
        if (was === is) return d;   // sem mudança: mantém a ordem dos membros
        return Object.assign({}, d, { members: is ? members.concat(u.id) : members });
      }));
    }
    function departmentsSection() {
      var sortedDeps = departments.slice().sort(function (a, b) { return WF.util.compareValues(a.name, b.name); });
      return [
        h('div', { class: 'page-head' }, h('h2', null, t('Departamentos')),
          !ctx.readOnly && h('button', { class: 'primary', 'data-act': 'add-department', onclick: addDepartment }, t('Novo departamento'))),
        h('p', { class: 'muted' }, t('Grupos de utilizadores. Numa atividade com departamentos, só os seus membros podem ser escolhidos como responsáveis.')),
        sortedDeps.length ? h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, t('Nome')), h('th', null, t('Identificador')), h('th', null, t('Membros')), h('th'))),
          h('tbody', null, sortedDeps.map(function (d) {
            return h('tr', { 'data-department': d.id },
              h('td', null, d.name),
              h('td', null, h('code', null, d.id)),
              h('td', null, h('div', { class: 'cell-edit-box' },
                d.members.length ? h('span', null, ui.people.names(d.members)) : h('span', { class: 'muted' }, '—'),
                !ctx.readOnly && h('button', { type: 'button', class: 'link cell-edit', 'data-act': 'members', title: t('Editar membros'), 'aria-label': t('Editar membros'),
                  onclick: function () { editMembers(d); } }, '✎'))),
              h('td', { class: 'actions' }, !ctx.readOnly && [
                h('button', { class: 'link', onclick: function () { renameDepartment(d); } }, t('Mudar o nome')), ' ',
                h('button', { class: 'link danger', onclick: function () { removeDepartment(d); } }, t('Remover'))]));
          }))) : h('p', { class: 'empty' }, t('Ainda não há departamentos nesta pasta.'))];
    }

    /* ---------- feriados ---------- */
    var holidays = settings.holidays.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    async function saveHolidays(next, msg) {
      var ok = await ui.saveWithConflict(function (force) { return repo.saveSettings({ holidays: next }, { force: force }); });
      if (ok) ui.toast(msg);
      await ctx.refresh();
    }
    async function editHoliday(old) {
      var date = h('input', { type: 'date', name: 'date', value: old ? old.date : '', min: '1900-01-01', max: '9999-12-31' });
      var name = h('input', { type: 'text', name: 'name', value: old ? old.name : '' });
      var yearly = h('input', { type: 'checkbox', name: 'yearly', checked: !!(old && old.yearly) });
      var ok = await ui.confirm({ title: old ? t('Editar feriado') : t('Novo feriado'), ok: t('Guardar'), body: h('div', { class: 'holiday-form' },
        h('label', null, t('Data') + ' ', date), h('label', null, t('Nome') + ' ', name),
        h('label', null, yearly, ' ' + t('Repete-se todos os anos'))) });
      if (!ok) return;
      if (!date.value) { ui.toast(t('Indique a data do feriado.'), 'error'); return; }
      var rest = holidays.filter(function (x) { return x !== old; });
      if (rest.some(function (x) { return x.date === date.value; })) { ui.toast(t('Já existe um feriado nesta data.'), 'error'); return; }
      await saveHolidays(rest.concat({ date: date.value, name: name.value.trim(), yearly: yearly.checked }), t('Feriado guardado.'));
    }
    function holidaysSection() {
      return [
        h('div', { class: 'page-head' }, h('h2', null, t('Feriados')),
          !ctx.readOnly && h('button', { class: 'primary', 'data-act': 'add-holiday', onclick: function () { editHoliday(null); } }, t('Novo feriado'))),
        h('p', { class: 'muted' }, t('Nas fórmulas, diautil(data) devolve a própria data ou, se for sábado, domingo ou um destes feriados, o dia útil seguinte.')),
        holidays.length ? h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, t('Data')), h('th', null, t('Nome')), h('th', null, t('Repetição')), h('th'))),
          h('tbody', null, holidays.map(function (x) {
            return h('tr', { 'data-holiday': x.date },
              h('td', null, ui.fmtDay(x.date)), h('td', null, x.name),
              h('td', null, x.yearly ? t('Todos os anos') : h('span', { class: 'muted' }, '—')),
              h('td', { class: 'actions' }, !ctx.readOnly && [
                h('button', { class: 'link', onclick: function () { editHoliday(x); } }, t('Editar')), ' ',
                h('button', { class: 'link danger', onclick: async function () {
                  var ok = await ui.confirm({ title: t('Remover feriado'), danger: true, ok: t('Remover'),
                    message: t('Remover o feriado de {date}?', { date: ui.fmtDay(x.date) }) });
                  if (ok) await saveHolidays(holidays.filter(function (y) { return y !== x; }), t('Feriado removido.'));
                } }, t('Remover'))]));
          }))) : h('p', { class: 'empty' }, t('Ainda não há feriados nesta pasta.'))];
    }

    var me = ui.people.me();
    var sorted = users.slice().sort(function (a, b) { return WF.util.compareValues(a.name, b.name); });
    WF.util.fill(el,
      ui.entryTabs('users'),
      h('div', { class: 'page-head' }, h('h1', null, t('Definições'))),
      h('details', { class: 'users-sec', open: usersOpen, ontoggle: function (e) { usersOpen = e.target.open; } },
      h('summary', null, t('Utilizadores') + ' (' + users.length + ')'),
      h('p', { class: 'muted' }, t('Pessoas a quem se podem atribuir atividades. Não há autenticação: qualquer pessoa com acesso à pasta vê e altera tudo.')),
      !ctx.readOnly && h('p', null, h('button', { class: 'primary', 'data-act': 'add-user', onclick: add }, t('Novo utilizador'))),
      users.length ? h('table', { class: 'list' },
        h('thead', null, h('tr', null, h('th', null, t('Nome')), h('th', null, t('Identificador')), h('th', null, t('Departamentos')), h('th'))),
        h('tbody', null, sorted.map(function (u) {
          return h('tr', { 'data-user': u.id },
            h('td', null, u.name, u.id === me && h('span', { class: 'person me' }, t('Eu'))),
            h('td', null, h('code', null, u.id)),
            h('td', null, h('div', { class: 'cell-edit-box' },
              departmentsOf(u).length ? h('span', null, ui.people.departmentNames(departmentsOf(u))) : h('span', { class: 'muted' }, '—'),
              !ctx.readOnly && h('button', { type: 'button', class: 'link cell-edit', 'data-act': 'user-departments', title: t('Editar departamentos'), 'aria-label': t('Editar departamentos'),
                onclick: function () { editUserDepartments(u); } }, '✎'))),
            h('td', { class: 'actions' },
              !ctx.readOnly && h('button', { class: 'link', onclick: function () { rename(u); } }, t('Mudar o nome')), ' ',
              !ctx.readOnly && h('button', { class: 'link danger', onclick: function () { remove(u); } }, t('Remover'))));
        }))) : h('p', { class: 'empty' }, t('Ainda não há utilizadores nesta pasta.'))),
      departmentsSection(),
      holidaysSection());
  };
})();
