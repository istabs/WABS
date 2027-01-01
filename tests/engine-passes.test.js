/* Motor: passagens de um ciclo, guardadas no momento do retrabalho. */
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../app/js/bpmn-graph.js');
const E = require('../app/js/engine.js');
const io = require('../app/js/toml-io.js');

const at = d => '2026-12-' + String(d).padStart(2, '0') + 'T12:00:00Z';
// S > A > B > X; X volta a A (retrabalho) ou segue para E
const g = G.assemble([{ id: 'S', kind: 'start' }, { id: 'A', kind: 'activity' }, { id: 'B', kind: 'activity' }, { id: 'X', kind: 'xor' }, { id: 'E', kind: 'end' }],
  [{ id: 'f1', source: 'S', target: 'A' }, { id: 'f2', source: 'A', target: 'B' }, { id: 'f3', source: 'B', target: 'X' },
   { id: 'back', source: 'X', target: 'A' }, { id: 'ok', source: 'X', target: 'E' }]);
const w = { activities: {} };
const fresh = () => E.stamp(g, w, { schema: 1, id: 'i', workflow: 'w', title: 'I', created: at(1), updated: at(1), cancelled: false, notes: '', activities: {}, gateways: {}, log: [] }, at(1));
const run = (i, list) => list.reduce((x, [name, args]) => E.actions[name](g, w, x, args), i);
const round = d => [['complete', { activity: 'A', now: at(d) }], ['complete', { activity: 'B', now: at(d + 1) }], ['decide', { gateway: 'X', flow: 'back', now: at(d + 2) }]];

test('retrabalho: guarda o estado final da passagem, com as correções feitas', () => {
  const i = run(fresh(), [['complete', { activity: 'A', now: at(2) }], ['setDone', { activity: 'A', at: at(3), now: at(4) }],
    ['complete', { activity: 'B', now: at(5) }], ['decide', { gateway: 'X', flow: 'back', now: at(6) }]]);
  assert.deepEqual(i.passes, [{ at: at(6), gateway: 'X', flow: 'back', gateways: {}, boundaries: {},
    activities: { A: { started: at(1), done: at(3) }, B: { started: at(2), done: at(5) } } }]);
});

test('retrabalho: cada ciclo acrescenta uma passagem; reabrir não cria nenhuma', () => {
  const i = run(run(fresh(), round(2)), round(7));
  assert.deepEqual(i.passes.map(p => [p.at, p.activities.A.started, p.activities.A.done]), [[at(4), at(1), at(2)], [at(9), at(4), at(7)]]);
  assert.equal(run(fresh(), [['complete', { activity: 'A', now: at(2) }], ['reopen', { activity: 'A', now: at(3) }]]).passes, undefined);
});

// «passagem:campo:elemento:dia» de cada data
const lines = (graph, i, id) => E.elementPasses(graph, i, id, graph.nodes[id] ? E.derive(graph, w, i).nodes[id] : null)
  .map(p => [p.pass, p.rework ? 'volta' : p.flow || ''].concat(p.dates.map(r => [r.record, r.field, r.id, r.at.slice(8, 10)].join(':'))).join(' '));

test('um elemento por passagem: as guardadas e a atual', () => {
  assert.deepEqual(lines(g, fresh(), 'A'), []);
  let i = run(run(fresh(), round(2)), round(7));
  assert.deepEqual(lines(g, i, 'A'), ['1  1:start:A:01 1:done:A:02', '2  2:start:A:04 2:done:A:07', '0  0:start:A:09']);
  assert.deepEqual(lines(g, i, 'X'), ['1 volta 1:rework:X:04', '2 volta 2:rework:X:09', '0 ']);
  i = run(i, [['complete', { activity: 'A', now: at(10) }], ['complete', { activity: 'B', now: at(11) }], ['decide', { gateway: 'X', flow: 'ok', now: at(12) }]]);
  assert.equal(lines(g, i, 'X')[2], '0 ok 0:gateway:X:12');
});

test('por passagem: eventos de fronteira, e o que já não está no diagrama', () => {
  const nodes = [{ id: 'S', kind: 'start' }, { id: 'A', kind: 'activity' }, { id: 'B', kind: 'activity' }, { id: 'X', kind: 'xor' }, { id: 'E', kind: 'end' },
    { id: 'T', kind: 'boundary', attachedTo: 'B', interrupting: false }, { id: 'E2', kind: 'end' }];
  const flows = [{ id: 'f1', source: 'S', target: 'A' }, { id: 'f2', source: 'A', target: 'B' }, { id: 'f3', source: 'B', target: 'X' },
    { id: 'back', source: 'X', target: 'A' }, { id: 'ok', source: 'X', target: 'E' }, { id: 'ft', source: 'T', target: 'E2' }];
  const timed = G.assemble(nodes, flows);
  const i = [['complete', { activity: 'A', now: at(2) }], ['fireBoundary', { event: 'T', now: at(3) }], ['complete', { activity: 'B', now: at(4) }], ['decide', { gateway: 'X', flow: 'back', now: at(5) }]]
    .reduce((x, [name, args]) => E.actions[name](timed, w, x, args), E.stamp(timed, w, Object.assign(fresh(), { log: [] }), at(1)));
  assert.deepEqual(lines(timed, i, 'B'), ['1  1:start:B:02 1:done:B:04 1:boundary:T:03', '0 ']);
  assert.deepEqual(E.goneElements(timed, i), []);
  const less = G.assemble(nodes.filter(n => n.id !== 'B' && n.id !== 'T'), [flows[0], { id: 'f2', source: 'A', target: 'X' }, flows[3], flows[4]]);
  assert.deepEqual(E.goneElements(less, i).sort(), ['B', 'T']);
  assert.deepEqual(lines(less, i, 'B'), ['1  1:start:B:02 1:done:B:04']);
  assert.deepEqual(lines(less, i, 'T'), ['1  1:boundary:T:03']);
  assert.equal(E.actions.setPassDate(less, w, i, { pass: 1, kind: 'done', id: 'B', at: at(3), now: at(9) }).passes[0].activities.B.done, at(3));
});

test('datas fora de ordem: a que ficou para trás, com o que vem depois dela', () => {
  const pairs = i => E.disorder(g, w, i).map(x => [x.before, x.after].map(r => [r.record, r.id, r.field].join(':')).join(' > '));
  let i = run(run(fresh(), round(2)), [['complete', { activity: 'A', now: at(7) }]]);
  assert.deepEqual(pairs(i), []);
  i = run(i, [['setPassDate', { pass: 1, kind: 'rework', at: at(20), now: at(21) }]]);
  assert.deepEqual(pairs(i), ['1:X:rework > 0:A:start']);
  i = run(run(fresh(), round(2)), [['complete', { activity: 'A', now: at(7) }], ['complete', { activity: 'B', now: at(8) }], ['decide', { gateway: 'X', flow: 'ok', now: at(20) }]]);
  assert.deepEqual(pairs(i), []);
});

test('toml: passagens', () => {
  const i = run(fresh(), round(2));
  i.passes[0].atDayOnly = true;
  i.passes[0].gateways = { 'X.1': { flow: 'ok', at: at(3), dayOnly: true } };
  i.passes[0].boundaries = { T: at(2) };
  i.passes[0].boundaryDayOnly = { T: true };
  const text = io.serializeInstance(i);
  assert.deepEqual(io.parseInstance(text).passes, i.passes);
  assert.equal(io.serializeInstance(io.parseInstance(text)), text);
  assert.equal(io.parseInstance(text.replace('flow = "back"\n', '')).passes, undefined);
});

const periods = i => E.timeline(g, w, i, at(20)).rows.map(r => [r.id, r.segments.map(s => [s.pass, s.start, s.end])]);

test('cronograma: os períodos anteriores vêm das passagens, sem repetir o histórico', () => {
  const i = run(run(fresh(), round(2)), [['complete', { activity: 'A', now: at(7) }]]);
  assert.deepEqual(periods(i), [['A', [[1, at(1), at(2)], [2, at(4), at(7)]]], ['B', [[1, at(2), at(3)], [2, at(7), '']]]]);
  // uma data corrigida na passagem (mesmo a do retrabalho) aparece, e o histórico antigo não volta
  i.passes[0].activities.A.done = at(3);
  i.passes[0].at = at(5);
  assert.deepEqual(periods(i)[0], ['A', [[1, at(1), at(3)], [2, at(4), at(7)]]]);
  assert.equal(E.timeline(g, w, i, at(20)).start, at(1));
});

test('cronograma: um retrabalho anterior aos registos continua a vir do histórico', () => {
  const i = run(run(fresh(), round(2)), round(7));
  const spans = x => periods(x)[0][1].map(s => [s[1], s[2]]);
  const all = [[at(1), at(2)], [at(4), at(7)], [at(9), '']];
  assert.deepEqual(spans(i), all);
  assert.deepEqual(spans(Object.assign({}, i, { passes: i.passes.slice(1) })), all);
  assert.deepEqual(spans(Object.assign({}, i, { passes: undefined })), all);
});

test('datas de uma passagem: editáveis, dentro da passagem, sem mudar o que a compõe', () => {
  const i = run(fresh(), round(2));
  const set = (kind, id, d, extra) => E.actions.setPassDate(g, w, i, Object.assign({ pass: 1, kind, id, at: at(d), now: at(20) }, extra));
  assert.equal(set('start', 'A', 2).passes[0].activities.A.started, at(2));
  assert.equal(set('done', 'B', 4, { dayOnly: true }).passes[0].activities.B.doneDayOnly, true);
  assert.equal(set('rework', '', 9).passes[0].at, at(9));
  assert.equal(set('rework', '', 9).log.at(-1).event, 'redate_pass');
  assert.equal(E.route(g, w, set('start', 'A', 2)).steps[1].arrive, at(2));
  assert.throws(() => set('done', 'A', 5), 'depois do retrabalho');
  assert.throws(() => set('start', 'A', 3), 'início depois da conclusão');
  assert.throws(() => set('rework', '', 2), 'retrabalho antes do que a passagem tem');
  assert.throws(() => set('gateway', 'X', 2));
  assert.throws(() => set('start', 'E', 2));
  assert.equal(set('start', 'A', 1), i, 'sem alteração não regista');
});
