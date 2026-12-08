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

  // Data local 'AAAA-MM-DD' de um instante ISO ('' se inválido)
  function localDate(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function ymdMs(ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd));
    if (!m) return NaN;
    var ms = Date.UTC(+m[1], m[2] - 1, +m[3]);
    return new Date(ms).toISOString().slice(0, 10) === ymd ? ms : NaN;
  }
  // 'AAAA-MM-DD' + n dias/semanas/meses (n pode ser negativo). Meses de calendário, com ajuste ao fim do mês
  // (31 jan + 1 mês = 28/29 fev). '' se a data ou a unidade forem inválidas.
  function addPeriod(ymd, n, unit) {
    var ms = ymdMs(ymd);
    if (isNaN(ms) || !isFinite(n)) return '';
    var d = new Date(ms);
    if (unit === 'days' || unit === 'weeks') d = new Date(ms + n * (unit === 'weeks' ? 7 : 1) * 86400000);
    else if (unit === 'months') {
      var day = d.getUTCDate(), total = d.getUTCFullYear() * 12 + d.getUTCMonth() + n;
      var y = Math.floor(total / 12), mo = total - y * 12;
      d = new Date(Date.UTC(y, mo, Math.min(day, new Date(Date.UTC(y, mo + 1, 0)).getUTCDate())));
    } else return '';
    if (isNaN(d) || d.getUTCFullYear() < 1 || d.getUTCFullYear() > 9999) return '';
    return d.toISOString().slice(0, 10);
  }
  // Dias de a até b (positivo se b é depois de a); NaN se alguma data for inválida
  function diffDays(a, b) { return Math.round((ymdMs(b) - ymdMs(a)) / 86400000); }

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

  // Hierarquia de pastas das instâncias: "2026/Cliente A/Assunto" -> ['2026','Cliente A','Assunto'].
  // Profundidade arbitrária; remove carateres inválidos em nomes de pasta, '.', '..' e segmentos vazios.
  function parseFolder(v) {
    var parts = Array.isArray(v) ? v : String(v == null ? '' : v).split(/[\/\\>]/);
    return parts.map(function (p) {
      return String(p).replace(/[:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
    }).filter(Boolean);
  }
  // Só ligações http(s), mailto ou relativas. Os browsers ignoram tabs/quebras de linha dentro do esquema
  // ("java\tscript:"), por isso o esquema é verificado depois de remover espaços e carateres de controlo.
  function safeUri(uri) {
    if (typeof uri !== 'string') return null;
    var s = uri.replace(/[\u0000-\u0020\u007f-\u009f\u200b-\u200f\u2028\u2029\ufeff]/g, '');
    if (!s) return null;
    var m = /^([a-z][a-z0-9+.\-]*):/i.exec(s);
    if (m && !/^(https?|mailto)$/i.test(m[1])) return null;
    if (/^[\\/]{2}/.test(s) && /^[\\]/.test(s)) return null;
    return uri.trim();
  }
  // Caminho de ficheiro local a partir de "file:///…" (decodificado). Não é uma ligação clicável: os browsers
  // não abrem file: a partir de páginas http(s), por isso a app mostra o caminho para ser copiado.
  function localPath(uri) {
    if (typeof uri !== 'string') return null;
    var m = /^file:\/\/([^/?#]*)([^?#]*)/i.exec(uri.trim());
    if (!m) return null;
    var host = m[1], path = m[2];
    try { path = decodeURIComponent(path); } catch (e) { /* mantém o texto como está */ }
    if (/[\u0000-\u001f\u007f]/.test(path) || (!host && !path)) return null;
    if (host && host.toLowerCase() !== 'localhost') path = '//' + host + path;   // partilha de rede (UNC)
    return /^\/[a-z]:[\/\\]/i.test(path) ? path.slice(1) : path;               // file:///C:/x → C:/x
  }
  // Ligação "docs:pasta/ficheiro.pdf": caminho relativo à pasta de documentos escolhida no browser.
  // Devolve o caminho normalizado (separador "/"), ou null se não for uma ligação docs: válida (sem "..", sem vazio).
  function docsPath(uri) {
    if (typeof uri !== 'string') return null;
    var m = /^docs:(.*)$/i.exec(uri.trim());
    if (!m) return null;
    var p = m[1];
    try { p = decodeURIComponent(p); } catch (e) { /* mantém o texto como está */ }
    var parts = p.replace(/\\/g, '/').split('/').filter(Boolean);
    if (!parts.length || parts.some(function (x) { return x === '.' || x === '..' || /[\u0000-\u001f\u007f]/.test(x); })) return null;
    return parts.join('/');
  }
  // Tipo MIME ao abrir um documento local. Nunca HTML/SVG/XML/JS: um blob: herda a origem da app, por isso
  // esses ficheiros abrem como texto simples. Desconhecidos → download.
  var DOC_TYPES = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
    mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg',
    txt: 'text/plain', md: 'text/plain', csv: 'text/plain', tsv: 'text/plain', json: 'text/plain', log: 'text/plain',
    html: 'text/plain', htm: 'text/plain', svg: 'text/plain', xml: 'text/plain', js: 'text/plain' };
  function docsType(name) {
    var m = /\.([a-z0-9]+)$/i.exec(String(name));
    return (m && DOC_TYPES[m[1].toLowerCase()]) || 'application/octet-stream';
  }
  function folderLabel(f) { return (f || []).join(' / '); }

  var COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

  // Comparação de valores de ordenação: vazios no fim; números; listas (ex.: pasta) segmento a segmento; texto "natural".
  function compareValues(a, b) {
    var ea = a == null || a === '' || (Array.isArray(a) && !a.length), eb = b == null || b === '' || (Array.isArray(b) && !b.length);
    if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
    if (Array.isArray(a) || Array.isArray(b)) {
      a = [].concat(a); b = [].concat(b);
      for (var i = 0; i < Math.min(a.length, b.length); i++) { var c = compareValues(a[i], b[i]); if (c) return c; }
      return a.length - b.length;
    }
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    return COLLATOR.compare(String(a), String(b));
  }

  // Ordena (cópia) por vários critérios: criteria = [{key, dir:'asc'|'desc'}]; columns[key].value(row) dá o valor.
  // Os vazios ficam sempre no fim, em qualquer direção. Estável: empates mantêm a ordem original.
  function multiSort(rows, criteria, columns) {
    var cs = (criteria || []).filter(function (c) { return columns[c.key]; });
    return rows.map(function (r, i) { return { r: r, i: i }; }).sort(function (x, y) {
      for (var k = 0; k < cs.length; k++) {
        var f = columns[cs[k].key].value, a = f(x.r), b = f(y.r);
        var empty = function (v) { return v == null || v === '' || (Array.isArray(v) && !v.length); };
        if (empty(a) || empty(b)) { if (empty(a) !== empty(b)) return empty(a) ? 1 : -1; continue; }
        var c = compareValues(a, b);
        if (c) return cs[k].dir === 'desc' ? -c : c;
      }
      return x.i - y.i;
    }).map(function (x) { return x.r; });
  }

  return { slug: slug, randomId: randomId, nowIso: nowIso, localDate: localDate, addPeriod: addPeriod, diffDays: diffDays, h: h, fill: fill,
    parseFolder: parseFolder, safeUri: safeUri, localPath: localPath, docsPath: docsPath, docsType: docsType, folderLabel: folderLabel, compareValues: compareValues, multiSort: multiSort };
});
