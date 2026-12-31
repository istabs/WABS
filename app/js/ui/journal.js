/* Diário de uma atividade: um <dialog> com as entradas (mais recentes primeiro) e o formulário de uma nova. */
(function () {
  var h = WF.util.h, fill = WF.util.fill, t = WF.i18n.t;
  var ui = (WF.ui = WF.ui || {});
  var current = null;   // o diálogo aberto

  ui.journal = {
    /*
     * o: {title, entries() -> [{id, at, byName, text, body}], canWrite() -> bool,
     *     add(text, body) -> Promise, remove(id) -> Promise}
     * Tudo o que vem da pasta de dados entra como texto, nunca como HTML.
     */
    open: function (o) {
      ui.journal.close();
      var dlg = current = h('dialog', { class: 'dlg journal' });
      var list = h('ul', { class: 'journal-list' });
      var text = h('input', { type: 'text', name: 'text', maxlength: 300, required: true });
      var body = h('textarea', { name: 'body', rows: 3, maxlength: 10000 });

      function paint() {
        var entries = o.entries().slice().reverse();   // guardadas por ordem de registo
        fill(list, entries.length ? entries.map(line) : h('li', { class: 'muted' }, t('Sem entradas no diário.')));
      }
      function line(e) {
        return h('li', { 'data-entry': e.id },
          h('div', { class: 'muted small' }, e.at ? ui.fmtDate(e.at) : '', e.byName && ' · ' + e.byName,
            o.canWrite() && [' · ', h('button', { type: 'button', class: 'link danger small', onclick: async function () {
              if (!(await ui.confirm({ title: t('Apagar'), message: t('Apagar esta entrada do diário?'), ok: t('Apagar'), danger: true }))) return;
              await o.remove(e.id);
              paint();
            } }, t('Apagar'))]),
          h('p', null, e.text),
          e.body && h('p', { class: 'journal-body' }, e.body));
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
        h('div', { class: 'dlg-buttons' }, h('button', { type: 'submit', class: 'primary' }, t('Registar'))));

      fill(dlg, h('h2', null, o.title), list, form,
        h('div', { class: 'dlg-buttons' }, h('button', { type: 'button', onclick: function () { dlg.close(); } }, t('Fechar'))));
      dlg.addEventListener('close', function () { dlg.remove(); if (current === dlg) current = null; });
      paint();
      document.body.append(dlg);
      dlg.showModal();
      if (form) text.focus();
    },
    close: function () { if (current) { current.close(); if (current) current.remove(); current = null; } }
  };
})();
