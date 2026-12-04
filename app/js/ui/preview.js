/* Pré-visualização de documentos ligados por URI: escolhe o renderizador pelo tipo (extensão do URI). */
(function () {
  var h = WF.util.h, t = WF.i18n.t;
  var ui = (WF.ui = WF.ui || {});

  var EXT = {
    image: 'png jpg jpeg gif webp svg avif bmp ico',
    pdf: 'pdf',
    video: 'mp4 webm ogv mov m4v',
    audio: 'mp3 wav oga m4a flac aac',
    markdown: 'md markdown',
    csv: 'csv tsv',
    json: 'json',
    text: 'txt log xml yaml yml toml ini conf rtf js css',
    html: 'html htm',
    office: 'doc docx xls xlsx ppt pptx odt ods odp'
  };
  var BY_EXT = {};
  Object.keys(EXT).forEach(function (k) { EXT[k].split(' ').forEach(function (e) { BY_EXT[e] = k; }); });

  function ext(uri) {
    var path = uri.split('#')[0].split('?')[0];
    var m = /\.([a-z0-9]+)$/i.exec(path);
    return m ? m[1].toLowerCase() : '';
  }

  // Serviços conhecidos que oferecem uma vista incorporável
  function embedUrl(uri) {
    var m = /^https:\/\/docs\.google\.com\/(document|spreadsheets|presentation)\/d\/([\w-]+)/.exec(uri);
    if (m) return 'https://docs.google.com/' + m[1] + '/d/' + m[2] + '/preview';
    m = /^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)/.exec(uri);
    if (m) return 'https://drive.google.com/file/d/' + m[1] + '/preview';
    m = /^https:\/\/(?:www\.)?youtube\.com\/watch\?(?:.*&)?v=([\w-]{6,})/.exec(uri) || /^https:\/\/youtu\.be\/([\w-]{6,})/.exec(uri);
    if (m) return 'https://www.youtube-nocookie.com/embed/' + m[1];
    return null;
  }

  function kind(uri) {
    if (/^\s*data:/i.test(uri)) return 'none';
    if (embedUrl(uri)) return 'embed';
    return BY_EXT[ext(uri)] || 'web';
  }

  // ---- Markdown mínimo (só nós DOM, nunca innerHTML) ----
  function inline(text) {
    var out = [], re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\([^)\s]+\))/g, last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push(text.slice(last, m.index));
      var s = m[0];
      if (m[1]) out.push(h('code', null, s.slice(1, -1)));
      else if (m[2]) out.push(h('strong', null, s.slice(2, -2)));
      else if (m[3]) out.push(h('em', null, s.slice(1, -1)));
      else {
        var p = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(s);
        out.push(!WF.util.safeUri(p[2]) ? p[1]
          : h('a', { href: p[2], target: '_blank', rel: 'noopener noreferrer' }, p[1]));
      }
      last = m.index + s.length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }
  function markdown(src) {
    var root = h('div', { class: 'md' }), lines = src.replace(/\r/g, '').split('\n'), i = 0, m;
    while (i < lines.length) {
      var l = lines[i];
      if (/^```/.test(l)) {
        var code = []; i++;
        while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]);
        i++; root.append(h('pre', null, code.join('\n')));
      } else if ((m = /^(#{1,6})\s+(.*)$/.exec(l))) { root.append(h('h' + m[1].length, null, inline(m[2]))); i++; }
      else if (/^\s*([-*+]|\d+\.)\s+/.test(l)) {
        var ordered = /^\s*\d+\./.test(l), items = [];
        while (i < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i])) items.push(h('li', null, inline(lines[i++].replace(/^\s*([-*+]|\d+\.)\s+/, ''))));
        root.append(h(ordered ? 'ol' : 'ul', null, items));
      } else if (/^>\s?/.test(l)) {
        var q = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, ''));
        root.append(h('blockquote', null, inline(q.join(' '))));
      } else if (/^\s*(---|\*\*\*)\s*$/.test(l)) { root.append(h('hr')); i++; }
      else if (!l.trim()) i++;
      else {
        var para = [];
        while (i < lines.length && lines[i].trim() && !/^(```|#{1,6}\s|>\s?|\s*([-*+]|\d+\.)\s+)/.test(lines[i])) para.push(lines[i++]);
        root.append(h('p', null, inline(para.join(' '))));
      }
    }
    return root;
  }

  // ---- CSV/TSV ----
  function parseCsv(src, sep) {
    var rows = [], row = [], cell = '', q = false;
    for (var i = 0; i < src.length; i++) {
      var c = src[i];
      if (q) { if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else if (c !== '\r') cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  function table(src, uri) {
    var sep = ext(uri) === 'tsv' ? '\t' : (src.split('\n')[0].split(';').length > src.split('\n')[0].split(',').length ? ';' : ',');
    var rows = parseCsv(src, sep).slice(0, 1000);
    if (!rows.length) return h('p', { class: 'muted' }, t('(vazio)'));
    return h('div', { class: 'csv' }, h('table', null,
      h('thead', null, h('tr', null, rows[0].map(function (c) { return h('th', null, c); }))),
      h('tbody', null, rows.slice(1).map(function (r) { return h('tr', null, r.map(function (c) { return h('td', null, c); })); }))));
  }

  function frame(src, sandbox) {
    var a = { class: 'pv-frame', src: src, title: src, referrerpolicy: 'no-referrer', allow: '' };
    a.sandbox = sandbox ? 'allow-scripts' : '';   // nunca sem sandbox: sem allow-same-origin a página não acede à app
    return h('iframe', a);
  }
  function unavailable(msg) { return h('p', { class: 'pv-msg muted' }, msg); }

  async function render(uri) {
    if (!WF.util.safeUri(uri)) return unavailable(t('Sem pré-visualização.'));
    var k = kind(uri);
    if (k === 'image') return h('img', { class: 'pv-img', src: uri, alt: uri, referrerpolicy: 'no-referrer' });
    if (k === 'video') return h('video', { class: 'pv-media', src: uri, controls: true });
    if (k === 'audio') return h('audio', { class: 'pv-audio', src: uri, controls: true });
    if (k === 'pdf') return frame(uri, false);
    if (k === 'embed') return frame(embedUrl(uri), true);
    if (k === 'html' || k === 'web') return frame(uri, true);
    if (k === 'office') return unavailable(t('Este tipo de documento não pode ser pré-visualizado no navegador. Abra-o numa nova janela.'));
    if (k === 'none') return unavailable(t('Sem pré-visualização.'));
    // Tipos de texto: obtidos por fetch (requer CORS)
    try {
      var res = await fetch(uri, { referrerPolicy: 'no-referrer', credentials: 'omit' });
      if (!res.ok) throw new Error(res.status);
      var text = await res.text();
      if (text.length > 200000) text = text.slice(0, 200000) + '\n…';   // limita também o custo do renderizador de Markdown
      if (k === 'markdown') return markdown(text);
      if (k === 'csv') return table(text, uri);
      if (k === 'json') { try { text = JSON.stringify(JSON.parse(text), null, 2); } catch (e) { /* mostra tal como está */ } }
      return h('pre', { class: 'pv-text' }, text);
    } catch (e) {
      return unavailable(t('Não foi possível obter o documento (o servidor pode não permitir acesso de outra origem). Abra-o numa nova janela.'));
    }
  }

  // Pré-visualizar contacta o servidor do documento (revela o IP e pode correr o código dessa página
  // num iframe isolado): pede confirmação uma vez por origem externa; "lembrar" guarda-a neste browser.
  var TRUST_KEY = 'wf.trustedOrigins';
  function trusted() { try { return JSON.parse(localStorage.getItem(TRUST_KEY)) || []; } catch (e) { return []; } }
  function originOf(uri) {
    try { var u = new URL(uri, location.href); return /^https?:$/.test(u.protocol) && u.origin !== location.origin ? u.origin : null; } catch (e) { return null; }
  }
  async function allowed(uri) {
    var o = originOf(uri);
    if (!o || trusted().indexOf(o) >= 0) return true;
    var remember = h('input', { type: 'checkbox' });
    var ok = await ui.confirm({ title: t('Pré-visualizar documento externo'), ok: t('Carregar'),
      body: h('div', null, h('p', null, t('A pré-visualização liga ao servidor {origin}, que fica a saber o seu endereço IP, e mostra o conteúdo numa janela isolada.', { origin: o })),
        h('label', null, remember, ' ', t('Confiar neste servidor neste browser'))) });
    if (ok && remember.checked) { try { localStorage.setItem(TRUST_KEY, JSON.stringify(trusted().concat(o))); } catch (e) { /* sem armazenamento */ } }
    return ok;
  }

  // Abre a pré-visualização num diálogo
  ui.preview = async function (uri, title) {
    if (!(await allowed(uri))) return;
    var body = h('div', { class: 'pv-body' }, h('p', { class: 'muted' }, t('A carregar…')));
    var dlg = h('dialog', { class: 'dlg preview' });
    dlg.append(h('div', { class: 'pv-head' },
      h('strong', { class: 'pv-title', title: uri }, title || uri),
      h('span', { class: 'spacer' }),
      h('a', { class: 'ext', href: uri, target: '_blank', rel: 'noopener noreferrer' }, t('↗ abrir')),
      h('button', { type: 'button', onclick: function () { dlg.close(); } }, t('Fechar'))), body);
    dlg.addEventListener('close', function () { dlg.remove(); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    document.body.append(dlg);
    dlg.showModal();
    render(uri).then(function (node) { body.replaceChildren(node); });
  };
})();
