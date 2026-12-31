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

  var FIT_PAD = 16;   // margem (px) junto às bordas nos ajustes

  /* Ajusta o diagrama à largura da janela, alinhado ao topo (a altura pode exceder e fazer scroll). */
  ui.fitWidth = function (canvas) {
    canvas.resized();
    canvas.zoom('fit-viewport', 'auto');   // repõe a vista e dá o tamanho do diagrama
    var inner = canvas.viewbox().inner, outer = canvas.viewbox().outer;
    if (!inner || !inner.width) return;
    var scale = (outer.width - 2 * FIT_PAD) / inner.width;
    canvas.viewbox({ x: inner.x - FIT_PAD / scale, y: inner.y - FIT_PAD / scale, width: outer.width / scale, height: outer.height / scale });
  };

  /* Tamanho original (zoom 100%), ao topo; à esquerda, ou centrado se couber na largura. */
  ui.fitOriginal = function (canvas) {
    canvas.resized();
    canvas.zoom('fit-viewport', 'auto');
    var inner = canvas.viewbox().inner, outer = canvas.viewbox().outer;
    if (!inner) return;
    // à esquerda se for mais largo que a janela; centrado na horizontal se couber
    var x = inner.width + 2 * FIT_PAD < outer.width ? inner.x - (outer.width - inner.width) / 2 : inner.x - FIT_PAD;
    canvas.viewbox({ x: x, y: inner.y - FIT_PAD, width: outer.width, height: outer.height });
  };

  /*
   * Põe os elementos no centro da vista, sem mudar o zoom. Se não couberem todos, centra o primeiro.
   * Só conta o que está no plano visível; sem nenhum, a vista fica como está.
   */
  ui.centerOn = function (canvas, elements) {
    var root = canvas.getRootElement();
    var list = elements.filter(function (e) { return e && canvas.findRoot(e) === root; });
    if (!list.length) return;
    var vb = canvas.viewbox();
    var left = Math.min.apply(null, list.map(function (e) { return e.x; }));
    var top = Math.min.apply(null, list.map(function (e) { return e.y; }));
    var width = Math.max.apply(null, list.map(function (e) { return e.x + e.width; })) - left;
    var height = Math.max.apply(null, list.map(function (e) { return e.y + e.height; })) - top;
    if (width > vb.width || height > vb.height) { left = list[0].x; top = list[0].y; width = list[0].width; height = list[0].height; }
    canvas.viewbox({ x: left + (width - vb.width) / 2, y: top + (height - vb.height) / 2, width: vb.width, height: vb.height });
  };

  var ZOOM_STEP = 1.25, ZOOM_MIN = 0.2, ZOOM_MAX = 4;

  var PAN_STEP = 2 / 3;   // fração da largura visível
  var PAN_MS = 450;       // duração de uma deslocação

  /*
   * Desloca a vista na horizontal (dir: -1 esquerda, 1 direita), sem passar os limites do diagrama,
   * a acelerar no arranque e a travar na chegada. Um clique a meio soma um passo ao destino e mantém
   * a velocidade; se a vista for mexida entretanto (arrasto, zoom, ajuste), a animação desiste.
   */
  ui.pan = function (canvas, dir) {
    var vb = canvas.viewbox(), inner = vb.inner;
    if (!inner || !inner.width) return;
    var run = canvas.wfPan;
    if (run && Math.abs(vb.x - run.x) > 0.5) run = null;
    var pad = FIT_PAD / vb.scale;
    var min = inner.x - pad, max = inner.x + inner.width + pad - vb.width;
    var from = run ? run.to : vb.x;
    var to = from + dir * PAN_STEP * vb.width;
    // nunca anda para o lado contrário (vista já para lá do limite, ou diagrama todo visível)
    to = dir < 0 ? Math.min(from, Math.max(to, min)) : Math.max(from, Math.min(to, max));
    if (to === from) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      canvas.scroll({ dx: (vb.x - to) * vb.scale, dy: 0 });
      return;
    }
    var dist = to - vb.x;
    // velocidade inicial (por duração): a que já levava, se for no mesmo sentido; até 3×dist não ultrapassa o destino
    var v = run && run.v * dist > 0 ? Math.sign(dist) * Math.min(Math.abs(run.v), 3 * Math.abs(dist)) : 0;
    var next = canvas.wfPan = { x: vb.x, to: to, v: v };
    var x0 = vb.x, start = performance.now();
    requestAnimationFrame(function frame(now) {
      if (canvas.wfPan !== next || !canvas.getContainer().isConnected) return;
      var cur = canvas.viewbox();
      if (Math.abs(cur.x - next.x) > 0.5) { canvas.wfPan = null; return; }
      var s = Math.min(1, Math.max(0, (now - start) / PAN_MS));
      // cúbica de Hermite: parte de x0 com velocidade v e chega a `to` parada
      var x = x0 + dist * s * s * (3 - 2 * s) + v * s * (1 - s) * (1 - s);
      next.v = dist * 6 * s * (1 - s) + v * (1 - s) * (1 - 3 * s);
      canvas.scroll({ dx: (cur.x - x) * cur.scale, dy: 0 });
      next.x = x;
      if (s < 1) requestAnimationFrame(frame);
      else canvas.wfPan = null;
    });
  };

  function triangle(points) {
    return '<svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true"><polygon points="' + points + '"/></svg>';
  }

  /* Botões de aproximar/afastar (centrados na vista) e de deslocar; `getCanvas` porque o diagrama carrega depois. */
  ui.zoomButtons = function (getCanvas) {
    function zoomBy(factor) {
      var canvas = getCanvas();
      if (!canvas) return;
      var outer = canvas.viewbox().outer;
      var scale = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, canvas.zoom() * factor));
      canvas.zoom(scale, { x: outer.width / 2, y: outer.height / 2 });
    }
    function panBy(dir) {
      var canvas = getCanvas();
      if (canvas) ui.pan(canvas, dir);
    }
    return [
      h('button', { type: 'button', class: 'fit-btn fit-btn-2', title: t('Aproximar'), 'aria-label': t('Aproximar'), onclick: function () { zoomBy(ZOOM_STEP); } }, '+'),
      h('button', { type: 'button', class: 'fit-btn fit-btn-3', title: t('Afastar'), 'aria-label': t('Afastar'), onclick: function () { zoomBy(1 / ZOOM_STEP); } }, '−'),
      h('button', { type: 'button', class: 'fit-btn fit-btn-4', title: t('Deslocar para a esquerda'), 'aria-label': t('Deslocar para a esquerda'), innerHTML: triangle('2,7 11,2 11,12'), onclick: function () { panBy(-1); } }),
      h('button', { type: 'button', class: 'fit-btn fit-btn-5', title: t('Deslocar para a direita'), 'aria-label': t('Deslocar para a direita'), innerHTML: triangle('12,7 3,2 3,12'), onclick: function () { panBy(1); } })
    ];
  };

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

  // Pede um texto; devolve a string ou null se cancelado.
  // Com `extraLabel`, mostra um segundo campo (opcional) e devolve {value, extra}.
  ui.prompt = function (o) {
    var listId = o.suggestions && o.suggestions.length ? 'dl-' + Math.random().toString(36).slice(2) : '';
    var input = h('input', { type: 'text', value: o.value || '', placeholder: o.placeholder || '' });
    if (o.maxlength) input.setAttribute('maxlength', o.maxlength);
    if (listId) input.setAttribute('list', listId);
    var body = h('label', null, o.label || '', input,
      listId && h('datalist', { id: listId }, o.suggestions.map(function (s) { return h('option', { value: s }); })));
    var extra = o.extraLabel && h('input', { type: 'text', name: 'extra', maxlength: 200 });
    return new Promise(function (resolve) {
      var dlg = h('dialog', { class: 'dlg' });
      function done(v) { dlg.close(); resolve(v); }
      var form = h('form', { onsubmit: function (e) { e.preventDefault(); var v = input.value.trim(); if (v || o.allowEmpty) done(extra ? { value: v, extra: extra.value.trim() } : v); } },
        h('h2', null, o.title), body, extra && h('label', null, o.extraLabel, extra),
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
