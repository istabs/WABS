/* Atividades de chamada: uma atividade segue uma instância de outro workflow. */
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../app/js/bpmn-graph.js');
const E = require('../app/js/engine.js');
const { parseInstance, serializeInstance } = require('../app/js/toml-io.js');

const at = (h, d) => `2026-12-${String(d || 1).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00Z`;
const KIND = { s: 'start', e: 'end', a: 'activity', x: 'xor', p: 'and', c: 'activity' };
function gr(nodes, flows) {
  return G.assemble(nodes.split(' ').map(n => { const [id, k] = n.split(':'); return { id, kind: KIND[k], type: k === 'c' ? 'callActivity' : 'task', name: id }; }),
    flows.split(' ').map(f => { const [source, target] = f.split('>'); return { id: source + '_' + target, source, target, name: '' }; }));
}
const wf = (id, calls) => ({ id, activities: Object.fromEntries(Object.entries(calls || {}).map(([a, c]) => [a, { name: a, inputs: [], calls: c }])) });
const make = (workflow, id, extra) => Object.assign({ schema: 1, id, workflow, title: id.toUpperCase(), created: at(7), updated: at(7), cancelled: false, notes: '', gateways: {}, activities: {}, log: [] }, extra);

// Pai: S > C (chama «filho») > B > E.  Filho: S > F > E.
const PG = gr('S:s C:c B:a E:e', 'S>C C>B B>E'), PW = wf('pai', { C: 'filho' });
const FG = gr('S:s F:a E:e', 'S>F F>E'), FW = wf('filho');

// Pasta em memória: as instâncias por «workflow/id», com o relógio de cada ação explícito
function world(pg, pw) {
  const defs = { pai: [pg || PG, pw || PW], filho: [FG, FW] }, all = {};
  const o = {
    all,
    add(w, id, extra) { all[w + '/' + id] = E.stamp(...defs[w], make(w, id, extra), at(8)); return o; },
    lookup: (w, id) => all[w + '/' + id] ? { graph: defs[w][0], wf: defs[w][1], inst: all[w + '/' + id] } : null,
    called: k => E.resolveCalled(all[k], o.lookup),
    d: k => E.derive(...defs[k.split('/')[0]], all[k], o.called(k)),
    do(k, now, name, args) { all[k] = E.actions[name](...defs[k.split('/')[0]], all[k], Object.assign({ now, called: o.called(k) }, args)); return o; },
    timeline: (k, now) => E.timeline(...defs[k.split('/')[0]], all[k], now, o.called(k)),
    st: (k, ...ids) => { const d = o.d(k); return ids.map(i => d.nodes[i].status).join(' '); },
  };
  return o;
}
const linked = (pg, pw) => world(pg, pw).add('pai', 'p').add('filho', 'f').do('pai/p', at(9), 'setCalled', { activity: 'C', workflow: 'filho', instance: 'f' });

test('chamada: conclui-se com a instância chamada, com a data dela, e o fluxo segue', () => {
  const w = linked();
  assert.equal(w.st('pai/p', 'C', 'B'), 'active pending');
  assert.equal(w.d('pai/p').nodes.C.called.title, 'F');
  w.do('filho/f', at(12), 'complete', { activity: 'F' });
  const d = w.d('pai/p');
  assert.equal(w.st('pai/p', 'C', 'B'), 'done active');
  assert.equal(d.nodes.C.done, at(12));
  assert.equal(d.nodes.C.auto, true);
  assert.equal(w.all['pai/p'].activities.C.done, '', 'nada se grava na instância que chama');
  assert.deepEqual(parseInstance(serializeInstance(w.all['pai/p'])).activities.C.called, { workflow: 'filho', instance: 'f' });
  // sem o estado das instâncias chamadas não há conclusão
  assert.equal(E.derive(PG, PW, w.all['pai/p']).nodes.C.status, 'active');
});

test('chamada: a data nunca é anterior ao início; só o dia mantém-se', () => {
  const w = world().add('filho', 'f').do('filho/f', at(9), 'complete', { activity: 'F' });
  w.all['pai/p'] = E.stamp(PG, PW, make('pai', 'p'), at(10));
  w.do('pai/p', at(11), 'setCalled', { activity: 'C', workflow: 'filho', instance: 'f' });
  assert.equal(w.d('pai/p').nodes.C.done, at(10));
  w.do('filho/f', at(12), 'setDone', { activity: 'F', at: at(12, 3), dayOnly: true });
  assert.deepEqual([w.d('pai/p').nodes.C.done, w.d('pai/p').nodes.C.doneDayOnly], [at(12, 3), true]);
});

test('chamada: a ação seguinte regista no histórico a conclusão e o que ela pôs em curso', () => {
  const w = linked().do('filho/f', at(12), 'complete', { activity: 'F' });
  const rows = w.timeline('pai/p', at(13)).rows;
  assert.deepEqual(rows[0].segments.map(s => [s.start, s.end, s.kind]), [[at(8), at(12), 'complete']], 'cronograma certo mesmo antes de qualquer ação');
  w.do('pai/p', at(15), 'complete', { activity: 'B' });
  const log = w.all['pai/p'].log.filter(e => e.event !== 'call').map(e => [e.event, e.element, e.at]);
  assert.deepEqual(log, [['start', 'C', at(8)], ['complete', 'C', at(12)], ['start', 'B', at(12)], ['complete', 'B', at(15)]]);
  assert.equal(w.d('pai/p').status, 'done');
  // uma ação sem efeito não deixa rasto
  const v = linked().do('filho/f', at(12), 'complete', { activity: 'F' }), before = v.all['pai/p'];
  v.do('pai/p', at(13), 'setNotes', { notes: '' });
  assert.equal(v.all['pai/p'], before);
});

test('chamada: instância em falta ou cancelada deixa a atividade ativa e permite nova chamada', () => {
  let w = linked().do('filho/f', at(10), 'cancel');
  assert.equal(w.d('pai/p').nodes.C.called.status, 'cancelled');
  assert.equal(w.st('pai/p', 'C'), 'active');
  w.add('filho', 'g').do('pai/p', at(11), 'setCalled', { activity: 'C', workflow: 'filho', instance: 'g' });
  assert.deepEqual(w.all['pai/p'].activities.C.calledPast, [{ workflow: 'filho', instance: 'f' }], 'a cancelada fica registada');
  w = linked(); delete w.all['filho/f'];
  assert.equal(w.d('pai/p').nodes.C.called.exists, false);
  w.add('filho', 'g').do('pai/p', at(11), 'setCalled', { activity: 'C', workflow: 'filho', instance: 'g' });
  assert.equal(w.all['pai/p'].activities.C.calledPast, undefined, 'a que já não existe não');
});

test('chamada: ligações recusadas', () => {
  const w = linked(), call = args => () => w.do('pai/p', at(10), 'setCalled', Object.assign({ activity: 'C', workflow: 'filho', instance: 'g' }, args));
  assert.throws(call(), /já chamou/);
  w.do('pai/p', at(10), 'clearCalled', { activity: 'C' });
  assert.equal(w.all['pai/p'].activities.C, undefined);
  assert.throws(() => w.do('pai/p', at(10), 'clearCalled', { activity: 'C' }), /nenhuma instância/);
  assert.throws(call({ workflow: 'outro' }), /não é do workflow/);
  assert.throws(call({ activity: 'B' }), /não chama/);
  const self = world(PG, wf('pai', { C: 'pai' })).add('pai', 'p');
  assert.throws(() => self.do('pai/p', at(9), 'setCalled', { activity: 'C', workflow: 'pai', instance: 'p' }), /si própria/);
});

test('chamada: a conclusão derivada não se altera aqui; desligar volta a pôr em curso com o mesmo início', () => {
  const w = linked();
  assert.throws(() => w.do('pai/p', at(10), 'complete', { activity: 'C' }), /quando a instância chamada/);
  w.do('filho/f', at(12), 'complete', { activity: 'F' });
  assert.throws(() => w.do('pai/p', at(13), 'reopen', { activity: 'C' }), /instância chamada/);
  assert.throws(() => w.do('pai/p', at(13), 'setDone', { activity: 'C', at: at(13) }), /instância chamada/);
  w.do('pai/p', at(14), 'clearCalled', { activity: 'C' });
  assert.equal(w.st('pai/p', 'C', 'B'), 'active pending');
  assert.equal(E.startOf(w.all['pai/p'], 'C'), at(8));
});

test('chamada: forçar prevalece, pode reabrir-se e mantém a ligação', () => {
  const w = linked().do('pai/p', at(10), 'force', { activity: 'C', note: 'n' }).do('filho/f', at(12), 'complete', { activity: 'F' });
  assert.deepEqual([w.d('pai/p').nodes.C.done, w.d('pai/p').nodes.C.auto], [at(10), false]);
  w.do('pai/p', at(13), 'reopen', { activity: 'C' });
  assert.deepEqual([w.d('pai/p').nodes.C.done, w.d('pai/p').nodes.C.auto], [at(12), true]);
});

test('chamada: reabrir a instância chamada reabre a atividade, com o início que tinha', () => {
  const w = linked().do('filho/f', at(12), 'complete', { activity: 'F' }).do('pai/p', at(13), 'setNotes', { notes: 'x' });
  assert.equal(w.st('pai/p', 'C', 'B'), 'done active');
  w.do('filho/f', at(14), 'reopen', { activity: 'F' }).do('pai/p', at(15), 'setNotes', { notes: 'y' });
  assert.equal(w.st('pai/p', 'C', 'B'), 'active pending');
  assert.equal(E.startOf(w.all['pai/p'], 'C'), at(8));
});

test('chamada: tarefas só enquanto não há instância em curso', () => {
  const ids = w => { const d = w.d('pai/p'); return E.tasks(d, E.alerts(d, '2026-12-01')).map(k => k.id); };
  assert.deepEqual(ids(world().add('pai', 'p')), ['C']);
  assert.deepEqual(ids(linked()), []);
  assert.deepEqual(ids(linked().do('filho/f', at(10), 'cancel')), ['C']);
  assert.deepEqual(ids(linked().do('filho/f', at(10), 'complete', { activity: 'F' })), ['B']);
});

test('chamada: o retrabalho guarda a instância anterior e espera por uma nova', () => {
  const g = gr('S:s J:x C:c X:x E:e', 'S>J J>C C>X X>J X>E');
  const w = linked(g).do('filho/f', at(12), 'complete', { activity: 'F' }).do('pai/p', at(13), 'decide', { gateway: 'X', flow: 'X_J' });
  const c = w.all['pai/p'].activities.C;
  assert.equal(c.called, undefined);
  assert.deepEqual(c.calledPast, [{ workflow: 'filho', instance: 'f' }]);
  assert.equal(w.st('pai/p', 'C'), 'active');
  assert.equal(E.startOf(w.all['pai/p'], 'C'), at(13), 'nova passagem, novo início');
  assert.deepEqual(w.timeline('pai/p', at(14)).rows[0].segments.map(s => [s.start, s.end]), [[at(8), at(12)], [at(13), '']]);
  w.add('filho', 'g').do('pai/p', at(14), 'setCalled', { activity: 'C', workflow: 'filho', instance: 'g' }).do('filho/g', at(15), 'complete', { activity: 'F' });
  assert.equal(w.d('pai/p').nodes.C.done, at(15));
});

test('chamada: os entregáveis guardados não contam, e só uma atividade de chamada chama', () => {
  const input = { id: 'i', label: 'i', required: true, type: 'bool' };
  const w = { activities: { C: { name: 'C', inputs: [input], calls: 'filho' }, B: { name: 'B', inputs: [input], calls: 'filho' } } };
  const d = E.derive(PG, w, make('pai', 'p'));
  assert.equal(d.nodes.C.total, 0);
  assert.deepEqual([d.nodes.B.total, d.nodes.B.calls], [1, undefined]);
});

test('resolveCalled: chamadas encadeadas e ciclos entre instâncias', () => {
  const link = instance => ({ activities: { C: { done: '', checks: {}, called: { workflow: 'pai', instance } } } });
  const pw = wf('pai', { C: 'pai' });
  let w = world(PG, pw).add('pai', 'a', link('b')).add('pai', 'b');
  w.do('pai/b', at(10), 'force', { activity: 'C', note: 'n' }).do('pai/b', at(11), 'complete', { activity: 'B' });
  assert.equal(w.d('pai/a').nodes.C.done, at(11));
  // z chama a: só termina quando a terminar, que por sua vez depende de b
  w.add('pai', 'z', link('a')).do('pai/a', at(12), 'complete', { activity: 'B' });
  assert.equal(w.d('pai/z').nodes.C.done, at(12));
  // a > b > a
  w = world(PG, pw).add('pai', 'a', link('b')).add('pai', 'b', link('a'));
  assert.equal(w.called('pai/a').C.status, 'active');
  assert.equal(w.st('pai/a', 'C'), 'active');
  assert.equal(E.resolveCalled(w.all['pai/a'], (x, id) => id === 'b' ? { graph: null, wf: null, inst: w.all['pai/b'] } : null).C.status, '', 'workflow ilegível');
  w = world(PG, pw).add('pai', 'a', link('a'));
  assert.equal(w.called('pai/a').C.loop, true);
});
