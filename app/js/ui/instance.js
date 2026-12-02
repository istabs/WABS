/*
 * #/w/<id>/i/<instId> — seguimento de uma instância.
 * Esquerda: diagrama (viewer) com marcadores por estado e etiquetas "marcadas/total".
 * Direita: decisões pendentes, cartões das atividades ativas (checklist), lista de atividades,
 * órfãos, notas e histórico. Cada ação grava o ficheiro de imediato.
 */
(function () {
  var h = WF.util.h, fill = WF.util.fill, ui = WF.ui, E = WF.engine;

  var STATE_LABEL = { pending: 'Pendente', active: 'Ativa', waiting: 'À espera', done: 'Concluída' };
  var EVENT_LABEL = {
    create: 'Criada', check: 'Entrada marcada', uncheck: 'Entrada desmarcada', complete: 'Atividade concluída',
    force: 'Concluída à força', skip: 'Saltada', reopen: 'Atividade reaberta', decide: 'Decisão',
    undecide: 'Decisão reaberta', rework: 'Retrabalho', cancel: 'Cancelada', reactivate: 'Reativada', cleanup: 'Limpeza', start: 'Atividade iniciada', redate: 'Data de conclusão alterada', boundary: 'Evento disparado', interrupt: 'Atividade interrompida', redate_start: 'Data de início alterada', uri: 'URI alterado', note: 'Nota alterada', value: 'Valor alterado', notes: 'Notas da instância'
  };
  var MARKERS = ['wf-done', 'wf-active', 'wf-waiting', 'wf-pending', 'wf-forced', 'wf-ahead', 'wf-taken', 'wf-checked', 'wf-selected'];

  // Só cria ligações para URIs seguros (nunca javascript:, data:, vbscript:)
  function safeHref(uri) { return uri && !/^\s*(javascript|data|vbscript):/i.test(uri) ? uri : null; }
  function link(uri, text, cls) {
    var href = safeHref(uri);
    return href ? h('a', { class: cls || 'ext', href: href, target: '_blank', rel: 'noopener noreferrer', title: uri }, text || '↗') : null;
  }

  ui.instance = async function (el, ctx, params) {
    var repo = ctx.repo, ro = ctx.readOnly;
    var loaded = await repo.loadWorkflow(params.wf);
    var wf = loaded.wf, graph = loaded.graph;
    var inst = await repo.loadInstance(params.wf, params.inst);
    var d = E.derive(graph, wf, inst);
    var selected = null;
    var marked = [];   // [{id, cls}] marcadores aplicados no diagrama

    var canvasEl = h('div', { class: 'designer-canvas' });
    var panelEl = h('div', { class: 'instance-panel-body' });
    var barState = h('span');
    var barBtns = h('span', { class: 'btns' });

    fill(el, h('div', { class: 'designer' },
      h('div', { class: 'designer-bar' },
        h('p', { class: 'crumbs' }, h('a', { href: '#/' }, 'Workflows'), ' › ',
          h('a', { href: ui.router.href('workflow', { wf: wf.id }) }, wf.name || wf.id), ' › ', inst.title || inst.id),
        h('span', { class: 'spacer' }), barState, barBtns),
      h('div', { class: 'designer-main' }, canvasEl, h('aside', { class: 'designer-panel instance-panel' }, panelEl))));

    /* ---------- viewer ---------- */
    var viewer = new window.BpmnViewer({ container: canvasEl });
    await viewer.importXML(loaded.xml);
    var canvas = viewer.get('canvas'), registry = viewer.get('elementRegistry'), overlays = viewer.get('overlays');
    var eventBus = viewer.get('eventBus');
    WF.ctx.viewer = viewer;

    ctx.afterMount = function () { canvas.resized(); canvas.zoom('fit-viewport', 'auto'); };
    ctx.cleanup = function () { viewer.destroy(); if (WF.ctx.viewer === viewer) WF.ctx.viewer = null; };

    function nameOf(id) { var n = graph.nodes[id]; return (n && n.name) || id; }

    function mark(id, cls) {
      if (!registry.get(id)) return;
      canvas.addMarker(id, cls);
      marked.push({ id: id, cls: cls });
    }

    function paintDiagram() {
      marked.forEach(function (m) { if (registry.get(m.id)) canvas.removeMarker(m.id, m.cls); });
      marked = [];
      overlays.remove({ type: 'wf' });
      var checkedDo = {};
      Object.keys(d.nodes).forEach(function (id) {
        var n = d.nodes[id];
        var cls = { done: 'wf-done', active: 'wf-active', waiting: 'wf-waiting', pending: 'wf-pending' }[n.status];
        if (n.kind === 'activity' && n.status === 'pending' && n.ahead) cls = 'wf-ahead';
        if (n.kind === 'boundary' && n.armed) cls = 'wf-active';
        mark(id, cls);
        if (n.kind === 'activity') {
          if (n.forced) mark(id, 'wf-forced');
          if (n.total) {
            if (registry.get(id)) overlays.add(id, 'wf', {
              position: { top: -9, right: 14 },
              html: h('div', { class: 'wf-badge' + (n.ruleOk ? ' ok' : '') }, n.checked + '/' + n.total)
            });
          }
          n.inputs.forEach(function (i) { if (i.dataObject && n.checks[i.id] && n.checks[i.id].checked) checkedDo[i.id] = true; });
        }
      });
      Object.keys(checkedDo).forEach(function (id) { mark(id, 'wf-checked'); });
      Object.keys(d.takenFlows).forEach(function (id) { mark(id, 'wf-taken'); });
      if (selected) mark(selected, 'wf-selected');
    }

    eventBus.on('element.click', function (e) {
      var target = e.element.labelTarget || e.element;
      if (d.nodes[target.id] && d.nodes[target.id].kind === 'activity') {
        selected = target.id;
        repaint();
        var card = panelEl.querySelector('[data-activity="' + target.id + '"]');
        if (card) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    });

    /* ---------- gravar ---------- */
    var chain = Promise.resolve();
    function commit(next, opts) {
      inst = next;
      d = E.derive(graph, wf, inst);
      if (!(opts && opts.quiet)) repaint();
      var snapshot = next;
      chain = chain.then(async function () {
        var saved = await ui.saveWithConflict(function (force) { return repo.saveInstance(snapshot, { force: force }); });
        if (!saved) await ctx.refresh(); // voltar ao que está no disco
      });
      return chain;
    }

    function act(name, args, opts) {
      var next;
      try { next = E.actions[name](graph, wf, inst, args); }
      catch (e) { ui.toast(e.message, 'error'); return Promise.resolve(); }
      var ev = next.log.filter(function (e) { return e.event !== 'start'; }).map(function (e) { return e.event; }).pop() || '';
      var p = commit(next, opts);
      if (ev === 'rework') ui.toast('Retrabalho: as atividades do ciclo foram reabertas.');
      return p;
    }

    /* ---------- painel ---------- */

    function can() { return !ro && !inst.cancelled; }

    function stateBadge(n) {
      var t = STATE_LABEL[n.status] + (n.ahead ? ' (antecipadamente)' : '');
      return h('span', { class: 'badge st-' + n.status + (n.forced ? ' forced' : '') }, t);
    }

    async function askNote(title, label) {
      return ui.prompt({ title: title, label: label, ok: 'Confirmar' });
    }

    function listSelect(n, i, c, editable) {
      var opts = (i.options || []).slice();
      if (c.value && opts.indexOf(c.value) < 0) opts.push(c.value); // opção entretanto removida do workflow
      return h('select', { class: 'value', disabled: !editable,
        onchange: function (e) { act('setCheckValue', { activity: n.id, input: i.id, value: e.target.value }); } },
        h('option', { value: '', selected: !c.value }, '— escolher —'),
        opts.map(function (o) { return h('option', { value: o, selected: o === c.value }, o + ((i.options || []).indexOf(o) < 0 ? ' (removida)' : '')); }));
    }

    function multiBox(n, i, c, editable) {
      var cur = c.values || [], opts = (i.options || []).concat(cur.filter(function (x) { return (i.options || []).indexOf(x) < 0; }));
      return h('div', { class: 'multi' }, opts.map(function (o) {
        return h('label', null, h('input', { type: 'checkbox', checked: cur.indexOf(o) >= 0, disabled: !editable,
          onchange: function (e) {
            var next = cur.filter(function (x) { return x !== o; });
            if (e.target.checked) next.push(o);
            act('setCheckValue', { activity: n.id, input: i.id, value: next });
          } }), ' ' + o + ((i.options || []).indexOf(o) < 0 ? ' (removida)' : ''));
      }));
    }

    function checklist(n, editable) {
      return h('ul', { class: 'checklist' }, n.inputs.map(function (i) {
        var c = n.checks[i.id] || { checked: false, uri: '', note: '', value: '' };
        return h('li', { class: 'chk' + (c.checked ? ' on' : ''), 'data-input': i.id },
          h('label', { class: 'chk-main' },
            h('input', { type: 'checkbox', checked: !!c.checked, disabled: !editable,
              onchange: function (e) { act('toggleCheck', { activity: n.id, input: i.id, checked: e.target.checked }); } }),
            h('span', { class: 'chk-label' }, i.label || '(sem nome)'),
            i.dataObject && h('span', { class: 'tag' }, 'Data Object'),
            link(i.uri, '↗ modelo')),
          h('div', { class: 'chk-extra' },
            i.link && h('input', { type: 'url', class: 'uri', placeholder: 'Link do documento desta instância', value: c.uri || '', disabled: !editable,
              onchange: function (e) { act('setCheckUri', { activity: n.id, input: i.id, value: e.target.value.trim() }, { quiet: true }); } }),
            i.link && link(c.uri, '↗ abrir', 'ext open'),
            i.type === 'date' && h('input', { type: 'text', class: 'value', placeholder: 'AAAA-MM-DD', maxlength: 10, pattern: '\\d{4}-\\d{2}-\\d{2}', inputmode: 'numeric', value: c.value || '', disabled: !editable,
              onchange: function (e) { act('setCheckValue', { activity: n.id, input: i.id, value: e.target.value }, { quiet: true }); } }),
            (i.type === 'money' || i.type === 'number') && h('input', { type: 'text', class: 'value', inputmode: 'decimal', placeholder: i.type === 'money' ? '0,00 €' : '0,00',
              value: WF.model.formatMoney(c.value, i.type === 'number'), disabled: !editable,
              onchange: function (e) { act('setCheckValue', { activity: n.id, input: i.id, value: e.target.value }); } }),
            i.type === 'list' && listSelect(n, i, c, editable),
            i.type === 'checklist' && multiBox(n, i, c, editable),
            i.type !== 'bool' && h('input', { type: 'text', class: 'note', placeholder: i.type === 'text' ? 'Texto' : 'Nota', value: c.note || '', disabled: !editable,
              onchange: function (e) { act('setCheckNote', { activity: n.id, input: i.id, value: e.target.value }, { quiet: true }); } })));
      }));
    }

    function pad(x) { return (x < 10 ? '0' : '') + x; }
    function localStr(iso) {
      var d = new Date(iso);
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    }
    // 'AAAA-MM-DD HH:MM' (hora local) → ISO UTC, ou '' se inválido
    function parseLocal(v) {
      var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(String(v).trim());
      if (!m) return '';
      var d = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]);
      if (isNaN(d) || d.getMonth() !== m[2] - 1 || d.getDate() !== +m[3] || d.getHours() !== +m[4]) return '';
      return WF.util.nowIso(d);
    }

    function card(n) {
      var editable = can() && !n.done;
      var meta = [];
      if (n.total || n.rule !== 'none') meta.push(h('div', { class: 'rule' + (n.ruleOk ? ' ok' : '') }, n.ruleText));
      if (n.skipped) meta.push(h('div', { class: 'note-line warn' }, 'Saltada com justificação (ver histórico).'));
      else if (n.forced) meta.push(h('div', { class: 'note-line warn' }, 'Concluída à força, sem cumprir a condição (ver histórico).'));
      if (n.stale) meta.push(h('div', { class: 'note-line warn' }, '⚠ Concluída, mas a condição atual do workflow já não está cumprida (' + n.ruleText + ').'));
      if (n.ahead) meta.push(h('div', { class: 'note-line' }, 'Concluída antecipadamente; ainda não foi alcançada pelo fluxo.'));
      var evs = Object.keys(d.nodes).map(function (k) { return d.nodes[k]; }).filter(function (b) { return b.kind === 'boundary' && b.attachedTo === n.id; });
      evs.filter(function (b) { return b.firedAt; }).forEach(function (b) {
        meta.push(h('div', { class: 'note-line' }, 'Evento «' + (b.name || b.id) + '» disparado em ' + ui.fmtDate(b.firedAt) + (b.interrupting ? ' (a atividade foi interrompida).' : '.')));
      });
      var buttons = [], startAt = (n.status === 'active' || n.done) ? E.startOf(inst, n.id) : '';
      if (can() && (n.status === 'active' || n.done)) {
        buttons.push(h('button', { 'data-act': 'redate-start', onclick: async function () {
          var v = await ui.prompt({ title: 'Data de início de «' + (n.name || n.id) + '»', label: 'AAAA-MM-DD HH:MM (hora local)',
            value: startAt ? localStr(startAt) : '', ok: 'Guardar' });
          if (v == null) return;
          var iso = parseLocal(v);
          if (!iso) { ui.toast('Data/hora inválida (use AAAA-MM-DD HH:MM).', 'error'); return; }
          act('setStart', { activity: n.id, at: iso });
        } }, 'Editar início'));
      }
      if (can()) {
        evs.filter(function (b) { return b.armed; }).forEach(function (b) {
          buttons.push(h('button', { 'data-act': 'boundary', 'data-event': b.id,
            title: b.interrupting ? 'Interrompe a atividade e segue o fluxo do evento' : 'Segue o fluxo do evento sem interromper a atividade',
            onclick: async function () {
              var note = await ui.prompt({ title: 'Disparar «' + (b.name || b.id) + '»', ok: 'Disparar', allowEmpty: true,
                label: (b.interrupting ? 'Isto interrompe «' + (n.name || n.id) + '». ' : '') + 'Nota (opcional)' });
              if (note !== null) act('fireBoundary', { event: b.id, note: note });
            } }, (b.trigger === 'timer' ? '⏱ ' : '⚡ ') + 'Disparar «' + (b.name || b.id) + '»'));
        });
        if (!n.done) {
          buttons.push(h('button', { class: 'primary', 'data-act': 'complete', disabled: !(n.status === 'active' && n.ruleOk),
            title: n.ruleOk ? '' : 'A condição das entradas ainda não está cumprida',
            onclick: function () { act('complete', { activity: n.id }); } }, 'Concluir'));
          buttons.push(h('button', { 'data-act': 'force', onclick: async function () {
            var note = await askNote('Forçar conclusão de «' + (n.name || n.id) + '»', 'Justificação (obrigatória)');
            if (note) act('force', { activity: n.id, note: note });
          } }, 'Forçar…'));
          buttons.push(h('button', { 'data-act': 'skip', onclick: async function () {
            var note = await askNote('Saltar «' + (n.name || n.id) + '»', 'Justificação (obrigatória)');
            if (note) act('skip', { activity: n.id, note: note });
          } }, 'Saltar…'));
        } else {
          buttons.push(h('button', { 'data-act': 'redate', onclick: async function () {
            var v = await ui.prompt({ title: 'Data de conclusão de «' + (n.name || n.id) + '»', label: 'AAAA-MM-DD HH:MM (hora local)',
              value: localStr(n.done), ok: 'Guardar' });
            if (v == null) return;
            var iso = parseLocal(v);
            if (!iso) { ui.toast('Data/hora inválida (use AAAA-MM-DD HH:MM).', 'error'); return; }
            act('setDone', { activity: n.id, at: iso });
          } }, 'Editar data'));
          buttons.push(h('button', { 'data-act': 'reopen', onclick: function () { act('reopen', { activity: n.id }); } }, 'Reabrir'));
        }
      }
      return h('section', { class: 'card st-' + n.status + (selected === n.id ? ' selected' : ''), 'data-activity': n.id },
        h('div', { class: 'card-head' }, h('h3', null, n.name || n.id), stateBadge(n)),
        startAt && h('div', { class: 'note-line' }, 'Iniciada em ' + ui.fmtDate(startAt)),
        n.done && h('div', { class: 'note-line' }, 'Concluída em ' + ui.fmtDate(n.done)),
        meta, n.inputs.length ? checklist(n, editable) : h('p', { class: 'muted small' }, 'Sem entradas.'),
        buttons.length > 0 && h('div', { class: 'card-actions' }, buttons));
    }

    function decisionsSection() {
      var pending = [], decided = [];
      Object.keys(d.nodes).forEach(function (id) {
        var n = d.nodes[id], g = graph.nodes[id];
        if (n.kind !== 'xor' || g.outgoing.length < 2) return;
        if (n.awaitingDecision) pending.push(n);
        else if (n.decision && n.status === 'done') decided.push(n);
      });
      if (!pending.length && !decided.length) return null;
      return h('div', { class: 'decisions' },
        pending.map(function (n) {
          return h('section', { class: 'card decision', 'data-gateway': n.id },
            h('div', { class: 'card-head' }, h('h3', null, n.name || 'Decisão'), h('span', { class: 'badge st-active' }, 'A decidir')),
            h('div', { class: 'card-actions' }, graph.nodes[n.id].outgoing.map(function (fid) {
              var f = graph.flows[fid];
              return h('button', { 'data-flow': fid, disabled: !can(), onclick: function () { act('decide', { gateway: n.id, flow: fid }); } },
                f.name || nameOf(f.target));
            })));
        }),
        decided.length > 0 && h('ul', { class: 'decided' }, decided.map(function (n) {
          var f = graph.flows[n.decision];
          return h('li', null, h('span', null, (n.name || 'Decisão') + ': '), h('strong', null, f.name || nameOf(f.target)),
            can() && h('button', { class: 'link', 'data-reopen-decision': n.id, onclick: function () { act('reopenDecision', { gateway: n.id }); } }, 'Alterar decisão'));
        })));
    }

    function activitiesList() {
      var acts = Object.keys(d.nodes).filter(function (id) { return d.nodes[id].kind === 'activity'; });
      return h('div', null, h('h3', null, 'Atividades'),
        h('ul', { class: 'act-list' }, acts.map(function (id) {
          var n = d.nodes[id];
          return h('li', { class: 'act-row st-' + n.status + (selected === id ? ' selected' : ''), 'data-row': id,
            onclick: function () { selected = selected === id ? null : id; repaint(); } },
            h('span', { class: 'act-name' }, n.name || id),
            n.total > 0 && h('span', { class: 'muted small' }, n.checked + '/' + n.total),
            n.stale && h('span', { class: 'warn', title: 'A condição atual já não está cumprida' }, '⚠'),
            stateBadge(n));
        })));
    }

    function orphansSection() {
      if (!d.orphans.length) return null;
      var text = d.orphans.map(function (o) {
        if (o.kind === 'activity') return 'atividade «' + o.id + '»';
        if (o.kind === 'boundary') return 'evento de fronteira «' + o.id + '»';
        if (o.kind === 'check') return 'entrada «' + o.id + '» de «' + nameOf(o.activity) + '»';
        return 'decisão do gateway «' + o.id + '»';
      });
      return h('div', { class: 'banner warn orphans' },
        h('strong', null, 'Registos órfãos (' + d.orphans.length + '): '),
        'o workflow já não tem ' + text.join(', ') + '. Os dados mantêm-se no ficheiro, caso a alteração seja desfeita. ',
        can() && h('button', { class: 'link', onclick: async function () {
          var ok = await ui.confirm({ title: 'Limpar órfãos', message: 'Apagar definitivamente estes registos da instância?', ok: 'Apagar', danger: true });
          if (ok) act('clearOrphans', {});
        } }, 'Limpar'));
    }

    function notesSection() {
      return h('div', null, h('h3', null, 'Notas'),
        h('textarea', { rows: 4, class: 'notes', disabled: !can(), value: inst.notes || '', placeholder: 'Notas livres sobre esta instância',
          onchange: function (e) { act('setNotes', { notes: e.target.value }, { quiet: true }); } }));
    }

    function logSection() {
      var rows = inst.log.slice().reverse();
      return h('details', { class: 'log' }, h('summary', null, 'Histórico (' + rows.length + ')'),
        h('ul', null, rows.map(function (e) {
          var who = e.element ? nameOf(e.element) : '';
          var note = e.note;
          if (e.event === 'check' || e.event === 'uncheck') {
            var n = d.nodes[e.element];
            var inp = n && n.inputs && n.inputs.filter(function (i) { return i.id === e.note; })[0];
            note = inp ? inp.label : e.note;
          } else if ((e.event === 'decide' || e.event === 'undecide' || e.event === 'rework') && graph.flows[e.note]) {
            var f = graph.flows[e.note]; note = f.name || nameOf(f.target);
          }
          return h('li', null, h('span', { class: 'muted' }, ui.fmtDate(e.at)), ' ', h('strong', null, EVENT_LABEL[e.event] || e.event),
            who && (' — ' + who), note && (': ' + note));
        })));
    }

    function fmtDur(ms) {
      var m = Math.round(ms / 60000);
      if (m < 1) return '<1 min';
      if (m < 120) return m + ' min';
      var hrs = m / 60;
      return hrs < 48 ? Math.round(hrs * 10) / 10 + ' h' : Math.round(hrs / 24 * 10) / 10 + ' d';
    }

    function ganttSection() {
      var now = WF.util.nowIso();
      var tl = E.timeline(graph, wf, inst, now);
      if (!tl.rows.length) return null;
      var t0 = Date.parse(tl.start), t1 = Math.max(Date.parse(tl.end), t0 + 60000), span = t1 - t0;
      var pct = function (iso) { return Math.max(0, Math.min(100, (Date.parse(iso) - t0) / span * 100)); };
      var KIND = { complete: 'Concluída', force: 'Forçada', skip: 'Saltada', '': 'Em curso', restart: 'Reiniciada' };
      return h('details', { class: 'gantt', open: true }, h('summary', null, 'Cronograma'),
        h('div', { class: 'gantt-axis' }, h('span', null, ui.fmtDate(tl.start)), h('span', null, ui.fmtDate(tl.end))),
        tl.rows.map(function (r) {
          return h('div', { class: 'gantt-row' }, h('div', { class: 'gantt-name', title: r.name }, r.name),
            h('div', { class: 'gantt-track' }, r.segments.map(function (g) {
              var end = g.end || (inst.cancelled ? inst.updated : now);
              var l = pct(g.start), w = Math.max(pct(end) - l, 0.8);
              var tip = r.name + ' — ' + (KIND[g.kind] || g.kind) + '\n' + ui.fmtDate(g.start) + ' → ' + (g.end ? ui.fmtDate(g.end) : 'agora') +
                '\n' + fmtDur(Date.parse(end) - Date.parse(g.start));
              return h('div', { class: 'gantt-bar k-' + (g.kind || 'open'), title: tip, style: 'left:' + l + '%;width:' + w + '%' });
            })));
        }));
    }

    function expandedIds() {
      var ids = Object.keys(d.nodes).filter(function (id) { return d.nodes[id].kind === 'activity' && d.nodes[id].status === 'active'; });
      if (selected && ids.indexOf(selected) < 0) ids.unshift(selected);
      return ids;
    }

    function paintBar() {
      barState.className = 'badge ' + d.status;
      barState.textContent = ui.STATUS[d.status];
      fill(barBtns,
        !ro && (inst.cancelled
          ? h('button', { 'data-act': 'reactivate', onclick: function () { act('reactivate', {}); } }, 'Reativar')
          : h('button', { 'data-act': 'cancel', onclick: async function () {
              var note = await ui.prompt({ title: 'Cancelar instância', label: 'Motivo (opcional)', ok: 'Cancelar instância', allowEmpty: true });
              if (note !== null) act('cancel', { note: note });
            } }, 'Cancelar instância')),
        !ro && h('button', { class: 'danger', 'data-act': 'delete', onclick: async function () {
          var ok = await ui.confirm({ title: 'Apagar instância', danger: true, ok: 'Apagar', message: 'Apagar «' + (inst.title || inst.id) + '» e o respetivo ficheiro?' });
          if (!ok) return;
          try { await repo.deleteInstance(wf.id, inst.id); location.hash = ui.router.href('workflow', { wf: wf.id }); }
          catch (e) { ui.toast(e.message, 'error'); }
        } }, 'Apagar'));
    }

    function paintPanel() {
      var top = panelEl.parentNode.scrollTop;
      var cards = expandedIds().map(function (id) { return card(d.nodes[id]); });
      var warnings = d.warnings.map(function (w) { return w.message; });
      fill(panelEl,
        ro && h('div', { class: 'banner warn' }, 'Pasta aberta só para leitura: não é possível alterar a instância.'),
        inst.cancelled && h('div', { class: 'banner error' }, 'Esta instância está cancelada. Reative-a para continuar.'),
        d.status === 'done' && !inst.cancelled && h('div', { class: 'banner ok' }, 'Instância concluída.'),
        d.status === 'stuck' && !inst.cancelled && h('div', { class: 'banner warn' }, 'Instância bloqueada: nenhuma atividade ativa e o fim não foi alcançado. Reabra uma atividade ou decisão.'),
        warnings.length > 0 && h('ul', { class: 'banner warn' }, warnings.map(function (m) { return h('li', null, m); })),
        decisionsSection(),
        cards,
        activitiesList(),
        orphansSection(),
        ganttSection(),
        notesSection(),
        logSection());
      panelEl.parentNode.scrollTop = top;
    }

    function repaint() { paintBar(); paintPanel(); paintDiagram(); }
    repaint();
  };
})();
