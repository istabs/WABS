/*
 * Diário de uma atividade: a secção colapsável do cartão, com as entradas (mais recentes primeiro), e o <dialog> que
 * regista ou edita uma entrada. Com uma pasta do ContractMgr escolhida (só leitura), a secção mostra também o que já chegou ao journal do
 * concurso ligado.
 */
(function () {
  var h = WF.util.h, fill = WF.util.fill, t = WF.i18n.t, S = WF.storage, CM = WF.contractmgr;
  var ui = (WF.ui = WF.ui || {});

  /* ---------- pasta do ContractMgr ---------- */

  var folder = null, loaded = false, cache = new Map();
  // Última leitura da pasta, comum às secções: {status: 'reading'|'none'|'denied'|'error'|'ok', dir, data, reason}
  var reading = null, turn = 0;
  var sections = new Set();   // {el, paint} das secções no ecrã

  function publish(next) {
    reading = next;
    sections.forEach(function (x) { if (x.el.isConnected) x.paint(); else sections.delete(x); });
  }
  // A leitura deixa de valer (outra pasta, ou outra instância no ecrã)
  function forget() { turn++; reading = null; }

  // Lê a pasta do ContractMgr. Chamar a partir de um clique sempre que possa ser preciso pedir a permissão.
  async function consult() {
    if (!S.canPick) return;
    var mine = ++turn, data = reading && reading.data, dir = null;
    reading = { status: 'reading', data: data };
    function done(next) { if (mine === turn) publish(next); }
    try {
      dir = await ui.contractmgr.load();
      if (!dir) return done({ status: 'none' });
      done({ status: 'reading', data: data });
      if (!(await dir.ensure())) return done({ status: 'denied', dir: dir });
      done({ status: 'ok', dir: dir, data: await CM.read(dir.storage, cache) });
    } catch (e) {
      done({ status: 'error', dir: dir, reason: (e && e.message) || String(e) });
    }
  }

  ui.contractmgr = {
    // Pasta guardada de uma sessão anterior (carrega uma vez)
    load: async function () {
      if (!loaded) { loaded = true; try { folder = await S.restoreContractMgr(); } catch (e) { folder = null; } }
      return folder;
    },
    name: function () { return folder ? folder.name : ''; },
    pick: async function () {
      try { folder = await S.pickContractMgr(); loaded = true; cache = new Map(); }
      catch (e) { if (e.name !== 'AbortError') ui.toast(e.message, 'error'); return null; }
      forget();
      publish(null);
      return folder;
    }
  };

  /* ---------- secção do cartão e diálogo ---------- */

  // Texto das notas do journal, que são HTML: o documento de DOMParser é inerte (não corre scripts nem carrega imagens)
  function plain(html) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script,style,template').forEach(function (e) { e.remove(); });
    doc.querySelectorAll('br').forEach(function (e) { e.replaceWith('\n'); });
    doc.querySelectorAll('p,li,div,h1,h2,h3,h4,h5,h6,blockquote,pre,tr').forEach(function (e) { e.append('\n'); });
    return doc.body.textContent.replace(/\n{3,}/g, '\n\n').trim();
  }

  var current = null;   // o diálogo aberto

  function link(label, action) { return h('button', { type: 'button', class: 'link', 'data-act': 'contractmgr', onclick: action }, label); }

  // O que se encontrou na pasta do ContractMgr, para a instância
  function contextLine(ref, choose) {
    var r = reading;
    if (!r) return null;
    if (r.status === 'none') return link(t('Ligar pasta do ContractMgr…'), choose);
    if (r.status === 'reading') return t('A ler a pasta do ContractMgr…');
    if (r.status === 'denied') return [t('Sem permissão para ler a pasta «{name}».', { name: r.dir.name }), ' ', link(t('Permitir'), consult)];
    if (r.status === 'error') return [t('Não foi possível ler a pasta «{name}»: {reason}', { name: r.dir ? r.dir.name : '', reason: r.reason }), ' ', link(t('Escolher outra pasta…'), choose)];
    var all = r.data.tenders, bad = r.data.problems, tenders = CM.linked(all, ref.workflow, ref.instance);
    return [
      !all.length && !bad.length ? [t('A pasta «{name}» não tem concursos do ContractMgr.', { name: r.dir.name }), ' ', link(t('Escolher outra pasta…'), choose)]
        : tenders.length ? t('Concurso ligado: {names}', { names: tenders.map(function (x) { return x.name; }).join(', ') })
        : t('Nenhum concurso do ContractMgr está ligado a esta instância. A ligação faz-se no concurso, em «Sync with WABS».'),
      bad.length > 0 && h('span', { class: 'warn-text', title: bad.map(function (p) { return p.path + (p.reason ? ': ' + p.reason : ''); }).join('\n') },
        ' ', t('Concursos que não se conseguem ler: {n}.', { n: bad.length }))];
  }

  function stateText(r) {
    var pending = r.pending.length > 0 && (r.state === 'pending' && r.pending.length === 1 ? t('Por sincronizar') : t('Por sincronizar com {names}', { names: r.pending.join(', ') }));
    return [r.state === 'journal' && h('span', { class: 'badge ok' }, t('No journal de {names}', { names: r.journals.join(', ') })),
      r.state === 'gone' && h('span', { class: 'badge' }, t('Importada; já não está no journal')),
      pending && h('span', { class: 'badge warn' }, pending)];
  }

  function pad(x) { return (x < 10 ? '0' : '') + x; }
  // Campos de data e de hora (locais) de um instante; sem hora se só o dia foi indicado
  function whenFields(iso, dayOnly) {
    if (!iso) return { date: '', time: '' };
    var d = new Date(iso);
    return { date: WF.util.localDate(iso), time: dayOnly ? '' : pad(d.getHours()) + ':' + pad(d.getMinutes()) };
  }
  // -> {at: ISO UTC, dayOnly}; sem hora assumem-se as 12:00 locais. null se não houver data válida
  function readWhen(date, time) {
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(date + 'T' + (time || '12:00'));
    if (!m) return null;
    var d = new Date(2000, 0, 1, +m[4], +m[5]);
    d.setFullYear(+m[1], m[2] - 1, +m[3]);   // o construtor de Date lê os anos 0–99 como 1900–1999
    return isNaN(d) ? null : { at: WF.util.nowIso(d), dayOnly: !time };
  }

  // As entradas a mostrar, já com o que chegou ao journal do concurso ligado, e a passagem de cada uma (0 = a atual)
  function rowsOf(o) {
    var passes = o.passes();
    return CM.merge(o.entries(), reading && reading.data && reading.data.tenders, o.ref).map(function (r) {
      r.pass = WF.engine.journalPass(passes, r.at || r.date, r.dayOnly);
      return r;
    });
  }

  function line(o, r) {
    // o que já foi importado altera-se no ContractMgr
    var own = o.canWrite() && r.state !== 'journal' && r.state !== 'gone';
    var notes = r.html ? plain(r.html) : r.body;
    return h('li', { 'data-entry': r.id, 'data-state': r.state },
      h('div', { class: 'muted small' }, r.at ? ui.fmtWhen(r.at, r.dayOnly) : r.date ? ui.fmtDay(r.date) : '', r.byName && ' · ' + r.byName, ' ', stateText(r),
        own && [' ', h('button', { type: 'button', class: 'link small', 'data-act': 'edit-entry', onclick: function () { o.edit(r.id); } }, t('Editar'))],
        own && [' ', h('button', { type: 'button', class: 'link danger small', onclick: async function () {
          if (await ui.confirm({ title: t('Apagar'), message: t('Apagar esta entrada do diário?'), ok: t('Apagar'), danger: true })) await o.remove(r.id);
        } }, t('Apagar'))]),
      h('p', null, r.text),
      notes && h('p', { class: 'journal-body' }, notes));
  }

  function passDay(passes, k) { return ui.fmtDay(WF.util.localDate(passes.filter(function (p) { return p.pass === k; })[0].at)); }

  ui.journal = {
    /*
     * A secção colapsável do cartão, ou null se a atividade não tem entradas. Abrir com um clique lê a pasta do ContractMgr.
     * o: {ref: {workflow, instance, activity}, entries() -> diário da atividade, canWrite() -> bool,
     *     passes() -> passagens guardadas da atividade (engine.journalPasses): com elas, as entradas separam-se por passagem,
     *     edit(id), remove(id) -> Promise, onFolder() quando se escolhe outra pasta do ContractMgr, open, onToggle(open)}
     * Tudo o que vem das pastas entra como texto, nunca como HTML.
     */
    section: function (o) {
      if (!rowsOf(o).length) return null;

      var summary = h('summary', { onclick: function () { if (!el.open) consult(); } });
      var context = h('p', { class: 'muted small journal-context' });
      var list = h('div', { class: 'journal-list' });
      var el = h('details', { class: 'journal', open: o.open, ontoggle: function () { o.onToggle(el.open); } }, summary, context, list);

      async function choose() { if (await ui.contractmgr.pick()) { if (o.onFolder) o.onFolder(); await consult(); } }
      function paint() {
        var rows = rowsOf(o), passes = o.passes(), last = rows.length && (rows[0].at ? WF.util.localDate(rows[0].at) : rows[0].date);
        fill(summary, last ? t('Diário ({n}) · última em {date}', { n: rows.length, date: ui.fmtDay(last) }) : t('Diário ({n})', { n: rows.length }));
        fill(context, contextLine(o.ref, choose));
        // a atual primeiro, depois as guardadas, da última para a primeira
        var groups = [0].concat(passes.map(function (p) { return p.pass; }).reverse());
        fill(list, groups.map(function (k) {
          var mine = rows.filter(function (r) { return r.pass === k; });
          return mine.length > 0 && [
            passes.length > 0 && h('h4', { 'data-pass': k }, k ? t('{n}.ª passagem (até {date})', { n: k, date: passDay(passes, k) }) : t('Passagem atual')),
            h('ul', null, mine.map(function (r) { return line(o, r); }))];
        }));
      }

      paint();
      sections.add({ el: el, paint: function () { paint(); if (el.open && !reading) consult(); } });
      // aberta e ainda sem leitura (acabou de se registar uma entrada)
      if (o.open && !reading) consult();
      return el;
    },

    /*
     * As entradas de uma atividade numa passagem guardada, para «Passagens anteriores».
     * o: como em `section` (sem onFolder nem onToggle), e pass: 1.., open() -> bool, onPaint(n) com o número de entradas
     */
    passEntries: function (o) {
      var el = h('ul', { class: 'journal-pass' });
      function paint() {
        var mine = rowsOf(o).filter(function (r) { return r.pass === o.pass; });
        fill(el, mine.map(function (r) { return line(o, r); }));
        el.hidden = !mine.length;
        o.onPaint(mine.length);
      }
      function look() { if (o.open() && !reading && o.entries().length) consult(); }
      paint();
      sections.add({ el: el, paint: function () { paint(); look(); } });
      look();
      return el;
    },
    // Lê a pasta do ContractMgr (a partir de um clique)
    consult: consult,

    /*
     * O diálogo de uma entrada, nova ou a editar.
     * o: {title, ok, entry? (a editar), by (nome proposto numa entrada nova), people: [{id, name}],
     *     passes: passagens guardadas da atividade (com elas, diz em que passagem a data deixa a entrada),
     *     save({text, body, by, byName, at?, dayOnly?}) -> bool (ficou gravada)}
     * Uma data que não se mexeu não vai em `save`: fica o instante exato (o de agora, numa entrada nova).
     */
    open: function (o) {
      ui.journal.close();
      var dlg = current = h('dialog', { class: 'dlg journal' });
      var e = o.entry, was = whenFields(e ? e.at : WF.util.nowIso(), !!(e && e.atDayOnly)), name = e ? e.byName : o.by;
      var date = h('input', { type: 'date', name: 'date', value: was.date, required: !e || !!e.at, min: '0001-01-01', max: '9999-12-31' });
      var time = h('input', { type: 'time', name: 'time', value: was.time });
      // em que passagem fica a entrada, com a data que está no formulário
      var place = h('p', { class: 'muted small journal-place', role: 'status' });
      function touched() { return date.value !== was.date || time.value !== was.time; }
      function showPlace() {
        var when = touched() ? readWhen(date.value, time.value) : e ? { at: e.at, dayOnly: !!e.atDayOnly } : { at: WF.util.nowIso(), dayOnly: false };
        var k = when && when.at ? WF.engine.journalPass(o.passes, when.at, when.dayOnly) : -1;
        place.textContent = k < 0 ? '' : k ? t('Fica na {n}.ª passagem, que durou até {date}.', { n: k, date: passDay(o.passes, k) }) : t('Fica na passagem atual.');
      }
      if (o.passes.length) {
        date.addEventListener('input', showPlace);
        time.addEventListener('input', showPlace);
        showPlace();
      }
      var who = h('input', { type: 'text', name: 'who', value: name, maxlength: 200, list: 'journal-people', autocomplete: 'off' });
      var text = h('input', { type: 'text', name: 'text', value: e ? e.text : '', maxlength: 300, required: true });
      var body = h('textarea', { name: 'body', rows: 3, maxlength: 10000 }, e ? e.body : '');
      fill(dlg, h('h2', null, o.title), h('form', { onsubmit: function (ev) {
        ev.preventDefault();
        var byName = who.value.trim();
        // o mesmo nome mantém a pessoa; outro nome liga-se ao utilizador que o tiver, se houver
        var user = o.people.filter(function (u) { return u.name === byName; })[0];
        var values = { text: text.value, body: body.value, by: e && byName === e.byName ? e.by : user ? user.id : '', byName: byName };
        if (touched()) {
          var when = readWhen(date.value, time.value);
          if (!when) { ui.toast(t('Data/hora inválida.'), 'error'); return; }
          Object.assign(values, when);
        }
        // um texto recusado fica no formulário
        if (o.save(values)) dlg.close();
      } },
        h('div', { class: 'journal-when' }, h('label', null, t('Data'), date), h('label', null, t('Hora (opcional)'), time)),
        o.passes.length > 0 && place,
        h('label', null, t('Quem fez'), who),
        h('datalist', { id: 'journal-people' }, o.people.map(function (u) { return h('option', { value: u.name }); })),
        h('label', null, t('O que aconteceu'), text),
        h('label', null, t('Notas (opcional)'), body),
        h('div', { class: 'dlg-buttons' },
          h('button', { type: 'button', onclick: function () { dlg.close(); } }, t('Cancelar')),
          h('button', { type: 'submit', class: 'primary' }, o.ok))));
      dlg.addEventListener('close', function () { dlg.remove(); if (current === dlg) current = null; });
      document.body.append(dlg);
      dlg.showModal();
      text.focus();
    },
    close: function () { if (current) { current.close(); if (current) current.remove(); current = null; } },
    // Ao sair da instância
    leave: function () { ui.journal.close(); sections.clear(); forget(); }
  };
})();
