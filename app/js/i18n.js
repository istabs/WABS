/*
 * Internacionalização. A chave de cada texto é o próprio texto em português (a língua do código-fonte):
 *   t('Apagar «{name}»?', { name: x })   →  en: 'Delete "{name}"?'  (etc.)
 * Línguas: en (por omissão), pt, fr, de. Para 'pt' devolve-se a chave; sem tradução, a chave (português).
 * Os dicionários registam-se com add({ 'chave pt': { en: '…', fr: '…', de: '…' } }) em app/js/i18n/*.js.
 * Nunca traduzir texto que é gravado nos ficheiros .toml/.bpmn (só texto mostrado).
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.WF = root.WF || {}).i18n = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
  var LANGS = [['en', 'English', 'en-GB'], ['pt', 'Português', 'pt-PT'], ['fr', 'Français', 'fr-FR'], ['de', 'Deutsch', 'de-DE']];
  var dict = {};
  var lang = 'en';

  function valid(l) { return LANGS.some(function (x) { return x[0] === l; }); }

  function load() {
    try { var l = root.localStorage && root.localStorage.getItem('wf.lang'); if (valid(l)) lang = l; } catch (e) { /* sem armazenamento */ }
  }
  load();

  function add(entries) {
    Object.keys(entries).forEach(function (k) { dict[k] = Object.assign(dict[k] || {}, entries[k]); });
  }

  function t(key, vars) {
    var s = lang === 'pt' ? key : ((dict[key] && dict[key][lang]) || key);
    if (vars) s = s.replace(/\{(\w+)\}/g, function (m, n) { return n in vars ? String(vars[n]) : m; });
    return s;
  }

  function setLang(l) {
    if (!valid(l)) return;
    lang = l;
    try { if (root.localStorage) root.localStorage.setItem('wf.lang', l); } catch (e) { /* ignora */ }
    if (root.document && root.document.documentElement) root.document.documentElement.lang = locale();
  }

  function locale() { return LANGS.filter(function (x) { return x[0] === lang; })[0][2]; }

  if (root.document && root.document.documentElement) root.document.documentElement.lang = locale();

  return { t: t, add: add, setLang: setLang, getLang: function () { return lang; }, locale: locale, LANGS: LANGS, _dict: dict };
});
