/* Versão da aplicação (SemVer: MAJOR.MINOR.PATCH). Tem de coincidir com "version" em package.json (há um teste). */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.WF = root.WF || {}).version = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  return '3.16.1';
});
