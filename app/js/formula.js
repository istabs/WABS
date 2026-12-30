/*
 * Fórmulas de entregáveis: expressões aritméticas sobre variáveis (nomes dados a entregáveis).
 *   + - * /  parênteses, menos unário, números decimais (3, 0.5) e variáveis escritas $nome (ex.: $prazo-propostas).
 * Um hífen faz parte do nome quando liga duas letras ($data-início); para subtrair, use espaços ($a - $b).
 * Datas valem o n.º de dias desde 1970-01-01: data - data = dias; data + dias = data.
 * Sem eval: analisador próprio.
 */
(function (root, factory) {
  var api = factory(typeof module === 'object' && module.exports ? require('./i18n.js') : root.WF.i18n);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.WF = root.WF || {}).formula = api;
})(typeof self !== 'undefined' ? self : globalThis, function (i18n) {
  var t = i18n.t;
  var SEG = '[\\p{L}_][\\p{L}\\p{N}_]*';
  var NAME_RE = new RegExp('^' + SEG + '(?:-' + SEG + ')*$', 'u');
  var TOK_NAME = new RegExp(SEG + '(?:-' + SEG + ')*', 'uy');
  var TOK_NUM = /\d+(?:\.\d+)?/y;

  function validName(s) { return typeof s === 'string' && NAME_RE.test(s); }

  function tokenize(src) {
    var out = [], i = 0, m;
    while (i < src.length) {
      var ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      TOK_NUM.lastIndex = i; TOK_NAME.lastIndex = i + 1;
      if ((m = TOK_NUM.exec(src))) { out.push({ k: 'n', v: parseFloat(m[0]), p: i }); i += m[0].length; }
      else if (ch === '$' && (m = TOK_NAME.exec(src))) { out.push({ k: 'v', v: m[0], p: i }); i += m[0].length + 1; }
      else if ((m = /^([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(src.slice(i)))) { // nome seguido de «(»: uma função
        var name = m[1];
        if (!Object.prototype.hasOwnProperty.call(FUNCTIONS, name)) throw new Error(t('Fórmula inválida: função desconhecida «{name}» (as variáveis escrevem-se com $).', { name: name }));
        out.push({ k: 'f', v: name, p: i }); i += name.length;
      }
      else if ('+-*/()'.indexOf(ch) >= 0) { out.push({ k: ch, p: i }); i++; }
      else throw new Error(t('Fórmula inválida: carácter «{ch}» na posição {pos}.', { ch: ch, pos: i + 1 }));
    }
    return out;
  }

  /* ---- dias úteis ---- */
  // feriados: os de uma só vez ('AAAA-MM-DD') e os que se repetem todos os anos ('MM-DD')
  var once = {}, yearly = {};
  function setHolidays(list) {
    once = {}; yearly = {};
    (list || []).forEach(function (x) {
      if (x.yearly) yearly[x.date.slice(5)] = true; else once[x.date] = true;
    });
  }
  // n em dias desde 1970-01-01 (uma quinta-feira)
  function isWorkingDay(n) {
    var dow = (((n + 4) % 7) + 7) % 7;
    if (dow === 0 || dow === 6) return false;
    var d = new Date(n * DAY);
    if (isNaN(d)) return true;
    var ymd = d.toISOString().slice(0, 10);
    return !once[ymd] && !yearly[ymd.slice(5)];
  }
  // A própria data, se for dia útil; senão o dia útil seguinte
  function nextWorkingDay(x) {
    var n = Math.round(x);
    for (var i = 0; i < 3660; i++, n++) if (isWorkingDay(n)) return n;
    return null;
  }
  var FUNCTIONS = { diautil: nextWorkingDay };

  // -> {ast, vars:[nomes]}; lança Error se a sintaxe for inválida
  function parse(src) {
    var toks = tokenize(String(src || '')), pos = 0, vars = [];
    function fail() { throw new Error(t('Fórmula inválida.')); }
    function peek() { return toks[pos]; }
    function expr() {
      var a = term();
      while (peek() && (peek().k === '+' || peek().k === '-')) { var op = toks[pos++].k; a = { op: op, a: a, b: term() }; }
      return a;
    }
    function term() {
      var a = unary();
      while (peek() && (peek().k === '*' || peek().k === '/')) { var op = toks[pos++].k; a = { op: op, a: a, b: unary() }; }
      return a;
    }
    function unary() {
      if (peek() && peek().k === '-') { pos++; return { neg: unary() }; }
      return atom();
    }
    function atom() {
      var tk = toks[pos++];
      if (!tk) fail();
      if (tk.k === 'n') return { n: tk.v };
      if (tk.k === 'v') { if (vars.indexOf(tk.v) < 0) vars.push(tk.v); return { v: tk.v }; }
      if (tk.k === 'f') {
        if (!peek() || peek().k !== '(') fail();
        return { f: tk.v, a: atom() }; // o argumento é a expressão entre parênteses
      }
      if (tk.k === '(') { var e = expr(); if (!peek() || peek().k !== ')') fail(); pos++; return e; }
      fail();
    }
    if (!toks.length) fail();
    var ast = expr();
    if (pos < toks.length) fail();
    return { ast: ast, vars: vars };
  }

  // lookup(nome) -> número ou undefined. Devolve número, ou null se faltar uma variável / divisão por zero.
  function evaluate(ast, lookup) {
    function ev(n) {
      if (n.n !== undefined) return n.n;
      if (n.v !== undefined) { var x = lookup(n.v); return typeof x === 'number' && isFinite(x) ? x : null; }
      if (n.f) { var x1 = ev(n.a); return x1 === null || !isFinite(x1) ? null : FUNCTIONS[n.f](x1); }
      if (n.neg) { var r = ev(n.neg); return r === null ? null : -r; }
      var a = ev(n.a), b = ev(n.b);
      if (a === null || b === null) return null;
      switch (n.op) {
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        default: return b === 0 ? null : a / b;
      }
    }
    var v = ev(ast);
    return v === null || !isFinite(v) ? null : v;
  }

  /* ---- valores canónicos <-> números ---- */
  var DAY = 86400000;
  function toNum(type, canon) {
    if (canon === '' || canon == null) return undefined;
    if (type === 'date' || type === 'today') { var ms = Date.parse(canon + 'T00:00:00Z'); return isNaN(ms) ? undefined : ms / DAY; }
    if (type === 'money' || type === 'number' || type === 'real') { var n = parseFloat(canon); return isFinite(n) ? n : undefined; }
    return undefined;
  }
  function fromNum(type, n) {
    if (n === null || !isFinite(n)) return '';
    if (type === 'date' || type === 'today') { var d = new Date(Math.round(n) * DAY); return isNaN(d) || d.getUTCFullYear() < 1 || d.getUTCFullYear() > 9999 ? '' : d.toISOString().slice(0, 10); }
    if (type === 'money') return n.toFixed(2);
    if (type === 'number') return String(Math.round(n));
    if (type === 'real') return String(+n.toFixed(10));
    return '';
  }

  return { setHolidays: setHolidays, validName: validName, parse: parse, evaluate: evaluate, toNum: toNum, fromNum: fromNum };
});
