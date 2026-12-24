/* Motor: sub-processos seguidos por dentro (`follow`). Ver PLANO.md, adenda «Seguir o interior de sub-processos». */
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../app/js/bpmn-graph.js');
const E = require('../app/js/engine.js');
require('../app/js/i18n.js').setLang('pt');

const KIND = { s: 'start', e: 'end', a: 'activity', x: 'xor', p: 'and', i: 'pass', b: 'boundary', P: 'activity' };
const at = h => '2026-12-01T' + String(h).padStart(2, '0') + ':00:00Z';

// full('S:s P:P P/T:a E:e', 'S>P P>E') — «P/T» é T dentro de P; tipo P = sub-processo
function full(nodes, flows, extra) {
  return G.assemble(nodes.split(/\s+/).map(s => {
    const [path, k] = s.split(':'), parts = path.split('/'), id = parts.pop();
    return Object.assign({ id, kind: KIND[k], name: id, type: k === 'P' ? 'subProcess' : undefined, parent: parts.pop() }, (extra || {})[id]);
  }), flows.split(/\s+/).map(s => { const [a, b] = s.split('>'); return { id: a + '_' + b, source: a, target: b }; }));
}
const wf = (...ids) => ({ activities: Object.fromEntries(ids.map(id => [id, { name: '', follow: true, inputs: [] }])) });
const input = id => ({ id, label: id, uri: '', required: true, dataObject: false });
const make = (acts, extra) => Object.assign({ id: 'i', workflow: 'w', title: 'I', created: at(8), updated: at(8), activities: acts || {}, gateways: {}, log: [] }, extra);

// Instância com relógio: cada ação avança uma hora
function player(g, w, inst) {
  let hour = 9;
  const p = {
    i: E.stamp(g, w, inst || make(), at(8)),
    do(name, args) { p.i = E.actions[name](g, w, p.i, Object.assign({ now: at(hour++) }, args)); return p; },
    done(...ids) { ids.forEach(activity => p.do('complete', { activity })); return p; },
    get d() { return E.derive(g, w, p.i); },
    st(...ids) { const d = p.d; return ids.map(id => d.nodes[id].status).join(' '); },
    ev(id) { return p.i.log.filter(e => e.element === id).map(e => e.event); },
  };
  return p;
}

// O diagrama de referência: início > T1 > paralelo(T2, T3) > T4 > evento intermédio (sem evento de fim)
const REF = ['S:s A:a P:P P/PS:s P/T1:a P/F:p P/T2:a P/T3:a P/J:p P/T4:a P/Z:i B:a E:e',
  'S>A A>P PS>T1 T1>F F>T2 F>T3 T2>J T3>J J>T4 T4>Z P>B B>E'];
const ref = (...on) => { const w = wf(...on); return [G.scope(full(...REF), w.activities), w]; };

test('percurso completo: entra, paralelo, e conclui-se num terminal que não é evento de fim', () => {
  const p = player(...ref('P'));
  assert.equal(p.st('A', 'P', 'T1'), 'active pending pending');
  p.done('A');
  assert.equal(p.st('P', 'T1', 'T2', 'B'), 'active active pending pending');
  assert.deepEqual(p.d.summary, { activities: 6, done: 1, active: ['T1'] });
  p.done('T1');
  assert.deepEqual(p.d.summary.active, ['T2', 'T3']);
  p.done('T3');
  assert.equal(p.st('J', 'T4', 'P'), 'waiting pending active');
  p.done('T2');
  assert.equal(p.st('J', 'T4'), 'done active');
  assert.deepEqual([p.d.nodes.P.innerDone, p.d.nodes.P.innerTotal, p.d.nodes.P.auto], [3, 4, false]);
  p.done('T4');
  const P = p.d.nodes.P;
  assert.deepEqual([P.status, P.auto, P.done, P.innerDone], ['done', true, p.i.activities.T4.done, 4]);
  assert.equal(p.st('B'), 'active');
  assert.equal(p.d.status, 'active');
  assert.equal('P' in p.i.activities, false, 'a conclusão não é gravada');
  p.done('B');
  assert.equal(p.d.status, 'done');
  assert.deepEqual(p.d.warnings, []);
});

test('um evento de fim interior não termina a instância', () => {
  const w = wf('P'), g = G.scope(full('S:s P:P P/PS:s P/X:p P/PE:e P/T:a B:a E:e', 'S>P PS>X X>PE X>T P>B B>E'), w.activities);
  const p = player(g, w);
  assert.equal(p.st('PE', 'T', 'P'), 'done active active');
  p.done('T');
  assert.equal(p.st('P', 'B'), 'done active');
  assert.equal(p.d.status, 'active');
});

test('interior sem evento de início começa pelos nós sem entradas; interior só de passagem conclui-se logo', () => {
  const w = wf('P'), g = G.scope(full('S:s P:P P/T1:a P/T2:a E:e', 'S>P T1>T2 P>E'), w.activities);
  assert.equal(player(g, w).st('P', 'T1', 'T2'), 'active active pending');
  const g2 = G.scope(full('S:s P:P P/PS:s P/PE:e B:a', 'S>P PS>PE P>B'), w.activities), p = player(g2, w);
  assert.equal(p.st('P', 'B'), 'done active');
  assert.ok(p.d.nodes.P.done);
});

test('aninhado: a conclusão propaga-se de dentro para fora', () => {
  const w = wf('P', 'Q'), g = G.scope(full('S:s P:P P/PS:s P/Q:P Q/QS:s Q/T:a Q/QE:e P/U:a P/PE:e B:a', 'S>P PS>Q QS>T T>QE Q>U U>PE P>B'), w.activities);
  const p = player(g, w);
  assert.equal(p.st('P', 'Q', 'T'), 'active active active');
  assert.deepEqual([p.d.nodes.P.innerTotal, p.d.nodes.Q.innerTotal], [2, 1]);
  p.done('T');
  assert.equal(p.st('P', 'Q', 'U'), 'active done active');
  p.done('U');
  assert.equal(p.st('P', 'B'), 'done active');
  // só o exterior seguido: Q é uma atividade simples
  const w1 = wf('P'), p1 = player(G.scope(full('S:s P:P P/PS:s P/Q:P Q/T:a', 'S>P PS>Q'), w1.activities), w1);
  p1.done('Q');
  assert.equal(p1.st('P'), 'done');
});

test('interior bloqueado: fica à espera, com aviso, e pode ser forçado', () => {
  const w = wf('P'), g = G.scope(full('S:s P:P P/PS:s P/X:x P/T1:a P/T2:a P/J:p P/PE:e B:a', 'S>P PS>X X>T1 X>T2 T1>J T2>J J>PE P>B'), w.activities);
  const p = player(g, w).do('decide', { gateway: 'X', flow: 'X_T1' }).done('T1');
  assert.equal(p.st('P', 'J'), 'waiting waiting');
  assert.equal(p.d.status, 'stuck');
  assert.equal(p.d.warnings.filter(x => x.element === 'P').length, 1);
  p.do('force', { activity: 'P', note: 'bloqueado' });
  assert.equal(p.st('P', 'B'), 'done active');
});

test('concluir e editar a data do sub-processo: só pelo interior', () => {
  const p = player(...ref('P')).done('A');
  assert.throws(() => p.do('complete', { activity: 'P' }), /interior termina/);
  assert.throws(() => p.do('setDone', { activity: 'P', at: at(9) }), /interior termina/);
  p.done('T1', 'T2', 'T3', 'T4');
  assert.throws(() => p.do('reopen', { activity: 'P' }), /interior termina/);
  assert.throws(() => p.do('force', { activity: 'P', note: 'x' }), /já está concluída/);
});

test('forçar ou saltar a meio fecha o interior; reabrir retoma onde estava', () => {
  for (const name of ['force', 'skip']) {
    const p = player(...ref('P')).done('A', 'T1', 'T2').do(name, { activity: 'P', note: 'n' });
    assert.equal(p.st('P', 'T1', 'T2', 'T3', 'T4', 'B'), 'done done done pending pending active');
    assert.deepEqual([p.d.nodes.T1.closedBy, p.d.nodes.T1.ahead, p.d.nodes.P.auto], ['P', false, false]);
    assert.deepEqual(p.d.summary.active, ['B']);
    assert.deepEqual(p.ev('T3'), ['start', 'interrupt']);
    for (const [a, args] of [['force', { activity: 'T3', note: 'x' }], ['reopen', { activity: 'T1' }], ['setAssignees', { activity: 'T3', assignees: [] }]]) {
      assert.throws(() => p.do(a, args), /está fechado/, a);
    }
    p.do('reopen', { activity: 'P' });
    assert.equal(p.st('P', 'T1', 'T2', 'T3', 'B'), 'active done done active pending');
    assert.deepEqual(p.ev('T3'), ['start', 'interrupt', 'start']);
  }
});

test('decisões do interior de um sub-processo fechado são só de leitura', () => {
  const w = wf('P'), g = G.scope(full('S:s P:P P/PS:s P/X:x P/T1:a P/T2:a', 'S>P PS>X X>T1 X>T2'), w.activities);
  const p = player(g, w).do('decide', { gateway: 'X', flow: 'X_T1' }).do('skip', { activity: 'P', note: 'n' });
  assert.throws(() => p.do('reopenDecision', { gateway: 'X' }), /está fechado/);
  assert.throws(() => p.do('setDecisionDate', { gateway: 'X', at: at(9) }), /está fechado/);
});

test('reabrir uma atividade interior depois de concluído: o sub-processo volta a ativo', () => {
  const p = player(...ref('P')).done('A', 'T1', 'T2', 'T3', 'T4', 'B');
  assert.equal(p.d.status, 'done');
  p.do('reopen', { activity: 'T4' });
  assert.equal(p.st('P', 'T4', 'B'), 'active active pending');
  assert.equal(p.d.nodes.B.ahead, true);
  p.done('T4');
  assert.equal(p.d.status, 'done');
  assert.deepEqual(p.ev('P'), ['start', 'complete', 'start', 'complete']);
});

test('retrabalho dentro do sub-processo só mexe no interior', () => {
  const w = wf('P'), g = G.scope(full('S:s A:a P:P P/PS:s P/T1:a P/T2:a P/X:x P/PE:e B:a', 'S>A A>P PS>T1 T1>T2 T2>X X>T1 X>PE P>B'), w.activities);
  const p = player(g, w).done('A', 'T1', 'T2').do('decide', { gateway: 'X', flow: 'X_T1' });
  assert.equal(p.st('A', 'P', 'T1', 'T2'), 'done active active pending');
  p.done('T1', 'T2').do('decide', { gateway: 'X', flow: 'X_PE' });
  assert.equal(p.st('P', 'B'), 'done active');
  assert.equal(p.d.nodes.P.done, E.decisionAt(p.i, 'X'), 'a última decisão conta para a data de conclusão');
});

test('retrabalho exterior limpa o interior (aninhado, decisões e eventos), mantendo os vistos', () => {
  const w = wf('P', 'Q');
  w.activities.T = { name: '', inputs: [input('d')] };
  const g = G.scope(full('S:s A:a P:P P/PS:s P/X:x P/Q:P Q/T:a Q/TB:b Q/N:a P/PE:e PB:b M:a R:x E:e',
    'S>A A>P PS>X X>Q X>PE Q>PE P>R R>A R>E TB>N PB>M',
    { TB: { attachedTo: 'T', interrupting: false }, PB: { attachedTo: 'P', interrupting: false } }), w.activities);
  const p = player(g, w).done('A').do('decide', { gateway: 'X', flow: 'X_Q' }).do('setDecisionDate', { gateway: 'X', at: at(9) })
    .do('fireBoundary', { event: 'TB' }).do('fireBoundary', { event: 'PB' }).do('toggleCheck', { activity: 'T', input: 'd' }).done('T', 'N');
  assert.equal(p.st('Q', 'P', 'R'), 'done done active');
  p.do('decide', { gateway: 'R', flow: 'R_A' });
  assert.deepEqual([p.i.gateways, p.i.gatewayDates, p.i.boundaries], [{}, {}, {}]);
  assert.equal('N' in p.i.activities, false);
  assert.equal(p.i.activities.T.done, '');
  assert.equal(p.i.activities.T.checks.d.checked, true);
  p.done('A');
  assert.equal(p.st('P', 'X', 'Q', 'T'), 'active active pending pending');
  assert.equal(p.d.nodes.PB.armed, true);
});

test('retrabalho exterior reabre um sub-processo que tinha sido saltado', () => {
  const w = wf('P'), g = G.scope(full('S:s P:P P/T:a R:x E:e', 'S>P P>R R>P R>E'), w.activities);
  const p = player(g, w).do('skip', { activity: 'P', note: 'n' }).do('decide', { gateway: 'R', flow: 'R_P' });
  assert.equal(p.st('P', 'T'), 'active active');
});

test('evento de fronteira interrompente no sub-processo e numa atividade interior', () => {
  const w = wf('P'), g = G.scope(full('S:s P:P P/T1:a P/TB:b P/T2:a P/T3:a PB:b M:a B:a',
    'S>P T1>T2 TB>T3 PB>M P>B', { TB: { attachedTo: 'T1', interrupting: true }, PB: { attachedTo: 'P', interrupting: true } }), w.activities);
  const p = player(g, w);
  assert.deepEqual([p.d.nodes.TB.armed, p.d.nodes.PB.armed], [true, true]);
  p.do('fireBoundary', { event: 'TB' });
  assert.equal(p.st('P', 'T1', 'T2', 'T3'), 'active done pending active');
  const q = player(g, w, p.i);
  p.do('fireBoundary', { event: 'PB' });
  assert.equal(p.st('P', 'T3', 'M', 'B'), 'done pending active pending');
  assert.deepEqual(p.ev('T3'), ['start', 'interrupt']);
  q.done('T3');
  assert.equal(q.st('P', 'B', 'M'), 'done active pending');
  assert.equal(q.d.nodes.PB.armed, false);
});

test('prazos: «depois de P» usa a conclusão derivada; atraso do próprio sub-processo', () => {
  const [g, w] = ref('P');
  w.activities.P.deadline = { amount: 1, unit: 'days', after: '', basis: 'planned', warn: 0, warnUnit: 'days' };
  w.activities.B = { name: '', inputs: [], deadline: { amount: 2, unit: 'days', after: 'P', basis: 'actual', warn: 0, warnUnit: 'days' } };
  const D = d => ({ done: '2026-12-' + d + 'T10:00:00Z' });
  let d = E.derive(g, w, make({ A: D('01'), T1: D('02') }));
  assert.deepEqual([d.nodes.B.deadline.due, d.nodes.B.deadline.estimated], ['2026-12-04', true]);
  assert.equal(E.alerts(d, '2026-12-05').byId.P, 'late');
  d = E.derive(g, w, make({ A: D('01'), T1: D('02'), T2: D('07'), T3: D('03'), T4: D('08') }));
  assert.deepEqual([d.nodes.B.deadline.due, d.nodes.B.deadline.estimated], ['2026-12-10', false]);
  assert.equal(E.alerts(d, '2026-12-08').lateBy.P, 6);
});

test('alcançáveis: um sub-processo por entrar conta com o início do seu interior', () => {
  const p = player(...ref('P')), reach = id => p.d.nodes[id].reachable;
  assert.deepEqual(['P', 'T1', 'T4', 'B'].map(reach), [true, true, true, true]);
  p.do('skip', { activity: 'P', note: 'n' });
  assert.deepEqual(['T1', 'B'].map(reach), [false, true]);
});

test('timer de fronteira do sub-processo conta desde o seu início', () => {
  const w = wf('P'), g = G.scope(full('S:s P:P P/T:a PB:b', 'S>P', { PB: { attachedTo: 'P', trigger: 'timer', duration: { amount: 5, unit: 'days' } } }), w.activities);
  assert.equal(player(g, w).d.nodes.PB.timerDue, '2026-12-06');
});

test('tasks: só as do interior, com a indicação do sub-processo', () => {
  const p = player(...ref('P')), tasks = () => E.tasks(p.d, E.alerts(p.d, '2026-12-01')).map(k => [k.id, k.parent, k.parentName]);
  assert.deepEqual(tasks(), [['A', undefined, undefined]]);
  p.done('A', 'T1');
  assert.deepEqual(tasks(), [['T2', 'P', 'P'], ['T3', 'P', 'P']]);
});

test('os entregáveis guardados no sub-processo não são usados e os seus vistos ficam órfãos', () => {
  const [g, w] = ref('P');
  w.activities.P.inputs = [input('d')];
  const chk = { d: { checked: true, at: at(9), uri: '', note: '', value: '' } };
  const d = E.derive(g, w, make({ A: { done: at(9) }, P: { done: '', checks: chk } }));
  assert.deepEqual([d.nodes.P.total, d.nodes.P.status, d.nodes.T1.status], [0, 'active', 'active']);
  assert.deepEqual(d.orphans, [{ kind: 'check', activity: 'P', id: 'd' }]);
});

test('instâncias existentes ao ligar a opção: por alcançar, ativo e concluído; e ao desligar', () => {
  const [g0, w0] = ref(), [g1, w1] = ref('P');
  const impact = (i, back) => E.impact(...(back ? [g1, w1, g0, w0] : [g0, w0, g1, w1]), [{ id: 'i', title: 'I', inst: i }]);
  assert.deepEqual(impact(make()), []);
  const active = make({ A: { done: at(9) } });
  assert.deepEqual(impact(active)[0].changes, ['Passa a ativa: T1']);
  const done = make({ A: { done: at(9) }, P: { done: at(10) } });
  assert.deepEqual(impact(done), []);
  const d = E.derive(g1, w1, done);
  assert.deepEqual(['P', 'T1', 'B'].map(k => d.nodes[k].status), ['done', 'pending', 'active']);
  // desligar com trabalho feito no interior: fica órfão e o sub-processo volta a ser uma atividade
  const p = player(g1, w1).done('A', 'T1');
  assert.equal(E.derive(g0, w0, p.i).nodes.P.status, 'active');
  assert.deepEqual(E.derive(g0, w0, p.i).orphans, [{ kind: 'activity', id: 'T1' }]);
  assert.match(impact(p.i, true)[0].changes.join(), /1 registo/);
});

test('cronograma: segmentos do sub-processo e do interior; a data editada no interior conta', () => {
  const [g, w] = ref('P'), p = player(g, w).done('A', 'T1', 'T2', 'T3', 'T4');
  const rows = () => Object.fromEntries(E.timeline(g, w, p.i, at(20)).rows.map(r => [r.id, r]));
  assert.deepEqual([rows().P.segments.length, rows().P.segments[0].start, rows().P.segments[0].end], [1, at(9), at(13)]);
  assert.deepEqual([rows().T1.parent, rows().P.parent], ['P', undefined]);
  p.do('setDone', { activity: 'T4', at: at(12) });
  assert.equal(rows().P.segments[0].end, at(12));
  assert.deepEqual(p.ev('P'), ['start', 'complete']);
  assert.ok(p.i.log.every((e, k, l) => !k || l[k - 1].at <= e.at), 'histórico por ordem cronológica');
});

test('concluído antecipadamente no interior: a conclusão derivada nunca é anterior ao início', () => {
  const w = wf('P'), g = G.scope(full('S:s A:a P:P P/T1:a P/T2:a B:a', 'S>A A>P T1>T2 P>B'), w.activities);
  const p = player(g, w).do('force', { activity: 'T2', note: 'cedo' });
  assert.equal(p.d.nodes.T2.ahead, true);
  p.done('A', 'T1');
  assert.equal(p.st('P', 'B'), 'done active');
  assert.ok(p.d.nodes.P.done >= E.startOf(p.i, 'P'));
});
