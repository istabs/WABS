/* Motor: datas editáveis do início da instância e dos eventos de fim. */
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../app/js/bpmn-graph.js');
const E = require('../app/js/engine.js');
const io = require('../app/js/toml-io.js');

const at = d => '2026-12-' + String(d).padStart(2, '0') + 'T12:00:00Z';
const g = G.assemble([{ id: 'S', kind: 'start' }, { id: 'A', kind: 'activity' }, { id: 'E', kind: 'end' }],
  [{ id: 'f1', source: 'S', target: 'A' }, { id: 'f2', source: 'A', target: 'E' }]);
const w = { activities: {} };
const fresh = () => E.stamp(g, w, { schema: 1, id: 'i', workflow: 'w', title: 'I', created: at(10), updated: at(10), cancelled: false, notes: '', activities: {}, gateways: {}, log: [] }, at(10));
const done = () => E.actions.complete(g, w, fresh(), { activity: 'A', now: at(15) });

test('início da instância: as atividades que começaram com ela acompanham-no', () => {
  const i = E.actions.setCreated(g, w, fresh(), { at: at(5), dayOnly: true, now: at(20) });
  assert.deepEqual([i.created, i.createdDayOnly, E.startOf(i, 'A')], [at(5), true, at(5)]);
  assert.equal(E.timeline(g, w, i, at(20)).start, at(5));
  assert.equal(i.log.at(-1).event, 'redate_created');
  assert.equal(E.actions.setCreated(g, w, fresh(), { at: at(12) }).activities.A.started, at(12));
  assert.throws(() => E.actions.setCreated(g, w, done(), { at: at(16) }));
});

test('evento de fim: data derivada, editável e nunca anterior à chegada', () => {
  const end = i => E.derive(g, w, i).nodes.E;
  assert.equal(end(done()).at, at(15));
  const i = E.actions.setEndDate(g, w, done(), { event: 'E', at: at(18), now: at(20) });
  assert.equal(end(i).at, at(18));
  assert.equal(E.finishedAt(E.derive(g, w, i), i).at, at(18));
  assert.throws(() => E.actions.setEndDate(g, w, done(), { event: 'E', at: at(14) }));
  assert.throws(() => E.actions.setEndDate(g, w, fresh(), { event: 'E', at: at(18) }));
  // a atividade passa a ter terminado depois: a data indicada, agora anterior à chegada, deixa de valer
  const again = E.actions.setDone(g, w, i, { activity: 'A', at: at(22), now: at(23) });
  assert.equal(end(again).at, at(22));
});

test('toml: datas de início e de fim', () => {
  const i = E.actions.setEndDate(g, w, E.actions.setCreated(g, w, done(), { at: at(9), dayOnly: true }), { event: 'E', at: at(18), dayOnly: true });
  const back = io.parseInstance(io.serializeInstance(i));
  assert.deepEqual([back.createdDayOnly, back.endDates, back.endDayOnly], [true, { E: at(18) }, { E: true }]);
});
