/* Diálogos modais (<dialog>) e avisos. */
(function () {
  var h = WF.util.h, t = WF.i18n.t;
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

  // Divisória arrastável à esquerda de um painel lateral; a largura fica guardada entre visitas.
  ui.splitter = function (panel, onResize) {
    var key = 'wabs.panelWidth', min = 260;
    function max() { return Math.max(min, window.innerWidth - 240); }
    function apply(w) { panel.style.width = Math.min(max(), Math.max(min, w)) + 'px'; if (onResize) onResize(); }
    try { var saved = parseInt(localStorage.getItem(key), 10); if (saved) panel.style.width = Math.min(max(), Math.max(min, saved)) + 'px'; } catch (e) {}
    var bar = h('div', { class: 'splitter', title: t('Arrastar para ajustar a largura do painel') });
    bar.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      bar.setPointerCapture(e.pointerId);
      bar.classList.add('dragging');
      var move = function (ev) { apply(window.innerWidth - ev.clientX); };
      var up = function () {
        bar.classList.remove('dragging');
        bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up);
        try { localStorage.setItem(key, String(parseInt(panel.style.width, 10))); } catch (e2) {}
      };
      bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up);
    });
    bar.addEventListener('dblclick', function () { panel.style.width = ''; try { localStorage.removeItem(key); } catch (e) {} if (onResize) onResize(); });
    return bar;
  };

  // Pede um texto; devolve a string ou null se cancelado
  ui.prompt = function (o) {
    var listId = o.suggestions && o.suggestions.length ? 'dl-' + Math.random().toString(36).slice(2) : '';
    var input = h('input', { type: 'text', value: o.value || '', placeholder: o.placeholder || '' });
    if (listId) input.setAttribute('list', listId);
    var body = h('label', null, o.label || '', input,
      listId && h('datalist', { id: listId }, o.suggestions.map(function (s) { return h('option', { value: s }); })));
    return new Promise(function (resolve) {
      var dlg = h('dialog', { class: 'dlg' });
      function done(v) { dlg.close(); resolve(v); }
      var form = h('form', { onsubmit: function (e) { e.preventDefault(); var v = input.value.trim(); if (v || o.allowEmpty) done(v); } },
        h('h2', null, o.title), body,
        h('div', { class: 'dlg-buttons' },
          h('button', { type: 'button', onclick: function () { done(null); } }, t('Cancelar')),
          h('button', { type: 'submit', class: 'primary' }, o.ok || t('OK'))));
      dlg.append(form);
      dlg.addEventListener('close', function () { dlg.remove(); resolve(null); });
      document.body.append(dlg);
      dlg.showModal();
      input.focus(); input.select();
    });
  };

  ui.confirm = function (o) {
    return open(o.title, o.body || h('p', null, o.message), [
      { label: t('Cancelar'), value: false },
      { label: o.ok || t('OK'), value: true, cls: o.danger ? 'danger' : 'primary' }
    ], false);
  };

  // Conflito de gravação: 'reload' | 'overwrite' | null
  ui.conflict = function (path) {
    var msg = t('O ficheiro {path} foi alterado ou apagado fora da aplicação desde que foi lido.').split('{path}');
    return open(t('Ficheiro alterado por fora'),
      h('p', null, msg[0], h('code', null, path), msg[1]), [
        { label: t('Cancelar'), value: null },
        { label: t('Substituir pela minha versão'), value: 'overwrite', cls: 'danger' },
        { label: t('Recarregar do disco'), value: 'reload', cls: 'primary' }
      ], null);
  };

  var toastBox;
  ui.toast = function (text, kind) {
    if (!toastBox) { toastBox = h('div', { class: 'toasts' }); document.body.append(toastBox); }
    var el = h('div', { class: 'toast ' + (kind || '') }, text);
    toastBox.append(el);
    setTimeout(function () { el.remove(); }, kind === 'error' ? 8000 : 3000);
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
