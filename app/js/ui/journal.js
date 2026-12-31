/*
 * Diário de uma atividade: a secção colapsável do cartão, com as entradas (mais recentes primeiro), e o <dialog> de uma
 * entrada nova. Com uma pasta do ContractMgr escolhida (só leitura), a secção mostra também o que já chegou ao journal do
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

  ui.journal = {
    /*
     * A secção colapsável do cartão, ou null se a atividade não tem entradas. Abrir com um clique lê a pasta do ContractMgr.
     * o: {ref: {workflow, instance, activity}, entries() -> diário da atividade, canWrite() -> bool,
     *     remove(id) -> Promise, onFolder() quando se escolhe outra pasta do ContractMgr, open, onToggle(open)}
     * Tudo o que vem das pastas entra como texto, nunca como HTML.
     */
    section: function (o) {
      function merged() { return CM.merge(o.entries(), reading && reading.data && reading.data.tenders, o.ref); }
      if (!merged().length) return null;

      var summary = h('summary', { onclick: function () { if (!el.open) consult(); } });
      var context = h('p', { class: 'muted small journal-context' });
      var list = h('ul', { class: 'journal-list' });
      var el = h('details', { class: 'journal', open: o.open, ontoggle: function () { o.onToggle(el.open); } }, summary, context, list);

      async function choose() { if (await ui.contractmgr.pick()) { if (o.onFolder) o.onFolder(); await consult(); } }
      function line(r) {
        // o que já foi importado altera-se no ContractMgr
        var removable = o.canWrite() && r.state !== 'journal' && r.state !== 'gone';
        var notes = r.html ? plain(r.html) : r.body;
        return h('li', { 'data-entry': r.id, 'data-state': r.state },
          h('div', { class: 'muted small' }, r.at ? ui.fmtDate(r.at) : r.date ? ui.fmtDay(r.date) : '', r.byName && ' · ' + r.byName, ' ', stateText(r),
            removable && [' ', h('button', { type: 'button', class: 'link danger small', onclick: async function () {
              if (await ui.confirm({ title: t('Apagar'), message: t('Apagar esta entrada do diário?'), ok: t('Apagar'), danger: true })) await o.remove(r.id);
            } }, t('Apagar'))]),
          h('p', null, r.text),
          notes && h('p', { class: 'journal-body' }, notes));
      }
      function paint() {
        var rows = merged(), last = rows.length && (rows[0].at ? WF.util.localDate(rows[0].at) : rows[0].date);
        fill(summary, last ? t('Diário ({n}) · última em {date}', { n: rows.length, date: ui.fmtDay(last) }) : t('Diário ({n})', { n: rows.length }));
        fill(context, contextLine(o.ref, choose));
        fill(list, rows.map(line));
      }

      paint();
      sections.add({ el: el, paint: function () { paint(); if (el.open && !reading) consult(); } });
      // aberta e ainda sem leitura (acabou de se registar uma entrada)
      if (o.open && !reading) consult();
      return el;
    },

    /*
     * O diálogo de uma entrada nova.
     * o: {title, add(text, body) -> bool (ficou registada)}
     */
    open: function (o) {
      ui.journal.close();
      var dlg = current = h('dialog', { class: 'dlg journal' });
      var text = h('input', { type: 'text', name: 'text', maxlength: 300, required: true });
      var body = h('textarea', { name: 'body', rows: 3, maxlength: 10000 });
      fill(dlg, h('h2', null, o.title), h('form', { onsubmit: function (ev) {
        ev.preventDefault();
        // um texto recusado fica no formulário
        if (o.add(text.value, body.value)) dlg.close();
      } },
        h('label', null, t('O que aconteceu'), text),
        h('label', null, t('Notas (opcional)'), body),
        h('div', { class: 'dlg-buttons' },
          h('button', { type: 'button', onclick: function () { dlg.close(); } }, t('Cancelar')),
          h('button', { type: 'submit', class: 'primary' }, t('Registar')))));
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
