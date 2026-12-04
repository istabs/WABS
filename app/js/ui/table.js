/* Ordenação por vários critérios e agrupamento por pastas, partilhados pelas tabelas de instâncias. */
(function () {
  var h = WF.util.h, ui = WF.ui, t = WF.i18n.t;

  // columns: {key: {label: () => texto, value: row => valor}}; sort: [{key, dir}] (muda no sítio)
  function find(sort, key) { for (var i = 0; i < sort.length; i++) if (sort[i].key === key) return i; return -1; }
  function arrow(dir) { return dir === 'desc' ? '↓' : '↑'; }

  // Clique no cabeçalho: ordena só por esta coluna (alterna a direção). Shift+clique: acrescenta/alterna como critério adicional.
  ui.sortToggle = function (sort, key, additive) {
    var i = find(sort, key);
    if (additive) {
      if (i < 0) sort.push({ key: key, dir: 'asc' });
      else if (sort[i].dir === 'asc') sort[i].dir = 'desc';
      else sort.splice(i, 1);
    } else {
      var dir = i === 0 && sort.length === 1 && sort[0].dir === 'asc' ? 'desc' : 'asc';
      sort.splice(0, sort.length, { key: key, dir: dir });
    }
  };

  ui.sortHeader = function (columns, key, sort, repaint, cls) {
    var i = find(sort, key);
    return h('th', {
      class: 'sortable ' + (cls || ''), title: t('Clique para ordenar; Shift+clique acrescenta um critério'),
      onclick: function (e) { ui.sortToggle(sort, key, e.shiftKey); repaint(); }
    }, columns[key].label(), i >= 0 && h('span', { class: 'sort-mark' }, ' ' + arrow(sort[i].dir) + (sort.length > 1 ? (i + 1) : '')));
  };

  // Barra "Ordenar por: 1 Pasta ↑ ×  2 Atualizada ↓ ×  [+ critério]"
  ui.sortBar = function (columns, sort, repaint) {
    var box = h('div', { class: 'sortbar' });
    function draw() {
      var unused = Object.keys(columns).filter(function (k) { return find(sort, k) < 0; });
      WF.util.fill(box, h('span', { class: 'muted' }, t('Ordenar por:')),
        sort.map(function (c, i) {
          return h('span', { class: 'chip' },
            h('button', { type: 'button', class: 'link', title: t('Inverter a direção'), onclick: function () { c.dir = c.dir === 'asc' ? 'desc' : 'asc'; repaint(); } },
              (i + 1) + '. ' + columns[c.key].label() + ' ' + arrow(c.dir)),
            h('button', { type: 'button', class: 'link', title: t('Remover critério'), onclick: function () { sort.splice(i, 1); repaint(); } }, '×'));
        }),
        unused.length > 0 && h('select', { onchange: function (e) { if (e.target.value) { sort.push({ key: e.target.value, dir: 'asc' }); repaint(); } } },
          h('option', { value: '' }, t('+ critério')),
          unused.map(function (k) { return h('option', { value: k }, columns[k].label()); })));
    }
    draw();
    box.refresh = draw;   // a página chama-o em cada repaint (os cabeçalhos também mudam os critérios)
    return box;
  };

  // Linhas da tabela, com cabeçalhos de pasta (um por nível que mude) quando `group` está ativo.
  // rows: [{folder, …}] já ordenadas; rowFn(row) -> <tr>
  ui.groupedRows = function (rows, colspan, group, rowFn) {
    var out = [], prev = [];
    rows.forEach(function (r) {
      if (group) {
        var f = r.folder || [], i = 0;
        while (i < prev.length && i < f.length && prev[i] === f[i]) i++;
        for (; i < f.length; i++) {
          out.push(h('tr', { class: 'group' }, h('td', { colspan: colspan, style: 'padding-left:' + (8 + i * 18) + 'px' }, '📁 ' + f[i])));
        }
        prev = f;
      }
      out.push(rowFn(r, group ? (r.folder || []).length : 0));
    });
    return out;
  };

  // Texto da pasta para mostrar numa célula ("2026 / Cliente A")
  ui.folderText = function (folder) { return WF.util.folderLabel(folder); };

  // Pede uma pasta (texto "a/b/c"), com as existentes como sugestões; devolve segmentos, ou null se cancelado
  ui.askFolder = async function (repo, wfId, o) {
    var existing = [];
    try { existing = await repo.instanceFolders(wfId); } catch (e) { /* sem sugestões */ }
    var v = await ui.prompt({
      title: o.title, label: o.label || t('Pasta (níveis separados por /, ex.: 2026/Cliente A; vazio = raiz)'), ok: o.ok,
      value: WF.util.parseFolder(o.value).join('/'), allowEmpty: true,
      suggestions: existing.map(function (f) { return f.join('/'); })
    });
    return v == null ? null : WF.util.parseFolder(v);
  };
})();
