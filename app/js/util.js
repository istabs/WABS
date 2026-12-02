/* Utilitários gerais: slug, ids, datas e helper de DOM. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.WF = root.WF || {}).util = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {

  // "Admissão de João" -> "admissao-de-joao"
  function slug(s) {
    return String(s == null ? '' : s)
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  var ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

  // Id aleatório curto, ex.: randomId('in_') -> "in_k3f9aq"
  function randomId(prefix, len) {
    len = len || 6;
    var out = '', i;
    var c = typeof globalThis !== 'undefined' && globalThis.crypto;
    if (c && c.getRandomValues) {
      var buf = new Uint8Array(len);
      c.getRandomValues(buf);
      for (i = 0; i < len; i++) out += ALPHABET[buf[i] % ALPHABET.length];
    } else {
      for (i = 0; i < len; i++) out += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    }
    return (prefix || '') + out;
  }

  // Data/hora ISO 8601 UTC sem milissegundos: 2026-12-01T16:00:00Z
  function nowIso(date) {
    return (date || new Date()).toISOString().replace(/\.\d{3}Z$/, 'Z');
  }

  // Helper mínimo de DOM: h('div', {class:'x', onclick: fn}, 'texto', outroNo)
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k in el && k !== 'list') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || c === false) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x != null && x !== false) el.append(x); });
      else el.append(c);
    }
    return el;
  }

  // Como el.replaceChildren(...), mas ignora null/undefined/false (o DOM imprimiria "false")
  function fill(el) {
    var kids = [];
    (function add(list) {
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (c == null || c === false) continue;
        if (Array.isArray(c)) add(c); else kids.push(c);
      }
    })(Array.prototype.slice.call(arguments, 1));
    el.replaceChildren.apply(el, kids);
    return el;
  }

  return { slug: slug, randomId: randomId, nowIso: nowIso, h: h, fill: fill };
});
