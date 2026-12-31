/*
 * Diário de uma atividade: um <dialog> com as entradas (mais recentes primeiro) e o formulário de uma nova.
 * Com uma pasta do ContractMgr escolhida (só leitura), mostra também o que já chegou ao journal do concurso ligado.
 */
(function () {
  var h = WF.util.h, fill = WF.util.fill, t = WF.i18n.t, S = WF.storage, CM = WF.contractmgr;
  var ui = (WF.ui = WF.ui || {});

  /* ---------- pasta do ContractMgr ---------- */

  var folder = null, loaded = false, cache = new Map();

  ui.contractmgr = {
    // Pasta guardada de uma sessão anterior (carrega uma vez)
    load: async function () {
      if (!loaded) { loaded = true; try { folder = await S.restoreContractMgr(); } catch (e) { folder = null; } }
      return folder;
    },
    name: function () { return folder ? folder.name : ''; },
    pick: async function () {
      try { folder = await S.pickContractMgr(); loaded = true; cache = new Map(); return folder; }
      catch (e) { if (e.name !== 'AbortError') ui.toast(e.message, 'error'); return null; }
    }
  };

  /* ---------- diálogo ---------- */

  // Texto das notas do journal, que são HTML: o documento de DOMParser é inerte (não corre scripts nem carrega imagens)
  function plain(html) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script,style,template').forEach(function (e) { e.remove(); });
    doc.querySelectorAll('br').forEach(function (e) { e.replaceWith('\n'); });
    doc.querySelectorAll('p,li,div,h1,h2,h3,h4,h5,h6,blockquote,pre,tr').forEach(function (e) { e.append('\n'); });
    return doc.body.textContent.replace(/\n{3,}/g, '\n\n').trim();
  }

  var current = null;   // o diálogo aberto

  ui.journal = {
    /*
     * o: {title, ref: {workflow, instance, activity}, entries() -> diário da atividade, canWrite() -> bool,
     *     add(text, body) -> Promise, remove(id) -> Promise, onFolder() quando se escolhe outra pasta do ContractMgr}
     * Chamar a partir de um clique (pode pedir a permissão da pasta do ContractMgr).
     * Tudo o que vem das pastas entra como texto, nunca como HTML.
     */
    open: function (o) {
      ui.journal.close();
      var dlg = current = h('dialog', { class: 'dlg journal' });
      var context = h('p', { class: 'muted small journal-context' });
      var list = h('ul', { class: 'journal-list' });
      var text = h('input', { type: 'text', name: 'text', maxlength: 300, required: true });
      var body = h('textarea', { name: 'body', rows: 3, maxlength: 10000 });
      var data = null;   // {tenders, problems} da pasta do ContractMgr

      function paint() {
        var rows = CM.merge(o.entries(), data && data.tenders, o.ref);
        fill(list, rows.length ? rows.map(line) : h('li', { class: 'muted' }, t('Sem entradas no diário.')));
      }
      function stateText(r) {
        var pending = r.pending.length > 0 && (r.state === 'pending' && r.pending.length === 1 ? t('Por sincronizar') : t('Por sincronizar com {names}', { names: r.pending.join(', ') }));
        return [r.state === 'journal' && h('span', { class: 'badge ok' }, t('No journal de {names}', { names: r.journals.join(', ') })),
          r.state === 'gone' && h('span', { class: 'badge' }, t('Importada; já não está no journal')),
          pending && h('span', { class: 'badge warn' }, pending)];
      }
      function line(r) {
        // o que já foi importado altera-se no ContractMgr
        var removable = o.canWrite() && r.state !== 'journal' && r.state !== 'gone';
        var notes = r.html ? plain(r.html) : r.body;
        return h('li', { 'data-entry': r.id, 'data-state': r.state },
          h('div', { class: 'muted small' }, r.at ? ui.fmtDate(r.at) : r.date ? ui.fmtDay(r.date) : '', r.byName && ' · ' + r.byName, ' ', stateText(r),
            removable && [' ', h('button', { type: 'button', class: 'link danger small', onclick: async function () {
              if (!(await ui.confirm({ title: t('Apagar'), message: t('Apagar esta entrada do diário?'), ok: t('Apagar'), danger: true }))) return;
              await o.remove(r.id);
              paint();
            } }, t('Apagar'))]),
          h('p', null, r.text),
          notes && h('p', { class: 'journal-body' }, notes));
      }

      function link(label, action) { return h('button', { type: 'button', class: 'link', 'data-act': 'contractmgr', onclick: action }, label); }
      async function choose() { if (await ui.contractmgr.pick()) { if (o.onFolder) o.onFolder(); await consult(); } }
      // Lê a pasta do ContractMgr e diz o que encontrou
      async function consult() {
        if (!S.canPick) return;
        data = null;
        var dir = await ui.contractmgr.load();
        if (!dir) { fill(context, link(t('Ligar pasta do ContractMgr…'), choose)); return; }
        try {
          fill(context, t('A ler a pasta do ContractMgr…'));
          if (!(await dir.ensure())) {
            fill(context, t('Sem permissão para ler a pasta «{name}».', { name: dir.name }), ' ', link(t('Permitir'), consult));
            return;
          }
          data = await CM.read(dir.storage, cache);
        } catch (e) {
          fill(context, t('Não foi possível ler a pasta «{name}»: {reason}', { name: dir.name, reason: (e && e.message) || String(e) }), ' ', link(t('Escolher outra pasta…'), choose));
          return;
        }
        var tenders = CM.linked(data.tenders, o.ref.workflow, o.ref.instance), bad = data.problems;
        fill(context,
          !data.tenders.length && !bad.length ? [t('A pasta «{name}» não tem concursos do ContractMgr.', { name: dir.name }), ' ', link(t('Escolher outra pasta…'), choose)]
            : tenders.length ? t('Concurso ligado: {names}', { names: tenders.map(function (x) { return x.name; }).join(', ') })
            : t('Nenhum concurso do ContractMgr está ligado a esta instância. A ligação faz-se no concurso, em «Sync with WABS».'),
          bad.length > 0 && h('span', { class: 'warn-text', title: bad.map(function (p) { return p.path + (p.reason ? ': ' + p.reason : ''); }).join('\n') },
            ' ', t('Concursos que não se conseguem ler: {n}.', { n: bad.length })));
        paint();
      }

      var form = o.canWrite() && h('form', { onsubmit: function (ev) {
        ev.preventDefault();
        var before = o.entries().length;
        o.add(text.value, body.value);
        // só se limpa o que ficou registado (um texto recusado fica no formulário)
        if (o.entries().length > before) { text.value = ''; body.value = ''; }
        paint();
        text.focus();
      } },
        h('label', null, t('O que aconteceu'), text),
        h('label', null, t('Notas (opcional)'), body),
        h('div', { class: 'dlg-buttons' },
          h('button', { type: 'button', onclick: function () { dlg.close(); } }, t('Fechar')),
          h('button', { type: 'submit', class: 'primary' }, t('Registar'))));

      fill(dlg, h('h2', null, o.title), context, list, form ||
        h('div', { class: 'dlg-buttons' }, h('button', { type: 'button', onclick: function () { dlg.close(); } }, t('Fechar'))));
      dlg.addEventListener('close', function () { dlg.remove(); if (current === dlg) current = null; });
      paint();
      document.body.append(dlg);
      dlg.showModal();
      if (form) text.focus();
      return consult();
    },
    close: function () { if (current) { current.close(); if (current) current.remove(); current = null; } }
  };
})();
