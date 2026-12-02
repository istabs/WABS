/* Diálogos modais (<dialog>) e avisos. */
(function () {
  var h = WF.util.h;
  var ui = (WF.ui = WF.ui || {});

  function open(title, body, buttons, onClose) {
    return new Promise(function (resolve) {
      var dlg = h('dialog', { class: 'dlg' });
      var form = h('form', { method: 'dialog' }, h('h2', null, title), body,
        h('div', { class: 'dlg-buttons' }, buttons.map(function (b) {
          return h('button', { type: 'button', class: b.cls || '', onclick: function () { dlg.close(); resolve(b.value); } }, b.label);
        })));
      dlg.append(form);
      dlg.addEventListener('close', function () { dlg.remove(); resolve(onClose); });
      document.body.append(dlg);
      dlg.showModal();
      var first = dlg.querySelector('input,textarea');
      if (first) { first.focus(); first.select && first.select(); }
    });
  }

  // Pede um texto; devolve a string ou null se cancelado
  ui.prompt = function (o) {
    var input = h('input', { type: 'text', value: o.value || '', placeholder: o.placeholder || '' });
    var body = h('label', null, o.label || '', input);
    return new Promise(function (resolve) {
      var dlg = h('dialog', { class: 'dlg' });
      function done(v) { dlg.close(); resolve(v); }
      var form = h('form', { onsubmit: function (e) { e.preventDefault(); var v = input.value.trim(); if (v || o.allowEmpty) done(v); } },
        h('h2', null, o.title), body,
        h('div', { class: 'dlg-buttons' },
          h('button', { type: 'button', onclick: function () { done(null); } }, 'Cancelar'),
          h('button', { type: 'submit', class: 'primary' }, o.ok || 'OK')));
      dlg.append(form);
      dlg.addEventListener('close', function () { dlg.remove(); resolve(null); });
      document.body.append(dlg);
      dlg.showModal();
      input.focus(); input.select();
    });
  };

  ui.confirm = function (o) {
    return open(o.title, o.body || h('p', null, o.message), [
      { label: 'Cancelar', value: false },
      { label: o.ok || 'OK', value: true, cls: o.danger ? 'danger' : 'primary' }
    ], false);
  };

  // Conflito de gravação: 'reload' | 'overwrite' | null
  ui.conflict = function (path) {
    return open('Ficheiro alterado por fora',
      h('p', null, 'O ficheiro ', h('code', null, path), ' foi alterado ou apagado fora da aplicação desde que foi lido.'), [
        { label: 'Cancelar', value: null },
        { label: 'Substituir pela minha versão', value: 'overwrite', cls: 'danger' },
        { label: 'Recarregar do disco', value: 'reload', cls: 'primary' }
      ], null);
  };

  var toastBox;
  ui.toast = function (text, kind) {
    if (!toastBox) { toastBox = h('div', { class: 'toasts' }); document.body.append(toastBox); }
    var t = h('div', { class: 'toast ' + (kind || '') }, text);
    toastBox.append(t);
    setTimeout(function () { t.remove(); }, kind === 'error' ? 8000 : 3000);
  };

  // Executa uma gravação tratando conflitos; devolve true se gravou. `retry(force)` faz a gravação.
  ui.saveWithConflict = async function (retry, onReload) {
    try { await retry(false); return true; }
    catch (e) {
      if (e.code !== 'conflict') { ui.toast(e.message, 'error'); return false; }
      var choice = await ui.conflict(e.path);
      if (choice === 'overwrite') { try { await retry(true); return true; } catch (e2) { ui.toast(e2.message, 'error'); return false; } }
      if (choice === 'reload' && onReload) await onReload();
      return false;
    }
  };
})();
