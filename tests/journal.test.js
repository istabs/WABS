/* Diário por atividade: formato no ficheiro da instância e ações do motor. */
const test = require('node:test');
require('../app/js/i18n.js').setLang('pt');
const assert = require('node:assert/strict');
const G = require('../app/js/bpmn-graph.js');
const E = require('../app/js/engine.js');
const { parseInstance, serializeInstance } = require('../app/js/toml-io.js');

const NOW = '2026-12-01T10:00:00Z', LATER = '2026-12-01T11:00:00Z';
const node = (id, kind) => ({ id, kind, name: id });
const flow = (a, b) => ({ id: a + '_' + b, source: a, target: b, name: '' });
const graph = G.assemble([node('S', 'start'), node('A', 'activity'), node('B', 'activity'), node('X', 'xor'), node('E', 'end')],
  [flow('S', 'A'), flow('A', 'B'), flow('B', 'X'), flow('X', 'A'), flow('X', 'E')]);
const wf = { schema: 1, id: 'w', name: 'W', activities: {} };
const blank = () => ({ schema: 1, id: 'i', workflow: 'w', title: 'T', created: NOW, updated: NOW, cancelled: false, notes: '', gateways: {}, activities: {}, log: [] });
const run = (i, name, args) => E.actions[name](graph, wf, i, Object.assign({ now: LATER }, args));
const add = (i, args) => run(i, 'addJournal', Object.assign({ activity: 'A', text: 'Esclarecimentos pedidos' }, args));
const journal = (i, aid) => ((i.activities[aid || 'A'] || {}).journal) || [];
const HEAD = 'schema = 1\nid = "i"\nworkflow = "w"\ntitle = "T"\n';

test('addJournal: guarda a entrada, com autor e histórico, sem mudar o estado', () => {
  const before = E.derive(graph, wf, blank()).nodes.A.status;
  const i = add(blank(), { text: '  Pedidos\n  à UMC  ', body: 'linha 1\r\nlinha 2\n\n', by: 'ana', byName: 'Ana' });
  const [e] = journal(i);
  assert.match(e.id, /^j[a-z0-9]{9}$/);
  assert.deepEqual(Object.assign({}, e, { id: '' }), { id: '', at: LATER, by: 'ana', byName: 'Ana', text: 'Pedidos à UMC', body: 'linha 1\nlinha 2' });
  assert.equal(E.derive(graph, wf, i).nodes.A.status, before);
  assert.deepEqual(i.log.filter((x) => x.event === 'journal').map((x) => [x.element, x.note]), [['A', 'Pedidos à UMC']]);
});

test('addJournal: recusa texto vazio ou longo, atividade inexistente e instância cancelada', () => {
  assert.throws(() => add(blank(), { text: ' \n ' }), /aconteceu/);
  assert.throws(() => add(blank(), { text: 'x'.repeat(301) }), /300/);
  assert.equal(journal(add(blank(), { text: '😀'.repeat(300) })).length, 1);
  assert.throws(() => add(blank(), { body: 'x'.repeat(10001) }), /10000/);
  assert.throws(() => add(blank(), { activity: 'X' }));
  assert.throws(() => add(blank(), { activity: 'nada' }));
  assert.throws(() => add(Object.assign(blank(), { cancelled: true })));
});

test('addJournal e editJournal: data, quem fez e conteúdo', () => {
  const at = '2026-11-20T12:00:00Z';
  const i = add(blank(), { at, dayOnly: true, byName: 'Rui' });
  const [e] = journal(i);
  assert.deepEqual([e.at, e.atDayOnly, e.byName], [at, true, 'Rui']);
  const edit = (args) => run(i, 'editJournal', Object.assign({ activity: 'A', id: e.id }, args));
  assert.equal(edit({}), i);
  assert.equal(edit({ text: e.text, byName: 'Rui', at, dayOnly: true }), i);
  const j = edit({ text: ' Novo ', body: 'n', by: 'ana', byName: 'Ana', at: '2026-11-21T09:30:00Z' });
  assert.deepEqual(journal(j), [{ id: e.id, at: '2026-11-21T09:30:00Z', by: 'ana', byName: 'Ana', text: 'Novo', body: 'n' }]);
  assert.equal(j.log.at(-1).event, 'rejournal');
  assert.equal(journal(edit({ text: 'x' }))[0].atDayOnly, true);
  assert.throws(() => edit({ text: ' ' }), /aconteceu/);
  assert.throws(() => edit({ at: 'ontem' }), /inválida/);
  assert.throws(() => edit({ id: 'nada' }), /já não existe/);
  assert.throws(() => run(Object.assign({}, i, { cancelled: true }), 'editJournal', { activity: 'A', id: e.id }));
  const text = serializeInstance(i);
  assert.match(text, /at_day_only = true/);
  assert.deepEqual(parseInstance(text).activities.A.journal, journal(i));
});

// Um dia e hora locais em ISO UTC, para os testes não dependerem do fuso
const local = (d, hh) => new Date(2026, 11, d, hh === undefined ? 12 : hh).toISOString().replace('.000', '');

test('passagem de uma entrada: a que decorria na data dela', () => {
  let i = blank();
  assert.deepEqual(E.journalPasses(graph, i, 'A'), []);
  assert.equal(E.journalPass([], local(1)), 0);
  const round = (d) => {
    i = run(i, 'complete', { activity: 'A', now: local(d, 9) });
    i = run(i, 'complete', { activity: 'B', now: local(d, 10) });
    i = run(i, 'decide', { gateway: 'X', flow: 'X_A', now: local(d, 15) });
  };
  round(5); round(10);
  const passes = () => E.journalPasses(graph, i, 'A');
  assert.deepEqual(passes(), [{ pass: 1, at: local(5, 15), dayOnly: false }, { pass: 2, at: local(10, 15), dayOnly: false }]);
  const of = (at, dayOnly) => E.journalPass(passes(), at, dayOnly);
  assert.deepEqual([of(local(1)), of(local(5, 15)), of(local(5, 16)), of(local(10, 14)), of(local(10, 16)), of('')], [1, 1, 2, 2, 0, 0]);
  // só o dia, no dia do retrabalho: a passagem que ele fechou (na entrada, no journal do concurso ou no próprio retrabalho)
  assert.deepEqual([of(local(5), true), of('2026-12-05'), of('2026-12-06'), of('2026-12-11')], [1, 1, 2, 0]);
  i = run(i, 'setPassDate', { pass: 2, kind: 'rework', at: local(12), dayOnly: true });
  assert.deepEqual([of(local(12, 18)), of(local(13))], [2, 0]);
});

test('passagem de uma entrada: só contam os ciclos de que a atividade faz parte, mesmo sem ter começado neles', () => {
  // A > X (volta a A); X > B > Y (volta a B) | C; o ciclo de Y tem B e, em alternativa, C
  const two = G.assemble([node('S', 'start'), node('A', 'activity'), node('X', 'xor'), node('B', 'activity'), node('Z', 'xor'), node('C', 'activity'), node('Y', 'xor'), node('E', 'end')],
    [flow('S', 'A'), flow('A', 'X'), flow('X', 'A'), flow('X', 'B'), flow('B', 'Z'), flow('Z', 'C'), flow('Z', 'Y'), flow('C', 'Y'), flow('Y', 'B'), flow('Y', 'E')]);
  const go = (i, list) => list.reduce((x, [name, args], k) => E.actions[name](two, wf, x, Object.assign({ now: local(2 + k) }, args)), i);
  const i = go(blank(), [['complete', { activity: 'A' }], ['decide', { gateway: 'X', flow: 'X_A' }], ['complete', { activity: 'A' }], ['decide', { gateway: 'X', flow: 'X_B' }],
    ['complete', { activity: 'B' }], ['decide', { gateway: 'Z', flow: 'Z_Y' }], ['decide', { gateway: 'Y', flow: 'Y_B' }]]);
  const of = (id) => E.journalPasses(two, i, id).map((p) => p.pass);
  assert.ok(!i.passes[1].activities.C);
  assert.deepEqual([of('A'), of('B'), of('C')], [[1], [2], [2]]);
});

test('editJournal: uma data alterada fica no histórico, de → para', () => {
  const i = add(blank(), { at: local(3), dayOnly: true }), id = journal(i)[0].id;
  const note = (args) => run(i, 'editJournal', Object.assign({ activity: 'A', id }, args)).log.at(-1).note;
  assert.equal(note({ at: local(4, 9) }), '2026-12-03 → ' + local(4, 9) + ' · Esclarecimentos pedidos');
  assert.equal(note({ text: 'Outro' }), 'Outro');
});

test('removeJournal: apaga só a entrada indicada; sem factos, a atividade sai do ficheiro', () => {
  const two = add(add(blank(), { text: 'um' }), { text: 'dois' });
  const [a, b] = journal(two);
  assert.notEqual(a.id, b.id);
  const one = run(two, 'removeJournal', { activity: 'A', id: a.id });
  assert.deepEqual(journal(one).map((e) => e.text), ['dois']);
  assert.equal(run(one, 'removeJournal', { activity: 'A', id: 'nada' }), one);
  const none = run(one, 'removeJournal', { activity: 'A', id: b.id });
  assert.equal(journal(none).length, 0);
  assert.ok(!('journal' in (none.activities.A || {})));
});

test('o diário sobrevive a concluir, reabrir e retrabalhar', () => {
  let i = add(blank());
  i = run(i, 'complete', { activity: 'A' });
  i = run(i, 'reopen', { activity: 'A' });
  assert.equal(journal(i).length, 1);
  i = run(run(i, 'complete', { activity: 'A' }), 'complete', { activity: 'B' });
  i = run(i, 'decide', { gateway: 'X', flow: 'X_A' });
  assert.equal(journal(i).length, 1);
});

test('atividade que saiu do workflow: o diário não é órfão e a limpeza não o apaga', () => {
  const gone = G.assemble([node('S', 'start'), node('B', 'activity'), node('E', 'end')], [flow('S', 'B'), flow('B', 'E')]);
  const i = add(blank());
  assert.deepEqual(E.derive(gone, wf, i).orphans, []);
  const done = run(i, 'complete', { activity: 'A' });
  assert.deepEqual(E.derive(gone, wf, done).orphans.map((o) => o.id), ['A']);
  const clean = E.actions.clearOrphans(gone, wf, done, { now: LATER });
  assert.equal(journal(clean).length, 1);
  assert.equal(clean.activities.A.done, '');
  assert.deepEqual(E.derive(gone, wf, clean).orphans, []);
});

test('ficheiro: ida e volta, por ordem de data', () => {
  const i = add(add(blank(), { text: 'com "aspas" e \\ barra', body: 'um\ndois "três" """', by: 'ana', byName: 'Ana' }), { text: 'segunda' });
  const text = serializeInstance(i);
  assert.match(text, /\[\[activities\.A\.journal\]\]\nid = "j/);
  assert.deepEqual(parseInstance(text).activities.A.journal, i.activities.A.journal);
  assert.equal(serializeInstance(parseInstance(text)), text);
  assert.ok(!serializeInstance(blank()).includes('journal'));
  const late = HEAD + '[[activities.A.journal]]\nid = "b"\nat = 2026-12-02T00:00:00Z\ntext = "depois"\n' +
    '[[activities.A.journal]]\nid = "a"\nat = 2026-12-01T00:00:00Z\ntext = "antes"\n';
  const out = serializeInstance(parseInstance(late));
  assert.ok(out.indexOf('antes') < out.indexOf('depois'));
});

test('ficheiro: entradas sem id, sem texto, repetidas ou de tipo errado ignoram-se', () => {
  const read = (extra) => parseInstance(HEAD + extra).activities.A;
  const entry = (s) => '[[activities.A.journal]]\n' + s + '\n';
  assert.ok(!('journal' in read('[activities.A]\njournal = "texto"\n')));
  assert.ok(!('journal' in read('[activities.A]\njournal = [1, "a"]\n')));
  assert.deepEqual(read(entry('text = "sem id"') + entry('id = "a"') + entry('id = "b"\ntext = "' + 'x'.repeat(400) + '"') + entry('id = "b"\ntext = "outra"'))
    .journal.map((e) => [e.id, e.text.length]), [['b', 300]]);
  assert.equal(read(entry('id = "__proto__"\ntext = "t"')).journal[0].id, '__proto__');
});
