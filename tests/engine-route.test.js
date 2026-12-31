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
  return trace(g, E.route(g, w, i));
}
function trace(g, r) {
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

/* ---- ciclos ---- */

const back = (gateway, to) => ['decide', { gateway, flow: gateway + '_' + to }];
// Como run(), mas devolve a instância; uma ação por hora, a partir da 1
const play = (g, w, actions) => actions.reduce((i, [name, args], k) => E.actions[name](g, w, i, Object.assign({ now: at(k + 1) }, args)),
  E.stamp(g, w, { id: 'i', workflow: 'w', title: 'I', created: at(0), activities: {}, gateways: {}, log: [] }, at(0)));

test('ciclo: cada passagem até ao gateway, a volta atrás, e a atual; com as datas de cada uma', () => {
  const g = graph('S:s A:a B:a X:x E:e', 'S>A A>B B>X X>A X>E');
  const one = [...done('A', 'B'), back('X', 'A')], two = [...one, ...one, ...done('A')];
  assert.deepEqual(run(g, none, one), ['S>A>B>X>A', 'A']);
  assert.deepEqual(run(g, none, two), ['S>A>B>X>A>B>X>A>B', 'B']);
  assert.deepEqual(run(g, none, [...one, ...done('A', 'B'), back('X', 'E')]), ['S>A>B>X>A>B>X>E', '']);
  const steps = E.route(g, none, play(g, none, two)).steps;
  assert.deepEqual(steps.filter(s => s.to === 'A').map(s => [s.pass, s.arrive, s.leave, !!s.rework]),
    [[1, at(0), at(1), false], [2, at(3), at(4), true], [3, at(6), at(7), true]]);
  assert.deepEqual(steps.filter(s => s.to === 'X').map(s => s.arrive), [at(3), at(6)]);
  assert.deepEqual(steps.at(-1), { via: 'flow', from: 'A', to: 'B', flow: 'A_B', pass: 3, arrive: at(7), leave: '' });
  const ts = steps.map(s => s.arrive).filter(Boolean);
  assert.deepEqual(ts, ts.slice().sort(), 'o tempo nunca anda para trás num percurso sem ramos paralelos');
});

test('ciclo: correções (reabrir, alterar decisão, mudar datas) não acrescentam percurso', () => {
  const g = graph('S:s A:a X:x B:a E:e', 'S>A A>X X>A X>B B>E');
  const i = play(g, none, [...done('A'), ['reopen', { activity: 'A' }], ...done('A'), back('X', 'A'), ...done('A'), back('X', 'B'), ['reopenDecision', { gateway: 'X' }], back('X', 'B')]);
  assert.deepEqual(trace(g, E.route(g, none, i)), ['S>A>X>A>X>B', 'B']);
  i.passes[0].activities.A.done = at(3);
  i.passes[0].at = at(3);
  const steps = E.route(g, none, i).steps;
  assert.deepEqual([steps[1].leave, steps[2].arrive], [at(3), at(3)]);
});

test('ciclo com uma decisão lá dentro: cada passagem segue a decisão que teve', () => {
  const g = graph('S:s A:a X:x B:a C:a Y:x E:e', 'S>A A>X X>B X>C B>Y C>Y Y>A Y>E');
  const acts = [...done('A'), back('X', 'B'), ...done('B'), back('Y', 'A'), ...done('A'), back('X', 'C'), ...done('C')];
  assert.deepEqual(run(g, none, acts), ['S>A>X>B>Y>A>X>C>Y', 'Y']);
  const steps = E.route(g, none, play(g, none, acts)).steps;
  assert.deepEqual(steps.filter(s => s.to === 'X').map(s => [s.pass, s.arrive]), [[1, at(2)], [2, at(6)]]);
});

test('ciclo num ramo paralelo: o outro ramo não se repete e a junção conta com ele', () => {
  const g = graph('S:s F:p A:a X:x B:a J:p C:a E:e', 'S>F F>A F>B A>X X>A X>J B>J J>C C>E');
  const loop = [...done('A'), back('X', 'A')];
  assert.deepEqual(run(g, none, [...done('B'), ...loop, ...done('A'), back('X', 'J')]), ['S>F>B>J | F>A>X>A>X>J>C', 'C']);
  assert.deepEqual(run(g, none, [...loop, ...done('A'), back('X', 'J')]), ['S>F>B | F>A>X>A>X>J~B', 'B']);
});

test('ciclos em dois ramos paralelos: cada volta parte do seu gateway', () => {
  const g = graph('S:s F:p A:a X:x B:a Y:x J:p E:e', 'S>F F>A F>B A>X X>A X>J B>Y Y>B Y>J J>E');
  const acts = [...done('A'), back('X', 'A'), ...done('B'), back('Y', 'B'), ...done('A', 'B'), back('X', 'J'), back('Y', 'J')];
  assert.deepEqual(run(g, none, acts), ['S>F>B>Y | F>A>X>A>X>J | Y>B>Y>J>E', '']);
});

test('ciclo dentro de um sub-processo seguido: sai dele quando termina', () => {
  const full = graph('S:s P:P P/Q:s P/A:a P/X:x P/Z:e C:a E:e', 'S>P P>C C>E Q>A A>X X>A X>Z'), w = follow('P'), g = G.scope(full, w.activities);
  const acts = [...done('A'), back('X', 'A'), ...done('A')];
  assert.deepEqual(run(g, w, acts), ['S>P(Q>A>X>A>X', 'X']);
  assert.deepEqual(run(g, w, [...acts, back('X', 'Z')]), ['S>P(Q>A>X>A>X>Z)P>C', 'C']);
});

test('ciclo que repete um sub-processo seguido: o interior percorre-se em cada passagem', () => {
  const full = graph('S:s P:P P/Q:s P/A:a P/Z:e X:x E:e', 'S>P P>X X>P X>E Q>A A>Z'), w = follow('P'), g = G.scope(full, w.activities);
  const i = play(g, w, [...done('A'), back('X', 'P')]);
  assert.equal(i.passes[0].activities.P.auto, true);
  assert.deepEqual(trace(g, E.route(g, w, i)), ['S>P(Q>A>Z)P>X>P(Q>A', 'A']);
});

test('ciclo com evento de fronteira: o disparo é o da sua passagem', () => {
  const g = graph('S:s A:a T:b H:a X:x E:e', 'S>A A>X T>H H>X X>A X>E', { T: { attachedTo: 'A' } });
  assert.deepEqual(run(g, none, [['fireBoundary', { event: 'T' }], ...done('H'), back('X', 'A'), ...done('A')]), ['S>A!T>H>X>A>X', 'X']);
});

test('passagem cujo fluxo já não existe no diagrama: não se percorre', () => {
  const g = graph('S:s A:a X:x E:e', 'S>A A>X X>A X>E');
  const i = play(g, none, [...done('A'), back('X', 'A')]);
  i.passes[0].flow = 'apagado';
  assert.deepEqual(trace(g, E.route(g, none, i)), ['S>A', 'A']);
});
