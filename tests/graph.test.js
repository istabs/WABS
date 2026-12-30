const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../app/js/bpmn-graph.js');

const node = (id, kind, extra) => Object.assign({ id, kind, name: id }, extra);
const sp = (id, extra) => node(id, 'activity', Object.assign({ type: 'subProcess' }, extra));
const flow = (source, target, parent) => ({ id: source + '_' + target, source, target, parent });
const follow = (...ids) => Object.fromEntries(ids.map(id => [id, { follow: true }]));

// S > SP( S2 > T2 > E2 ) > E
function nested(spExtra) {
  return G.assemble([
    node('S', 'start'), sp('SP', spExtra),
    node('S2', 'start', { parent: 'SP' }), node('T2', 'activity', { parent: 'SP' }), node('E2', 'end', { parent: 'SP' }),
    node('E', 'end'),
  ], [flow('S', 'SP'), flow('S2', 'T2', 'SP'), flow('T2', 'E2', 'SP'), flow('SP', 'E')],
  [{ element: 'T2', scope: 'SP', message: 'aviso interior' }]);
}
const ids = g => Object.keys(g.nodes);
const about = (g, id) => g.warnings.filter(w => w.element === id);

test('assemble: parent e children', () => {
  const g = nested();
  assert.equal(g.nodes.T2.parent, 'SP');
  assert.deepEqual(g.nodes.SP.children, ['S2', 'T2', 'E2']);
});

test('scope sem follow: remove o interior, os fluxos e os avisos interiores', () => {
  const full = nested();
  const g = G.scope(full, {});
  assert.deepEqual(ids(g), ['S', 'SP', 'E']);
  assert.deepEqual(Object.keys(g.flows), ['S_SP', 'SP_E']);
  assert.equal(g.nodes.SP.children, undefined);
  assert.equal(g.nodes.SP.follow, undefined);
  assert.equal(g.warnings.length, 1);
  assert.equal(about(g, 'SP').length, 1);
  assert.equal(ids(full).length, 6, 'o grafo original não muda');
  assert.deepEqual(full.nodes.SP.children, ['S2', 'T2', 'E2']);
});

test('scope com follow: mantém o interior e os seus avisos', () => {
  const g = G.scope(nested(), follow('SP'));
  assert.deepEqual(ids(g), ['S', 'SP', 'S2', 'T2', 'E2', 'E']);
  assert.equal(g.nodes.SP.follow, true);
  assert.equal(Object.keys(g.flows).length, 4);
  assert.deepEqual(g.warnings.map(w => w.element), ['T2']);
});

test('scope: ad hoc e sub-processo de evento nunca são seguidos', () => {
  for (const extra of [{ type: 'adHocSubProcess' }, { eventTriggered: true }]) {
    const g = G.scope(nested(extra), follow('SP'));
    assert.deepEqual(ids(g), ['S', 'SP', 'E']);
    assert.equal(about(g, 'SP').length, 1);
  }
});

test('scope aninhado: o interior de um não seguido sai por inteiro', () => {
  const full = G.assemble([
    node('S', 'start'), sp('A'), sp('B', { parent: 'A' }), node('T', 'activity', { parent: 'B' }),
  ], [flow('S', 'A')]);
  assert.deepEqual(ids(G.scope(full, follow('B'))), ['S', 'A']);
  assert.deepEqual(ids(G.scope(full, follow('A'))), ['S', 'A', 'B']);
  assert.deepEqual(ids(G.scope(full, follow('A', 'B'))), ['S', 'A', 'B', 'T']);
});

test('scope: avisa sub-processo seguido sem início ou sem fim', () => {
  const full = G.assemble([node('S', 'start'), sp('SP'), node('T', 'activity', { parent: 'SP' })],
    [flow('S', 'SP'), flow('T', 'T', 'SP')]);
  assert.equal(about(G.scope(full, follow('SP')), 'SP').length, 2);
  assert.equal(about(G.scope(nested(), follow('SP')), 'SP').length, 0);
});

test('o início de um sub-processo não conta como início do processo', () => {
  const g = G.assemble([sp('SP'), node('S2', 'start', { parent: 'SP' })], []);
  assert.equal(g.warnings.filter(w => w.element === '').length, 1);
});

test('marcas de ciclo e de instâncias múltiplas numa atividade dão aviso', () => {
  const el = (localName, attrs, children) => ({ localName, children: children || [], getAttribute: k => (attrs || {})[k] || null, textContent: '' });
  const process = el('process', {}, [
    el('task', { id: 'A', name: 'Um' }, [el('standardLoopCharacteristics')]),
    el('userTask', { id: 'B' }, [el('multiInstanceLoopCharacteristics')]),
    el('task', { id: 'C' })
  ]);
  const g = G.fromDocument({ getElementsByTagName: () => [process] });
  assert.deepEqual(g.warnings.map(w => w.element).filter(Boolean), ['A', 'B']);
});
