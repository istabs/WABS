/* Router por hash: #/  #/instances  #/tasks  #/users  #/w/<id>#/w/<id>/edit  #/w/<id>/i/<instId> */
(function () {
  var ui = (WF.ui = WF.ui || {});

  function parse(hash) {
    var parts;
    try { parts = String(hash || '').replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent); }
    catch (e) { return { name: 'notfound', params: {} }; }   // %-sequência malformada
    if (!parts.length) return { name: 'home', params: {} };
    if (['instances', 'tasks', 'users'].indexOf(parts[0]) >= 0 && !parts[1]) return { name: parts[0], params: {} };
    if (parts[0] === 'w' && parts[1]) {
      if (parts[2] === 'edit') return { name: 'edit', params: { wf: parts[1] } };
      if (parts[2] === 'i' && parts[3]) return { name: 'instance', params: { wf: parts[1], inst: parts[3] } };
      if (!parts[2]) return { name: 'workflow', params: { wf: parts[1] } };
    }
    return { name: 'notfound', params: {} };
  }

  function href(name, params) {
    params = params || {};
    var e = encodeURIComponent;
    if (name === 'workflow') return '#/w/' + e(params.wf);
    if (name === 'edit') return '#/w/' + e(params.wf) + '/edit';
    if (name === 'instance') return '#/w/' + e(params.wf) + '/i/' + e(params.inst);
    if (name === 'instances' || name === 'tasks' || name === 'users') return '#/' + name;
    return '#/';
  }

  ui.router = { parse: parse, href: href };
})();
