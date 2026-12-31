/* Motor: percurso do token (`route`), do arranque à atividade atual. */
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../app/js/bpmn-graph.js');
const E = require('../app/js/engine.js');

const KIND = { s: 'start', e: 'end', a: 'activity', x: 'xor', p: 'and', i: 'pass', b: 'boundary', P: 'activity' };
const at = h => '2026-12-01T' + String(h).padStart(2, '0') + ':00:00Z';

// graph('S:s P:P P/T:a E:e', 'S>P P>E') — «P/T» é T dentro de P; tipo P = sub-processo
function graph(nodes, flows, extra) {
  return G.assemble(nodes.split(/\s+/).map(s => {
    const [p, k] = s.split(':'), parts = p.split('/'), id = parts.pop();
    return Object.assign({ id, kind: KIND[k], name: id, type: k === 'P' ? 'subProcess' : undefined, parent: parts.pop() }, (extra || {})[id]);
  }), flows.split(/\s+/).map(s => { const [a, b] = s.split('>'); return { id: a + '_' + b, source: a, target: b }; }));
}
const follow = (...ids) => ({ activities: Object.fromEntries(ids.map(id => [id, { name: '', follow: true, inputs: [] }])) });

// Corre as ações com uma hora entre elas e devolve o percurso em texto: «>» fluxo, «!» fronteira, «(» entra, «)» sai,
// «~» salto; « | X» quando o passo parte de X, que não é onde o token estava
function run(g, w, actions) {
  let i = E.stamp(g, w, { id: 'i', workflow: 'w', title: 'I', created: at(0), activities: {}, gateways: {}, log: [] }, at(0)), hour = 1;
  for (const [name, args] of actions) i = E.actions[name](g, w, i, Object.assign({ now: at(hour++) }, args));
  const r = E.route(g, w, i);
  let pos = '', out = '';
  for (const s of r.steps) {
    if (s.via === 'flow') assert.deepEqual([g.flows[s.flow].source, g.flows[s.flow].target], [s.from, s.to]);
    if (s.from !== pos) out += ' | ' + s.from;
    out += { start: '', flow: '>', boundary: '!', enter: '(', exit: ')', jump: '~' }[s.via] + s.to;
    pos = s.to;
  }
  return [out, r.current.join(' ')];
}
const done = (...ids) => ids.map(activity => ['complete', { activity }]);
const none = { activities: {} };

test('sequência: do arranque à atividade em curso, e até ao fim quando está concluída', () => {
  const g = graph('S:s A:a B:a E:e', 'S>A A>B B>E');
  assert.deepEqual(run(g, none, []), ['S>A', 'A']);
  assert.deepEqual(run(g, none, done('A')), ['S>A>B', 'B']);
  assert.deepEqual(run(g, none, done('A', 'B')), ['S>A>B>E', '']);
});

test('decisão: só o fluxo escolhido; por decidir, o token para no gateway', () => {
  const g = graph('S:s X:x A:a B:a J:x E:e', 'S>X X>A X>B A>J B>J J>E');
  assert.deepEqual(run(g, none, []), ['S>X', 'X']);
  assert.deepEqual(run(g, none, [['decide', { gateway: 'X', flow: 'X_B' }]]), ['S>X>B', 'B']);
});

test('ramos paralelos: um após outro, e a junção só segue com a última chegada', () => {
  const g = graph('S:s F:p A:a B:a J:p C:a E:e', 'S>F F>A F>B A>J B>J J>C C>E');
  assert.deepEqual(run(g, none, done('A', 'B')), ['S>F>A>J | F>B>J>C', 'C']);
  assert.deepEqual(run(g, none, done('B')), ['S>F>B>J | F>A', 'A'], 'o ramo em curso fica para o fim');
  assert.deepEqual(run(g, none, done('A')), ['S>F>A>J | F>B', 'B']);
});

test('ramos paralelos ambos em curso: acaba na atividade iniciada há menos tempo', () => {
  const g = graph('S:s F:p A:a A2:a B:a E:e', 'S>F F>A A>A2 F>B A2>E B>E');
  assert.deepEqual(run(g, none, []), ['S>F>A | F>B', 'A B']);
  assert.deepEqual(run(g, none, done('A')), ['S>F>B | F>A>A2', 'A2 B']);
});

test('evento de fronteira: interrompe e segue por ele; sem interromper, o token volta à atividade em curso', () => {
  const nodes = 'S:s A:a T:b B:a E:e', flows = 'S>A A>E T>B B>E', fire = ['fireBoundary', { event: 'T' }];
  const cut = graph(nodes, flows, { T: { attachedTo: 'A' } });
  assert.deepEqual(run(cut, none, [fire]), ['S>A!T>B', 'B']);
  const keep = graph(nodes, flows, { T: { attachedTo: 'A', interrupting: false } });
  assert.deepEqual(run(keep, none, [fire]), ['S>A!T>B', 'A B']);
  assert.deepEqual(run(keep, none, [fire, ...done('B')]), ['S>A!T>B>E~A', 'A']);
});

test('sub-processo seguido: entra, percorre o interior e sai quando termina; por seguir, é uma só atividade', () => {
  const full = graph('S:s P:P P/Q:s P/A:a P/B:a P/Z:e C:a E:e', 'S>P P>C C>E Q>A A>B B>Z');
  const w = follow('P'), g = G.scope(full, w.activities), flat = G.scope(full, {});
  assert.deepEqual(run(g, w, done('A')), ['S>P(Q>A>B', 'B']);
  assert.deepEqual(run(g, w, done('A', 'B')), ['S>P(Q>A>B>Z)P>C', 'C']);
  assert.deepEqual(run(g, w, [['force', { activity: 'P', note: 'x' }]]), ['S>P>C', 'C'], 'interior fechado não se percorre');
  assert.deepEqual(run(flat, none, done('P')), ['S>P>C', 'C']);
});

test('junção bloqueada: o token acaba na junção que espera', () => {
  const g = graph('S:s X:x A:a B:a J:p E:e', 'S>X X>A X>B A>J B>J J>E');
  assert.deepEqual(run(g, none, [['decide', { gateway: 'X', flow: 'X_A' }], ...done('A')]), ['S>X>A>J', 'J']);
});

test('sem evento de início não há percurso', () => {
  assert.deepEqual(run(graph('A:a B:a', 'A>B'), none, []), ['', '']);
});

test('atividade de chamada: o token só passa por ela quando a instância chamada termina', () => {
  const g = graph('S:s A:a B:a E:e', 'S>A A>B B>E', { A: { type: 'callActivity' } });
  const w = { activities: { A: { name: '', calls: 'sub', inputs: [] } } };
  const i = E.stamp(g, w, { id: 'i', workflow: 'w', title: 'I', created: at(0), activities: { A: { done: '', checks: {}, called: { workflow: 'sub', instance: 'x' } } }, gateways: {}, log: [] }, at(0));
  const where = called => E.route(g, w, i, called).current;
  assert.deepEqual(where({ A: { workflow: 'sub', instance: 'x', status: 'active', exists: true } }), ['A']);
  assert.deepEqual(where({ A: { workflow: 'sub', instance: 'x', status: 'done', done: at(2), exists: true } }), ['B']);
});
