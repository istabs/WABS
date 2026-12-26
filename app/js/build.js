/* Impressão digital dos ficheiros da aplicação que esta página corre, escrita por `npm run stamp` (tools/stamp.js)
 * e igual a BUILD em sw.js. Um service worker que tome conta da página com outra impressão traz uma versão nova. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.WF = root.WF || {}).build = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  return '2080bcd31fb389ae';
});
