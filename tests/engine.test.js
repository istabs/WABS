const test = require('node:test');
require('../app/js/i18n.js').setLang('pt'); // os testes verificam as mensagens em português
const assert = require('node:assert/strict');
const G = require('../app/js/bpmn-graph.js');
const E = require('../app/js/engine.js');
const { parseInstance, serializeInstance } = require('../app/js/toml-io.js');
const A = E.actions;

const NOW = '2026-12-01T10:00:00Z';
const LATER = '2026-12-01T11:00:00Z';
const KIND = { s: 'start', e: 'end', a: 'activity', x: 'xor', p: 'and', i: 'pass' };

// gr('S:s A:a E:e', 'S>A A>E')  — fluxo "X>Y" tem id "X_Y"; "X>Y=Nome" dá-lhe nome
function gr(nodes, flows, extra) {
  return G.assemble(
    nodes.split(/\s+/).map(s => {
      const [id, k] = s.split(':');
      return Object.assign({ id, kind: KIND[k], name: id }, (extra || {})[id]);
    }),
    flows.split(/\s+/).map(s => {
      const [st, name] = s.split('=');
      const [a, b] = st.split('>');
      return { id: a + '_' + b, source: a, target: b, name: name || '' };
    }));
}
const man = (id, required) => ({ id, label: id, uri: '', required: required !== false, dataObject: false });
// mode 'all': todos obrigatórios; 'none': nenhum obrigatório; array em 3.º arg: só esses são obrigatórios
const act = (mode, inputs, reqIds) => ({ name: '', inputs: (inputs || []).map(id => man(id, mode !== 'none' && (!reqIds || reqIds.includes(id)))) });
const wf = (acts) => ({ schema: 1, id: 'w', name: 'W', activities: acts || {} });
const chk = (...ids) => Object.fromEntries(ids.map(id => [id, { checked: true, at: NOW, uri: '', note: '', value: '' }]));
const D = { done: NOW };
function inst(acts, gws, extra) {
  return Object.assign({
    schema: 1, id: 'i', workflow: 'w', title: 'T', created: NOW, updated: NOW, cancelled: false, notes: '',
    gateways: gws || {},
    activities: Object.fromEntries(Object.entries(acts || {}).map(([k, v]) =>
      [k, Object.assign({ done: '', forced: false, skipped: false, checks: {} }, v)])),
    log: []
  }, extra);
}
const statuses = (d, ids) => Object.fromEntries(ids.map(id => [id, d.nodes[id].status]));
const lastAct = (i, k) => i.log.filter(e => e.event !== 'start').at(-1 - (k || 0));
const run = (g, w, i, name, args) => A[name](g, w, i, Object.assign({ now: LATER }, args));

/* ------------------------------ fluxo básico ------------------------------ */

test('sequência S→A→B→E', () => {
  const g = gr('S:s A:a B:a E:e', 'S>A A>B B>E');
  let d = E.derive(g, wf(), inst());
  assert.deepEqual(statuses(d, ['S', 'A', 'B', 'E']), { S: 'done', A: 'active', B: 'pending', E: 'pending' });
  assert.equal(d.status, 'active');
  assert.deepEqual(d.summary, { activities: 2, done: 0, active: ['A'] });

  d = E.derive(g, wf(), inst({ A: D }));
  assert.deepEqual(statuses(d, ['A', 'B', 'E']), { A: 'done', B: 'active', E: 'pending' });
  assert.ok(d.takenFlows.A_B && !d.takenFlows.B_E);

  d = E.derive(g, wf(), inst({ A: D, B: D }));
  assert.equal(d.nodes.E.status, 'done');
  assert.equal(d.status, 'done');
});

test('XOR sem decisão aguarda; com decisão segue só o ramo escolhido', () => {
  const g = gr('S:s A:a X:x B:a C:a E:e', 'S>A A>X X>B=Sim X>C=Não B>E C>E');
  let d = E.derive(g, wf(), inst({ A: D }));
  assert.equal(d.nodes.X.status, 'active');
  assert.equal(d.nodes.X.awaitingDecision, true);
  assert.equal(d.nodes.B.status, 'pending');
  assert.equal(d.status, 'active');

  const i2 = run(g, wf(), inst({ A: D }), 'decide', { gateway: 'X', flow: 'X_C' });
  assert.equal(i2.gateways.X, 'X_C');
  assert.equal(lastAct(i2).event, 'decide');
  d = E.derive(g, wf(), i2);
  assert.deepEqual(statuses(d, ['X', 'B', 'C']), { X: 'done', B: 'pending', C: 'active' });

  assert.throws(() => run(g, wf(), i2, 'decide', { gateway: 'X', flow: 'X_B' }), /aguardar/);
  assert.throws(() => run(g, wf(), inst(), 'decide', { gateway: 'X', flow: 'X_B' }), /aguardar/);
  assert.throws(() => run(g, wf(), inst({ A: D }), 'decide', { gateway: 'X', flow: 'A_X' }), /não sai/);
});

test('XOR com uma só saída passa sem decisão', () => {
  const g = gr('S:s X:x A:a', 'S>X X>A');
  assert.equal(E.derive(g, wf(), inst()).nodes.A.status, 'active');
});

test('AND fork/join', () => {
  const g = gr('S:s F:p A:a B:a J:p C:a E:e', 'S>F F>A F>B A>J B>J J>C C>E');
  let d = E.derive(g, wf(), inst());
  assert.deepEqual(statuses(d, ['A', 'B', 'J']), { A: 'active', B: 'active', J: 'pending' });
  assert.deepEqual(d.summary.active, ['A', 'B']);

  d = E.derive(g, wf(), inst({ A: D }));
  assert.deepEqual(statuses(d, ['A', 'B', 'J', 'C']), { A: 'done', B: 'active', J: 'waiting', C: 'pending' });

  d = E.derive(g, wf(), inst({ A: D, B: D }));
  assert.deepEqual(statuses(d, ['J', 'C']), { J: 'done', C: 'active' });
});

/* ------------------------------ retrabalho ------------------------------ */

test('ciclo com retrabalho: decidir voltar reabre as atividades do ciclo', () => {
  const g = gr('S:s A:a B:a X:x C:a E:e', 'S>A A>B B>X X>A=Não X>C=Sim C>E');
  const w = wf({ A: act('all', ['a1']) });
  const i0 = inst({ A: { done: NOW, checks: chk('a1') }, B: D });
  assert.equal(E.derive(g, w, i0).nodes.X.awaitingDecision, true);

  const i1 = run(g, w, i0, 'decide', { gateway: 'X', flow: 'X_A' });
  assert.equal(i1.activities.A.done, '');
  assert.ok(i1.activities.A.checks.a1.checked, 'mantém os checks');
  assert.equal(i1.activities.B, undefined, 'B sem factos é removida');
  assert.equal(i1.gateways.X, undefined, 'decisão de retrabalho não é gravada');
  assert.deepEqual(lastAct(i1), { at: LATER, event: 'rework', element: 'X', note: 'X_A' });

  let d = E.derive(g, w, i1);
  assert.deepEqual(statuses(d, ['A', 'B', 'X']), { A: 'active', B: 'pending', X: 'pending' });

  // segunda volta e saída pelo "Sim"
  let i2 = run(g, w, i1, 'complete', { activity: 'A' });
  i2 = run(g, w, i2, 'complete', { activity: 'B' });
  i2 = run(g, w, i2, 'decide', { gateway: 'X', flow: 'X_C' });
  d = E.derive(g, w, i2);
  assert.equal(d.nodes.C.status, 'active');
});

test('retrabalho apaga decisões de gateways dentro do ciclo, mas não fora', () => {
  const g = gr('S:s X0:x P:a Q:a A:a Y:x B:a X:x E:e',
    'S>X0 X0>P X0>Q P>A Q>A A>Y Y>B Y>A B>X X>A X>E');
  const w = wf();
  const i0 = inst({ P: D, A: D, B: D }, { X0: 'X0_P', Y: 'Y_B' });
  const i1 = run(g, w, i0, 'decide', { gateway: 'X', flow: 'X_A' });
  assert.equal(i1.gateways.Y, undefined);
  assert.equal(i1.gateways.X0, 'X0_P');
  assert.ok(i1.activities.P.done);
  assert.equal(i1.activities.A, undefined);
});

test('decidir para nó já alcançado que não está em ciclo grava a decisão normalmente', () => {
  const g = gr('S:s F:p A:a X:x E:e E2:e', 'S>F F>A F>X X>A X>E2 A>E');
  const i1 = run(g, wf(), inst(), 'decide', { gateway: 'X', flow: 'X_A' });
  assert.equal(i1.gateways.X, 'X_A');
  assert.equal(lastAct(i1).event, 'decide');
});

test('decisão de retorno escrita à mão não cria ciclo infinito', () => {
  const g = gr('S:s A:a X:x E:e', 'S>A A>X X>A X>E');
  const d = E.derive(g, wf(), inst({ A: D }, { X: 'X_A' }));
  assert.equal(d.nodes.A.status, 'done');
  assert.equal(d.status, 'stuck');
});

/* ------------------------------ condições ------------------------------ */

test('condições: none, any, all, min', () => {
  const g = gr('S:s A:a E:e', 'S>A A>E');
  const cases = [
    [act('none'), [], true],
    [act('none', ['a', 'b']), [], true],
    [act('all', ['a', 'b'], ['b']), [], false],
    [act('all', ['a', 'b'], ['b']), ['b'], true],
    [act('all', ['a', 'b'], ['b']), ['a'], false],
    [act('all', ['a', 'b']), ['a'], false],
    [act('all', ['a', 'b']), ['a', 'b'], true],
    [act('all', []), [], true],
    [act('all', ['a', 'b', 'c'], ['a', 'c']), ['a'], false],
    [act('all', ['a', 'b', 'c'], ['a', 'c']), ['a', 'c'], true],
  ];
  for (const [cfg, checked, ok] of cases) {
    const d = E.derive(g, wf({ A: cfg }), inst({ A: { checks: chk(...checked) } }));
    assert.equal(d.nodes.A.ruleOk, ok, JSON.stringify(cfg.inputs.map(i => i.required)) + ' ' + checked.join(','));
    assert.equal(d.nodes.A.checked, checked.length);
  }
  assert.equal(E.ruleText(1, 3), 'Obrigatórios: 1/3 marcados');
  assert.equal(E.ruleText(0, 0), 'Sem entregáveis obrigatórios');
});

test('checks desmarcados não contam', () => {
  const g = gr('S:s A:a', 'S>A');
  const d = E.derive(g, wf({ A: act('all', ['a']) }), inst({ A: { checks: { a: { checked: false, at: '', uri: 'x', note: '', value: '' } } } }));
  assert.equal(d.nodes.A.checked, 0);
  assert.equal(d.nodes.A.ruleOk, false);
});

test('Data Objects ligados contam como entradas', () => {
  const g = gr('S:s A:a', 'S>A', { A: { dataInputs: [{ id: 'DO1', name: 'Formulário' }] } });
  const w = wf({ A: act('all', ['a']) });
  let d = E.derive(g, w, inst({ A: { checks: chk('a') } }));
  assert.equal(d.nodes.A.total, 2);
  assert.equal(d.nodes.A.ruleOk, false);
  assert.equal(d.nodes.A.inputs[1].label, 'Formulário');
  d = E.derive(g, w, inst({ A: { checks: chk('a', 'DO1') } }));
  assert.equal(d.nodes.A.ruleOk, true);
});

/* ------------------------------ ações ------------------------------ */

test('toggleCheck, setCheckUri, setCheckNote', () => {
  const g = gr('S:s A:a B:a', 'S>A A>B');
  const w = wf({ A: act('all', ['a']), B: act('all', ['b']) });
  let i = run(g, w, inst(), 'toggleCheck', { activity: 'A', input: 'a' });
  assert.deepEqual(i.activities.A.checks.a, { checked: true, at: LATER, uri: '', note: '', value: '' });
  assert.deepEqual(lastAct(i), { at: LATER, event: 'check', element: 'A', note: 'a' });
  assert.equal(i.updated, LATER);

  i = run(g, w, i, 'toggleCheck', { activity: 'A', input: 'a' });
  assert.equal(i.activities.A.checks.a.checked, false);
  assert.equal(i.activities.A.checks.a.at, '');
  assert.equal(lastAct(i).event, 'uncheck');

  i = run(g, w, i, 'toggleCheck', { activity: 'A', input: 'a', checked: true });
  i = run(g, w, i, 'toggleCheck', { activity: 'A', input: 'a', checked: true });
  assert.equal(i.activities.A.checks.a.checked, true);

  // permitido em atividade pendente (documento chega cedo)
  i = run(g, w, i, 'toggleCheck', { activity: 'B', input: 'b' });
  assert.equal(i.activities.B.checks.b.checked, true);

  const n = i.log.length;
  i = run(g, w, i, 'setCheckUri', { activity: 'A', input: 'a', value: 'https://x' });
  i = run(g, w, i, 'setCheckNote', { activity: 'A', input: 'a', value: 'nota' });
  assert.equal(i.activities.A.checks.a.uri, 'https://x');
  assert.equal(i.activities.A.checks.a.note, 'nota');
  assert.equal(i.log.length, n + 2, 'URI e nota ficam no histórico');
  assert.deepEqual(lastAct(i, 1), { at: LATER, event: 'uri', element: 'A', note: 'a: https://x' });
  assert.equal(lastAct(i).event, 'note');
  i = run(g, w, i, 'setNotes', { notes: 'olá' });
  assert.equal(lastAct(i).event, 'notes');
  i = run(g, w, i, 'setDescription', { description: ' resumo ' });
  assert.equal(i.description, 'resumo');
  assert.equal(lastAct(i).event, 'description');

  assert.throws(() => run(g, w, i, 'toggleCheck', { activity: 'A', input: 'zz' }), /inexistente/);
  assert.throws(() => run(g, w, i, 'toggleCheck', { activity: 'Q', input: 'a' }), /inexistente/);
  const done = run(g, w, i, 'complete', { activity: 'A' });
  assert.throws(() => run(g, w, done, 'toggleCheck', { activity: 'A', input: 'a' }), /reabra/);
  assert.throws(() => run(g, w, done, 'setCheckUri', { activity: 'A', input: 'a', value: 'y' }), /reabra/);
});

test('ações não alteram a instância original', () => {
  const g = gr('S:s A:a', 'S>A');
  const w = wf({ A: act('all', ['a']) });
  const i0 = inst();
  const before = JSON.stringify(i0);
  run(g, w, i0, 'toggleCheck', { activity: 'A', input: 'a' });
  assert.equal(JSON.stringify(i0), before);
});

test('complete exige atividade ativa e condição cumprida', () => {
  const g = gr('S:s A:a B:a', 'S>A A>B');
  const w = wf({ A: act('all', ['a']) });
  assert.throws(() => run(g, w, inst(), 'complete', { activity: 'A' }), /condição/);
  assert.throws(() => run(g, w, inst(), 'complete', { activity: 'B' }), /ativa/);
  const i = run(g, w, inst({ A: { checks: chk('a') } }), 'complete', { activity: 'A' });
  assert.equal(i.activities.A.done, LATER);
  assert.equal(lastAct(i).event, 'complete');
  assert.equal(E.derive(g, w, i).nodes.B.status, 'active');
});

test('force, skip e reopen', () => {
  const g = gr('S:s A:a B:a E:e', 'S>A A>B B>E');
  const w = wf({ A: act('all', ['a']) });
  assert.throws(() => run(g, w, inst(), 'force', { activity: 'A', note: '  ' }), /justificação/);

  let i = run(g, w, inst(), 'force', { activity: 'A', note: 'urgente' });
  assert.deepEqual(i.activities.A, { done: LATER, forced: true, skipped: false, checks: {} });
  assert.deepEqual(lastAct(i), { at: LATER, event: 'force', element: 'A', note: 'urgente' });
  let d = E.derive(g, w, i);
  assert.equal(d.nodes.A.status, 'done');
  assert.equal(d.nodes.A.forced, true);
  assert.equal(d.nodes.A.stale, false, 'forçada não fica stale');

  // saltar uma atividade ainda pendente: fica concluída antecipadamente
  const j = run(g, w, inst(), 'skip', { activity: 'B', note: 'não se aplica' });
  d = E.derive(g, w, j);
  assert.equal(d.nodes.B.status, 'pending');
  assert.equal(d.nodes.B.ahead, true);
  assert.equal(d.nodes.B.skipped, true);
  assert.equal(lastAct(j).event, 'skip');

  assert.throws(() => run(g, w, i, 'force', { activity: 'A', note: 'x' }), /já está concluída/);
  i = run(g, w, i, 'reopen', { activity: 'A' });
  assert.deepEqual(i.activities.A, { done: '', forced: false, skipped: false, checks: {}, started: LATER }, 'só fica o início');
  assert.equal(lastAct(i).event, 'reopen');
  assert.equal(E.derive(g, w, i).nodes.A.status, 'active');
  assert.throws(() => run(g, w, i, 'reopen', { activity: 'A' }), /não está concluída/);

  // reopen mantém os checks
  let k = run(g, w, inst({ A: { checks: chk('a') } }), 'complete', { activity: 'A' });
  k = run(g, w, k, 'reopen', { activity: 'A' });
  assert.equal(k.activities.A.checks.a.checked, true);
  assert.equal(k.activities.A.done, '');
});

test('cancelar e reativar', () => {
  const g = gr('S:s A:a', 'S>A');
  const w = wf({ A: act('all', ['a']) });
  const c = run(g, w, inst(), 'cancel', { note: 'desistiu' });
  assert.equal(c.cancelled, true);
  assert.equal(E.derive(g, w, c).status, 'cancelled');
  assert.throws(() => run(g, w, c, 'toggleCheck', { activity: 'A', input: 'a' }), /cancelada/);
  assert.throws(() => run(g, w, c, 'cancel', {}), /cancelada/);
  const r = run(g, w, c, 'reactivate', {});
  assert.equal(r.cancelled, false);
  assert.deepEqual(r.log.map(e => e.event).filter(e => e !== 'start'), ['cancel', 'reactivate']);
  assert.throws(() => run(g, w, r, 'reactivate', {}), /não está cancelada/);
});

/* ------------------------------ estado da instância ------------------------------ */

test('stuck: junção paralela à espera de ramo cortado por XOR', () => {
  const g = gr('S:s X:x A:a B:a J:p E:e', 'S>X X>A X>B A>J B>J J>E');
  const d = E.derive(g, wf(), inst({ A: D }, { X: 'X_A' }));
  assert.equal(d.nodes.J.status, 'waiting');
  assert.equal(d.status, 'stuck');
  assert.ok(d.warnings.some(w => w.element === 'J'));
});

test('stuck: diagrama sem evento de início', () => {
  const g = gr('A:a E:e', 'A>E');
  const d = E.derive(g, wf(), inst());
  assert.equal(d.status, 'stuck');
  assert.ok(d.warnings.some(w => /início/.test(w.message)));
});

/* ------------------------------ propagação de alterações ao workflow ------------------------------ */

test('propagação: nova atividade antes do ponto atual', () => {
  const g1 = gr('S:s A:a B:a E:e', 'S>A A>B B>E');
  const g2 = gr('S:s A:a X:a B:a E:e', 'S>A A>X X>B B>E');
  const i1 = inst({ A: D });
  const i2 = inst({ A: D, B: D });
  assert.equal(E.derive(g1, wf(), i2).status, 'done');

  let d = E.derive(g2, wf(), i1);
  assert.deepEqual(statuses(d, ['A', 'X', 'B']), { A: 'done', X: 'active', B: 'pending' });
  d = E.derive(g2, wf(), i2);
  assert.deepEqual(statuses(d, ['X', 'B']), { X: 'active', B: 'pending' });
  assert.equal(d.nodes.B.ahead, true);
  assert.equal(d.status, 'active');
});

test('propagação: atividade removida deixa factos órfãos e o fluxo segue', () => {
  const g2 = gr('S:s A:a X:a B:a E:e', 'S>A A>X X>B B>E');
  const g1 = gr('S:s A:a B:a E:e', 'S>A A>B B>E');
  const i = inst({ A: D, X: D });
  assert.equal(E.derive(g2, wf(), i).nodes.B.status, 'active');
  const d = E.derive(g1, wf(), i);
  assert.equal(d.nodes.B.status, 'active');
  assert.deepEqual(d.orphans, [{ kind: 'activity', id: 'X' }]);
  // desfazer a alteração recupera o estado
  assert.deepEqual(E.derive(g2, wf(), i).orphans, []);
});

test('propagação: entrada acrescentada deixa concluída com aviso stale', () => {
  const g = gr('S:s B:a E:e', 'S>B B>E');
  const i = inst({ B: { done: NOW, checks: chk('b1', 'b2') } });
  assert.equal(E.derive(g, wf({ B: act('all', ['b1', 'b2']) }), i).nodes.B.stale, false);
  const d = E.derive(g, wf({ B: act('all', ['b1', 'b2', 'b3']) }), i);
  assert.equal(d.nodes.B.status, 'done');
  assert.equal(d.nodes.B.stale, true);
  assert.equal(d.nodes.B.total, 3);
  assert.equal(d.status, 'done');
});

test('propagação: entrada removida e condição alterada são reavaliadas', () => {
  const g = gr('S:s B:a E:e', 'S>B B>E');
  const i = inst({ B: { checks: chk('b1') } });
  assert.equal(E.derive(g, wf({ B: act('all', ['b1', 'b2']) }), i).nodes.B.ruleOk, false);
  assert.equal(E.derive(g, wf({ B: act('all', ['b1']) }), i).nodes.B.ruleOk, true);
  assert.equal(E.derive(g, wf({ B: act('none', ['b1', 'b2']) }), i).nodes.B.ruleOk, true);

  // check de entrada removida fica órfão e deixa de contar
  const d = E.derive(g, wf({ B: act('all', ['b2']) }), i);
  assert.equal(d.nodes.B.ruleOk, false);
  assert.deepEqual(d.orphans, [{ kind: 'check', activity: 'B', id: 'b1' }]);
});

test('propagação: renomear, mudar tipo ou mover não altera o estado', () => {
  const g1 = gr('S:s A:a B:a E:e', 'S>A A>B B>E');
  const g2 = gr('S:s A:a B:a E:e', 'S>A A>B B>E', { A: { name: 'Outro nome', type: 'userTask' } });
  const i = inst({ A: D });
  const strip = d => JSON.stringify(Object.values(d.nodes).map(n => [n.id, n.status, n.ruleOk]));
  assert.equal(strip(E.derive(g1, wf(), i)), strip(E.derive(g2, wf(), i)));
});

test('propagação: apagar e recriar elemento (id novo) deixa o estado antigo órfão', () => {
  const g2 = gr('S:s A2:a E:e', 'S>A2 A2>E');
  const d = E.derive(g2, wf(), inst({ A: D }));
  assert.equal(d.nodes.A2.status, 'active');
  assert.deepEqual(d.orphans, [{ kind: 'activity', id: 'A' }]);
});

test('órfãos de gateway e limpeza', () => {
  const g = gr('S:s X:x B:a C:a', 'S>X X>B X>C');
  const i = inst({ Old: D, B: { checks: chk('gone') } }, { X: 'X_Old', Z: 'Z_1' });
  const d = E.derive(g, wf(), i);
  assert.equal(d.nodes.X.awaitingDecision, true);
  assert.deepEqual(d.orphans, [
    { kind: 'activity', id: 'Old' },
    { kind: 'check', activity: 'B', id: 'gone' },
    { kind: 'gateway', id: 'X' },
    { kind: 'gateway', id: 'Z' }
  ]);
  const c = run(g, wf(), i, 'clearOrphans', {});
  assert.deepEqual(c.activities, {});
  assert.deepEqual(c.gateways, {});
  assert.equal(lastAct(c).event, 'cleanup');
  assert.deepEqual(E.derive(g, wf(), c).orphans, []);
  assert.equal(run(g, wf(), c, 'clearOrphans', {}), c, 'sem órfãos devolve a mesma instância');
});

test('reopenDecision apaga a decisão e o gateway volta a aguardar', () => {
  const g = gr('S:s X:x B:a C:a', 'S>X X>B X>C');
  const i0 = inst({}, { X: 'X_B' });
  assert.equal(E.derive(g, wf(), i0).nodes.B.status, 'active');
  const i1 = run(g, wf(), i0, 'reopenDecision', { gateway: 'X' });
  assert.equal(i1.gateways.X, undefined);
  assert.deepEqual(lastAct(i1), { at: LATER, event: 'undecide', element: 'X', note: 'X_B' });
  const d = E.derive(g, wf(), i1);
  assert.equal(d.nodes.X.awaitingDecision, true);
  assert.equal(d.nodes.B.status, 'pending');
  assert.throws(() => run(g, wf(), i1, 'reopenDecision', { gateway: 'X' }), /sem decisão|não tem decisão/);
  assert.throws(() => run(g, wf(), i1, 'reopenDecision', { gateway: 'B' }), /inexistente/);
  // pode decidir de novo
  assert.equal(run(g, wf(), i1, 'decide', { gateway: 'X', flow: 'X_C' }).gateways.X, 'X_C');
});

/* ------------------------------ impacto ------------------------------ */

test('impact: lista só as instâncias que mudam, com texto legível', () => {
  const g1 = gr('S:s A:a B:a E:e', 'S>A A>B B>E');
  const g2 = gr('S:s A:a X:a B:a E:e', 'S>A A>X X>B B>E');
  const its = [
    { id: 'i1', title: 'Uma', inst: inst({ A: D }) },
    { id: 'i2', title: 'Duas', inst: inst({ A: D, B: D }) },
    { id: 'i3', title: 'Tres', inst: inst({}) },
  ];
  const r = E.impact(g1, wf(), g2, wf(), its, { active: 'Em curso', done: 'Concluída' });
  assert.deepEqual(r.map(x => x.id), ['i1', 'i2']);
  assert.ok(r[0].changes.includes('Passa a ativa: X') && r[0].changes.includes('Deixa de estar ativa: B'));
  assert.ok(r[1].changes.includes('Estado: Concluída → Em curso'));
});

test('impact: órfãos novos e condição já não cumprida', () => {
  const g = gr('S:s A:a B:a E:e', 'S>A A>B B>E');
  const its = [{ id: 'i', title: 'T', inst: inst({ A: { done: NOW, checks: chk('a1', 'a2') } }) }];
  const wOld = wf({ A: act('all', ['a1', 'a2']) });
  const r1 = E.impact(g, wOld, g, wf({ A: act('all', ['a1', 'a2', 'a3']) }), its);
  assert.deepEqual(r1[0].changes, ['Concluída(s) sem cumprir a nova condição: A']);
  const r2 = E.impact(g, wOld, g, wf({ A: act('all', ['a1']) }), its);
  assert.deepEqual(r2[0].changes, ['1 registo(s) passam a órfão(s)']);
  assert.deepEqual(E.impact(g, wOld, g, wOld, its), []);
});

test('início das atividades é registado e alimenta o cronograma', () => {
  const g = gr('S:s A:a B:a E:e', 'S>A A>B B>E');
  const w = wf({ A: act('none', []), B: act('none', []) });
  let i = E.stamp(g, w, inst(), NOW);
  assert.deepEqual(i.log.at(-1), { at: NOW, event: 'start', element: 'A', note: '' });
  assert.equal(E.stamp(g, w, i, LATER), i, 'idempotente');
  i = run(g, w, i, 'complete', { activity: 'A' });
  assert.deepEqual(i.log.slice(-2).map(e => [e.event, e.element, e.at]), [['complete', 'A', LATER], ['start', 'B', LATER]]);
  i = run(g, w, i, 'reopen', { activity: 'A' });
  assert.equal(i.log.filter(e => e.event === 'start' && e.element === 'A').length, 2, 'reabrir inicia novo segmento');
  const tl = E.timeline(g, w, i, '2026-12-01T12:00:00Z');
  const a = tl.rows.find(r => r.id === 'A');
  assert.deepEqual(a.segments.map(x => [x.start, x.end, x.kind]), [[NOW, '', '']]);
});

test('setCheckValue valida pelo tipo e fica no histórico', () => {
  const g = gr('S:s A:a', 'S>A');
  const w = wf({ A: { name: 'A', inputs: [{ id: 'd', label: 'D', uri: '', link: false, type: 'date', dataObject: false }, { id: 'm', label: 'M', uri: '', link: false, type: 'money', dataObject: false }] } });
  let i = run(g, w, inst(), 'setCheckValue', { activity: 'A', input: 'd', value: '2026-12-02' });
  i = run(g, w, i, 'setCheckValue', { activity: 'A', input: 'm', value: '1.234,5' });
  assert.equal(i.activities.A.checks.d.value, '2026-12-02');
  assert.equal(i.activities.A.checks.m.value, '1234.50');
  assert.deepEqual(lastAct(i), { at: LATER, event: 'value', element: 'A', note: 'm: 1234.50' });
  assert.throws(() => run(g, w, i, 'setCheckValue', { activity: 'A', input: 'd', value: 'ontem' }), /Data inválida/);
  assert.throws(() => run(g, w, i, 'setCheckValue', { activity: 'A', input: 'm', value: 'x' }), /inválido/);
});

test('tipos lista e checklist: validação, ordem das opções e histórico', () => {
  const g = gr('S:s A:a', 'S>A');
  const w = wf({ A: { name: 'A', inputs: [
    { id: 'l', label: 'L', uri: '', link: false, type: 'list', options: ['x', 'y'], dataObject: false },
    { id: 'c', label: 'C', uri: '', link: false, type: 'checklist', options: ['a', 'b', 'c'], dataObject: false }] } });
  let i = run(g, w, inst(), 'setCheckValue', { activity: 'A', input: 'l', value: 'y' });
  assert.equal(i.activities.A.checks.l.value, 'y');
  assert.throws(() => run(g, w, i, 'setCheckValue', { activity: 'A', input: 'l', value: 'z' }), /Opção inválida/);
  i = run(g, w, i, 'setCheckValue', { activity: 'A', input: 'c', value: ['c', 'a', 'a'] });
  assert.deepEqual(i.activities.A.checks.c.values, ['a', 'c']);
  assert.deepEqual(lastAct(i), { at: LATER, event: 'value', element: 'A', note: 'c: a; c' });
  assert.throws(() => run(g, w, i, 'setCheckValue', { activity: 'A', input: 'c', value: ['q'] }), /Opção inválida/);
  assert.equal(run(g, w, i, 'setCheckValue', { activity: 'A', input: 'c', value: ['a', 'c'] }), i, 'sem alteração');
});

test('setDone edita a data de conclusão, regista e atualiza o cronograma', () => {
  const g = gr('S:s A:a E:e', 'S>A A>E');
  const w = wf({ A: act('none', []) });
  let i = E.stamp(g, w, inst(), NOW);
  assert.throws(() => run(g, w, i, 'setDone', { activity: 'A', at: LATER }), /não está concluída/);
  i = run(g, w, i, 'complete', { activity: 'A' });
  const NEW = '2026-12-01T10:30:00Z';
  i = run(g, w, i, 'setDone', { activity: 'A', at: NEW });
  assert.equal(i.activities.A.done, NEW);
  assert.deepEqual(lastAct(i), { at: LATER, event: 'redate', element: 'A', note: LATER + ' → ' + NEW });
  assert.equal(E.timeline(g, w, i, LATER).rows[0].segments[0].end, NEW);
  assert.throws(() => run(g, w, i, 'setDone', { activity: 'A', at: '2026-12-01T09:00:00Z' }), /anterior ao início/);
  assert.throws(() => run(g, w, i, 'setDone', { activity: 'A', at: 'ontem' }), /inválida/);
});

test('início e conclusão só com o dia: compara por dias e guarda a marca', () => {
  const g = gr('S:s A:a', 'S>A');
  const w = wf({});
  const noon = d => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).toISOString().replace('.000Z', 'Z');
  const local = h => new Date(2026, 11, 10, h).toISOString().replace('.000Z', 'Z');
  const day = noon(new Date(2026, 11, 10));
  let i = run(g, w, inst(), 'complete', { activity: 'A' });
  i = run(g, w, i, 'setStart', { activity: 'A', at: '2025-01-01T09:00:00Z' });   // recuar o início
  i = run(g, w, i, 'setDone', { activity: 'A', at: local(18) });
  i = run(g, w, i, 'setStart', { activity: 'A', at: local(15) });
  i = run(g, w, i, 'setDone', { activity: 'A', at: day, dayOnly: true });   // mesmo dia, 12:00 < 15:00: aceite
  assert.equal(i.activities.A.done, day);
  assert.equal(i.activities.A.doneDayOnly, true);
  assert.equal(E.derive(g, w, i).nodes.A.doneDayOnly, true);
  assert.match(i.log.filter(e => e.event === 'redate').pop().note, / → 2026-12-10$/);
  const seg = E.segments(i).pop();
  assert.equal(seg.endDayOnly, true);
  assert.throws(() => run(g, w, i, 'setStart', { activity: 'A', at: noon(new Date(2026, 11, 11)), dayOnly: true }), /posterior|after/i);
  i = run(g, w, i, 'setDone', { activity: 'A', at: local(16) });
  assert.equal(i.activities.A.doneDayOnly, undefined, 'indicar a hora retira a marca');
  i = run(g, w, i, 'setStart', { activity: 'A', at: day, dayOnly: true });
  i = run(g, w, i, 'reopen', { activity: 'A' });
  assert.equal(i.activities.A.startedDayOnly, true, 'reabrir mantém o início só com dia');
});

test('cronograma ordenado pela sequência do fluxo, não pela ordem do documento', () => {
  // documento: C, B, D, A; fluxo: A, depois os ramos B e C, depois D (com um ciclo de D para A)
  const g = gr('S:s C:a B:a D:a P:p J:p A:a', 'S>A A>P P>B P>C B>J C>J J>D D>A');
  let i = inst();
  ['A', 'B', 'C', 'D'].forEach(id => { i = run(g, wf({}), i, 'complete', { activity: id }); });
  assert.deepEqual(E.timeline(g, wf({}), i, LATER).rows.map(r => r.id), ['A', 'B', 'C', 'D']);
});

test('reabrir e concluir: mantém o início, e a conclusão só muda se os entregáveis mudarem', () => {
  const g = gr('S:s A:a E:e', 'S>A A>E');
  const w = wf({ A: act('all', ['a']) });
  const at = h => ({ now: `2026-12-02T${h}:00:00Z` });
  let i = E.stamp(g, w, inst(), NOW);
  i = run(g, w, i, 'toggleCheck', { activity: 'A', input: 'a' });
  i = run(g, w, i, 'complete', { activity: 'A', ...at('10') });
  const done = i.activities.A.done;
  i = run(g, w, i, 'reopen', { activity: 'A', ...at('11') });
  i = run(g, w, i, 'setCheckUri', { activity: 'A', input: 'a', value: 'x' });
  i = run(g, w, i, 'setCheckUri', { activity: 'A', input: 'a', value: '' });
  i = run(g, w, parseInstance(serializeInstance(i)), 'complete', { activity: 'A', ...at('12') });
  assert.equal(i.activities.A.done, done, 'sem alterações, mesmo depois de gravar e ler');
  assert.equal(E.startOf(i, 'A'), NOW);
  i = run(g, w, i, 'reopen', { activity: 'A', ...at('13') });
  i = run(g, w, i, 'setCheckUri', { activity: 'A', input: 'a', value: 'y' });
  i = run(g, w, i, 'complete', { activity: 'A', ...at('14') });
  assert.equal(i.activities.A.done, at('14').now);
  assert.equal(E.startOf(i, 'A'), NOW);
  assert.equal(i.activities.A.reopenedDone, undefined);
});

test('cronograma: não mostra atividades saltadas nem iniciadas que deixaram de estar ativas', () => {
  const g = gr('S:s A:a B:a C:a E:e', 'S>A A>B B>C C>E');
  const w = wf({ A: act('none', []), B: act('none', []), C: act('none', []) });
  const ids = i => E.timeline(g, w, i, LATER).rows.map(r => r.id);
  let i = run(g, w, inst(), 'complete', { activity: 'A' });
  i = run(g, w, i, 'skip', { activity: 'B', note: 'não se aplica' });
  assert.deepEqual(ids(i), ['A', 'C'], 'B foi saltada; C está em curso');
  i = run(g, w, i, 'reopen', { activity: 'A' });
  assert.deepEqual(ids(i), ['A'], 'C voltou a aguardar sem ter sido realizada');
});

test('cronograma: ao mudar a decisão, o ramo que deixou de ser seguido desaparece', () => {
  const g = gr('S:s A:a X:x B:a J:x C:a E:e', 'S>A A>X X>B=Sim X>J=Não B>J J>C C>E');
  const w = wf({ A: act('none', []), B: act('none', []), C: act('none', []) });
  const ids = i => E.timeline(g, w, i, LATER).rows.map(r => r.id);
  let i = run(g, w, inst(), 'complete', { activity: 'A' });
  i = run(g, w, i, 'decide', { gateway: 'X', flow: 'X_B' });
  i = run(g, w, i, 'complete', { activity: 'B' });
  assert.deepEqual(ids(i), ['A', 'B', 'C']);
  i = run(g, w, i, 'reopenDecision', { gateway: 'X' });
  i = run(g, w, i, 'decide', { gateway: 'X', flow: 'X_J' });
  assert.deepEqual(ids(i), ['A', 'C']);
  assert.equal(i.activities.B.done, LATER, 'o registo mantém-se: volta a aparecer se a decisão voltar a ser Sim');
});

test('setStart edita o início, regista e atualiza o cronograma', () => {
  const g = gr('S:s A:a E:e', 'S>A A>E');
  const w = wf({ A: act('none', []) });
  let i = E.stamp(g, w, inst(), NOW);
  const NEW = '2026-12-01T09:30:00Z';
  i = run(g, w, i, 'setStart', { activity: 'A', at: NEW });
  assert.equal(E.startOf(i, 'A'), NEW);
  assert.deepEqual(lastAct(i), { at: LATER, event: 'redate_start', element: 'A', note: NOW + ' → ' + NEW });
  assert.equal(E.timeline(g, w, i, LATER).rows[0].segments[0].start, NEW);
  assert.throws(() => run(g, w, i, 'setStart', { activity: 'A', at: 'x' }), /inválida/);
  i = run(g, w, i, 'complete', { activity: 'A' });
  assert.throws(() => run(g, w, i, 'setStart', { activity: 'A', at: '2026-12-01T12:00:00Z' }), /posterior/);
  assert.throws(() => run(g, w, i, 'setDone', { activity: 'A', at: '2026-12-01T09:00:00Z' }), /anterior ao início/);
  i = run(g, w, i, 'reopen', { activity: 'A' });
  assert.equal(E.startOf(i, 'A'), NEW, 'reabrir mantém o início');
});

test('eventos de fronteira: disparo manual, interrompente e não interrompente', () => {
  const mk = (interrupting) => {
    const g = gr('S:s A:a B:a C:a E:e', 'S>A A>B B>E');
    g.nodes.T = { id: 'T', kind: 'boundary', type: 'boundaryEvent', name: 'prazo', incoming: [], outgoing: ['T_C'], dataInputs: [], attachedTo: 'A', interrupting, trigger: 'timer' };
    g.flows.T_C = { id: 'T_C', source: 'T', target: 'C', name: '' };
    g.nodes.C.incoming.push('T_C'); g.nodes.C.outgoing = ['C_E'];
    g.flows.C_E = { id: 'C_E', source: 'C', target: 'E', name: '' };
    g.nodes.E.incoming.push('C_E');
    return g;
  };
  const w = wf({ A: act('none', []), B: act('none', []), C: act('none', []) });
  // não interrompente: A continua ativa e C passa a ativa
  let g = mk(false), i = E.stamp(g, w, inst(), NOW);
  let d = E.derive(g, w, i);
  assert.equal(d.nodes.T.armed, true);
  i = run(g, w, i, 'fireBoundary', { event: 'T', note: 'n' });
  d = E.derive(g, w, i);
  assert.equal(d.nodes.A.status, 'active'); assert.equal(d.nodes.C.status, 'active'); assert.equal(d.nodes.T.status, 'done');
  assert.throws(() => run(g, w, i, 'fireBoundary', { event: 'T' }), /já foi disparado/);
  assert.deepEqual(lastAct(i), { at: LATER, event: 'boundary', element: 'T', note: 'n' });
  // reabrir/concluir limpa-se com reopen
  const done = run(g, w, i, 'complete', { activity: 'A' });
  assert.throws(() => run(g, w, done, 'fireBoundary', { event: 'T' }), /já foi/);
  // interrompente: A termina sem seguir B; C ativa
  g = mk(true); i = E.stamp(g, w, inst(), NOW);
  i = run(g, w, i, 'fireBoundary', { event: 'T' });
  d = E.derive(g, w, i);
  assert.equal(d.nodes.A.status, 'done'); assert.equal(d.nodes.A.interrupted, true);
  assert.equal(d.nodes.B.status, 'pending'); assert.equal(d.nodes.C.status, 'active');
  assert.ok(i.log.some(e => e.event === 'interrupt' && e.element === 'A'));
  assert.equal(E.timeline(g, w, i, LATER).rows[0].segments[0].kind, 'interrupt');
  i = run(g, w, i, 'reopen', { activity: 'A' });
  assert.equal(E.derive(g, w, i).nodes.T.armed, true, 'reabrir rearma o evento');
  // só com a atividade ativa
  g = mk(false);
  assert.throws(() => run(g, w, run(g, w, inst(), 'complete', { activity: 'A' }), 'fireBoundary', { event: 'T' }), /só pode ser disparado/);
});

test('label (bool) tem caixa, conta para a condição e aceita URI', () => {
  const g = gr('S:s A:a', 'S>A');
  const w = wf({ A: { name: 'A', inputs: [
    { id: 'l', label: 'Ver instruções', uri: 'https://x', link: true, type: 'bool', dataObject: false }] } });
  let i = inst();
  assert.equal(E.derive(g, w, i).nodes.A.ruleOk, false);
  i = run(g, w, i, 'setCheckUri', { activity: 'A', input: 'l', value: 'https://doc' });
  i = run(g, w, i, 'toggleCheck', { activity: 'A', input: 'l' });
  assert.equal(E.derive(g, w, i).nodes.A.ruleOk, true);
});

test('setCheckValue respeita os limites de número/dinheiro', () => {
  const g = gr('S:s A:a', 'S>A');
  const w = wf({ A: { name: 'A', inputs: [{ id: 'm', label: 'M', uri: '', link: false, type: 'money', min: 10, max: 100, required: true, dataObject: false }] } });
  assert.throws(() => run(g, w, inst(), 'setCheckValue', { activity: 'A', input: 'm', value: '5' }), /pelo menos/);
  assert.throws(() => run(g, w, inst(), 'setCheckValue', { activity: 'A', input: 'm', value: '100,01' }), /no máximo/);
  const i = run(g, w, inst(), 'setCheckValue', { activity: 'A', input: 'm', value: '50' });
  assert.equal(i.activities.A.checks.m.value, '50.00');
});

test('setCheckValue aceita dinheiro fora dos limites quando só avisam', () => {
  const g = gr('S:s A:a', 'S>A');
  const w = wf({ A: { name: 'A', inputs: [{ id: 'm', label: 'M', uri: '', link: false, type: 'money', min: 10, max: 100, limits: 'warn', required: true, dataObject: false }] } });
  assert.equal(run(g, w, inst(), 'setCheckValue', { activity: 'A', input: 'm', value: '5' }).activities.A.checks.m.value, '5.00');
  assert.equal(run(g, w, inst(), 'setCheckValue', { activity: 'A', input: 'm', value: '100,01' }).activities.A.checks.m.value, '100.01');
  assert.throws(() => run(g, w, inst(), 'setCheckValue', { activity: 'A', input: 'm', value: 'abc' }), /inválido|Invalid/i);
});

test('fórmulas: valor calculado a partir de variáveis, encadeado e substituível à mão', () => {
  const g = gr('S:s A:a B:a', 'S>A A>B');
  const inp = (id, o) => Object.assign({ id, label: id, uri: '', link: false, type: 'date', required: false, dataObject: false }, o);
  const w = wf({
    A: { name: 'A', inputs: [inp('ini', { variable: 'data-início' }), inp('prazo', { variable: 'prazo-propostas' })] },
    B: { name: 'B', inputs: [inp('esc', { variable: 'esclarecimentos', formula: '$data-início + ($prazo-propostas - $data-início) / 3' }),
                             inp('dobro', { type: 'number', formula: '$esclarecimentos - $data-início' })] }
  });
  let i = run(g, w, inst(), 'setCheckValue', { activity: 'A', input: 'ini', value: '2026-01-01' });
  assert.deepEqual(E.derive(g, w, i).nodes.B.calc, {}, 'sem prazo ainda não há cálculo');
  i = run(g, w, i, 'setCheckValue', { activity: 'A', input: 'prazo', value: '2026-01-31' });
  let c = E.derive(g, w, i).nodes.B.calc;
  assert.equal(c.esc, '2026-01-11');
  assert.equal(c.dobro, '10', 'encadeada (inteiro)');
  i = run(g, w, i, 'setCheckValue', { activity: 'B', input: 'esc', value: '2026-01-05' });
  c = E.derive(g, w, i).nodes.B.calc;
  assert.equal(c.esc, '2026-01-11', 'o calculado mantém-se disponível');
  assert.equal(c.dobro, '4', 'o valor registado prevalece nas dependentes');
});

test('fórmulas: ciclo não rebenta e não dá valor', () => {
  const g = gr('S:s A:a', 'S>A');
  const inp = (id, o) => Object.assign({ id, label: id, uri: '', link: false, type: 'number', required: false, dataObject: false }, o);
  const w = wf({ A: { name: 'A', inputs: [inp('x', { variable: 'x', formula: '$y + 1' }), inp('y', { variable: 'y', formula: '$x + 1' })] } });
  assert.deepEqual(E.derive(g, w, inst()).nodes.A.calc, {});
});

test('tipo "today": pré-preenche com a data de criação da instância, editável e disponível como variável', () => {
  const g = gr('S:s A:a B:a', 'S>A A>B');
  const inp = (id, o) => Object.assign({ id, label: id, uri: '', link: false, type: 'date', required: false, dataObject: false }, o);
  const w = wf({ A: { name: 'A', inputs: [inp('d', { type: 'today', variable: 'inicio' })] },
                 B: { name: 'B', inputs: [inp('f', { formula: '$inicio + 10' })] } });
  const base = inst();
  const today = new Date(base.created); const loc = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
  let n = E.derive(g, w, base).nodes;
  assert.equal(n.A.calc.d, loc);
  assert.ok(n.B.calc.f > loc);
  const i = run(g, w, base, 'setCheckValue', { activity: 'A', input: 'd', value: '2030-05-05' });
  n = E.derive(g, w, i).nodes;
  assert.equal(n.B.calc.f, '2030-05-15');
});

/* ------------------------------ prazos ------------------------------ */

const dl = (o) => Object.assign({ amount: 10, unit: 'days', after: '', basis: 'planned', warn: 0, warnUnit: 'days' }, o);
const withDl = (o) => Object.assign(act('none', []), { deadline: dl(o) });
// meio-dia local do dia indicado, em ISO UTC: a data local é sempre essa, em qualquer fuso
const at = (ymd) => { const [y, m, dd] = ymd.split('-').map(Number); return require('../app/js/util.js').nowIso(new Date(y, m - 1, dd, 12)); };
const NOON = at('2026-12-01');
const instN = (acts, gws, extra) => inst(acts, gws, Object.assign({ created: NOON }, extra));

test('prazos: cadeia prevista a partir do início da instância (dias, semanas, meses)', () => {
  const g = gr('S:s A:a B:a C:a E:e', 'S>A A>B B>C C>E');
  const w = wf({ A: withDl({ amount: 10 }), B: withDl({ amount: 2, unit: 'weeks', after: 'A' }), C: withDl({ amount: 1, unit: 'months', after: 'B' }) });
  const d = E.derive(g, w, instN());
  assert.deepEqual(d.nodes.A.deadline, { due: '2026-12-11', estimated: false, warnFrom: '' });
  assert.deepEqual(d.nodes.B.deadline, { due: '2026-12-25', estimated: false, warnFrom: '' });
  assert.equal(d.nodes.C.deadline.due, '2027-01-25');
  assert.deepEqual(E.computeDeadlines(g, w.activities, instN()), { A: d.nodes.A.deadline, B: d.nodes.B.deadline, C: d.nodes.C.deadline });
});

test('prazos: base real — estimada enquanto a referência não termina, firme depois', () => {
  const g = gr('S:s A:a B:a C:a E:e', 'S>A A>B B>C C>E');
  const w = wf({ A: withDl({ amount: 10 }), B: withDl({ amount: 5, after: 'A', basis: 'actual' }), C: withDl({ amount: 1, after: 'B' }) });
  let d = E.derive(g, w, instN());
  assert.deepEqual(d.nodes.B.deadline, { due: '2026-12-16', estimated: true, warnFrom: '' });
  assert.equal(d.nodes.C.deadline.estimated, true, 'a estimativa propaga-se pela base prevista');
  d = E.derive(g, w, instN({ A: { done: at('2026-12-03') } }));
  assert.deepEqual(d.nodes.B.deadline, { due: '2026-12-08', estimated: false, warnFrom: '' });
  assert.deepEqual(d.nodes.C.deadline, { due: '2026-12-09', estimated: false, warnFrom: '' });
  // real com referência sem prazo: só existe depois de a referência terminar
  const w2 = wf({ A: act('none', []), B: withDl({ amount: 5, after: 'A', basis: 'actual' }) });
  assert.equal(E.derive(g, w2, instN()).nodes.B.deadline, null);
  assert.equal(E.derive(g, w2, instN({ A: { done: at('2026-12-02') } })).nodes.B.deadline.due, '2026-12-07');
});

test('prazos: ciclo, referência inexistente e referência sem prazo ficam sem prazo', () => {
  const g = gr('S:s A:a B:a C:a D:a E:e', 'S>A A>B B>C C>D D>E');
  const w = wf({ A: withDl({ after: 'B' }), B: withDl({ after: 'A' }), C: withDl({ after: 'NOPE' }), D: withDl({ after: 'E' }) });
  const d = E.derive(g, w, instN());
  assert.deepEqual(['A', 'B', 'C', 'D'].map(id => d.nodes[id].deadline), [null, null, null, null]);
  assert.equal(E.derive(g, wf({ A: withDl({ after: 'X' }) }), instN()).nodes.A.deadline, null);
});

test('alerts: risco e atraso nos limites do dia; concluídas não ficam coloridas', () => {
  const g = gr('S:s A:a B:a E:e', 'S>A A>B B>E');
  const w = wf({ A: withDl({ amount: 10, warn: 3 }), B: withDl({ amount: 20 }) });
  const d = E.derive(g, w, instN());
  assert.equal(d.nodes.A.deadline.warnFrom, '2026-12-08');
  assert.deepEqual(E.alerts(d, '2026-12-07').byId, {});
  assert.deepEqual(E.alerts(d, '2026-12-08').byId, { A: 'risk' });
  assert.deepEqual(E.alerts(d, '2026-12-11').byId, { A: 'risk' }, 'o próprio dia do prazo ainda está dentro');
  const a = E.alerts(d, '2026-12-12');
  assert.deepEqual(a.byId, { A: 'late' });
  assert.deepEqual(a.late, ['A']); assert.deepEqual(a.risk, []);
  assert.equal(a.next, '2026-12-11'); assert.equal(a.nextId, 'A');
  assert.deepEqual(a.left, { A: -1, B: 9 }, 'dias até ao prazo; negativo = atraso');
  assert.deepEqual(E.alerts(d, '2026-12-11').left, { A: 0, B: 10 });
  assert.deepEqual(E.alerts(d, '2026-12-22').byId, { A: 'late', B: 'late' }, 'pendente alcançável também conta');
  // concluída depois do prazo: sem cor, com dias de atraso
  const d2 = E.derive(g, w, instN({ A: { done: at('2026-12-14') } }));
  const a2 = E.alerts(d2, '2026-12-15');
  assert.equal(a2.byId.A, undefined);
  assert.deepEqual(a2.lateBy, { A: 3 });
  assert.equal(a2.next, '2026-12-21');
});

test('alerts: um gateway de junção (uma só saída) atravessa-se', () => {
  const g = gr('S:s A:a J:x B:a E:e', 'S>A A>J J>B B>E');
  const d = E.derive(g, wf({ B: withDl({ amount: 1 }) }), instN());
  assert.equal(d.nodes.B.reachable, true);
  assert.deepEqual(E.alerts(d, '2026-12-10').byId, { B: 'late' });
});

test('alerts: pendentes num ramo afastado por uma decisão não contam', () => {
  const g = gr('S:s X:x A:a B:a C:a E:e', 'S>X X>A=sim X>B=não A>C B>C C>E');
  const w = wf({ A: withDl({ amount: 1 }), B: withDl({ amount: 1 }), C: withDl({ amount: 2 }) });
  let d = E.derive(g, w, instN());
  assert.deepEqual(E.alerts(d, '2026-12-10').byId, {}, 'antes da decisão nenhum ramo é alarmado');
  assert.equal(d.nodes.A.reachable, false);
  d = E.derive(g, w, instN({}, { X: 'X_A' }));
  assert.equal(d.nodes.B.reachable, false);
  assert.deepEqual(E.alerts(d, '2026-12-10').byId, { A: 'late', C: 'late' });
  // instância concluída ou cancelada: nada
  d = E.derive(g, w, instN({ A: D, C: D }, { X: 'X_A' }));
  assert.equal(d.status, 'done');
  assert.deepEqual(E.alerts(d, '2026-12-10').byId, {});
  d = E.derive(g, w, instN({}, {}, { cancelled: true }));
  assert.deepEqual(E.alerts(d, '2026-12-10'), { byId: {}, late: [], risk: [], timersDue: {}, lateBy: {}, left: {}, next: '', nextId: '' });
});

test('alerts: reabrir volta a colorir a atividade', () => {
  const g = gr('S:s A:a E:e', 'S>A A>E');
  const w = wf({ A: withDl({ amount: 1 }) });
  let i = instN({ A: { done: at('2026-12-01') } });
  assert.deepEqual(E.alerts(E.derive(g, w, i), '2026-12-05').byId, {});
  i = run(g, w, i, 'reopen', { activity: 'A' });
  assert.deepEqual(E.alerts(E.derive(g, w, i), '2026-12-05').byId, { A: 'late' });
});

test('timers de fronteira: vencimento por duração ou fração do prazo; risco ou atraso', () => {
  const mk = (interrupting, duration) => {
    const g = gr('S:s A:a C:a E:e', 'S>A A>E C>E');
    g.nodes.T = { id: 'T', kind: 'boundary', type: 'boundaryEvent', name: 't', incoming: [], outgoing: ['T_C'], dataInputs: [], attachedTo: 'A', interrupting, trigger: 'timer' };
    if (duration) g.nodes.T.duration = duration;
    g.flows.T_C = { id: 'T_C', source: 'T', target: 'C', name: '' };
    g.nodes.C.incoming.push('T_C');
    return g;
  };
  const start = (g, w) => E.stamp(g, w, instN(), at('2026-12-02'));
  // duração vinda do diagrama
  let g = mk(false, { amount: 5, unit: 'days' }), w = wf({ A: withDl({ amount: 30 }) });
  let d = E.derive(g, w, start(g, w));
  assert.equal(d.nodes.T.timerDue, '2026-12-07');
  assert.deepEqual(E.alerts(d, '2026-12-06').byId, {});
  let a = E.alerts(d, '2026-12-07');
  assert.deepEqual(a.byId, { A: 'risk' }); assert.deepEqual(a.timersDue, { T: true });
  // o .toml prevalece sobre o diagrama; interrompente vencido → atraso
  g = mk(true, { amount: 5, unit: 'days' }); w = Object.assign(wf({ A: withDl({ amount: 30 }) }), { timers: { T: { amount: 1, unit: 'weeks' } } });
  d = E.derive(g, w, start(g, w));
  assert.equal(d.nodes.T.timerDue, '2026-12-09');
  assert.deepEqual(E.alerts(d, '2026-12-09').byId, { A: 'late' });
  // fração do prazo: início 2026-12-02, prazo 2026-12-31 (29 dias) → 1/3 ≈ 10 dias
  g = mk(false); w = Object.assign(wf({ A: withDl({ amount: 30 }) }), { timers: { T: { fraction: '1/3' } } });
  d = E.derive(g, w, start(g, w));
  assert.equal(d.nodes.T.timerDue, '2026-12-12');
  // fração sem prazo, ou atividade ainda sem início: sem vencimento
  w = Object.assign(wf({ A: act('none', []) }), { timers: { T: { fraction: '1/3' } } });
  assert.equal(E.derive(g, w, start(g, w)).nodes.T.timerDue, '');
  assert.equal(E.derive(mk(false, { amount: 5, unit: 'days' }), wf(), instN()).nodes.T.timerDue, '');
  // disparado: deixa de contar
  g = mk(false, { amount: 5, unit: 'days' }); w = wf({ A: act('none', []) });
  let i = run(g, w, start(g, w), 'fireBoundary', { event: 'T' });
  assert.deepEqual(E.alerts(E.derive(g, w, i), '2026-12-20').timersDue, {});
});

test('alerts: atividade dispensada não fica com atraso; fração de timer com início depois do prazo', () => {
  const g = gr('S:s A:a E:e', 'S>A A>E');
  const w = wf({ A: withDl({ amount: 3 }) });
  const d = E.derive(g, w, instN({ A: { done: at('2026-12-06'), skipped: true, forced: true } }));
  assert.deepEqual(E.alerts(d, '2026-12-10').lateBy, {});
  const d2 = E.derive(g, w, instN({ A: { done: at('2026-12-06') } }));
  assert.deepEqual(E.alerts(d2, '2026-12-10').lateBy, { A: 2 });
  const g3 = gr('S:s B:a E:e', 'S>B B>E');
  g3.nodes.T = { id: 'T', kind: 'boundary', type: 'boundaryEvent', name: 't', incoming: [], outgoing: [], dataInputs: [], attachedTo: 'B', interrupting: false, trigger: 'timer' };
  const w3 = Object.assign(wf({ B: withDl({ amount: 5 }) }), { timers: { T: { fraction: '1/3' } } });
  const i3 = E.stamp(g3, w3, instN({}, {}, {}), at('2026-12-10'));
  const d3 = E.derive(g3, w3, i3);
  assert.equal(d3.nodes.T.timerDue, '2026-12-10', 'início depois do prazo: vence no próprio início, não antes');
});

/* ------------------------------ responsáveis e tarefas ------------------------------ */

const wfP = () => wf({ A: Object.assign(act('all', []), { assignees: ['ana'] }), B: Object.assign(act('all', []), { assignees: ['ana', 'rui'] }) });

test('responsáveis: herdar, trocar, ninguém e repor', () => {
  const g = gr('S:s A:a B:a E:e', 'S>A A>B B>E'), w = wfP(), i0 = inst();
  const who = i => { const n = E.derive(g, w, i).nodes.A; return [n.assignees, n.assigneesOverridden]; };
  assert.deepEqual(who(i0), [['ana'], false]);
  const i1 = run(g, w, i0, 'setAssignees', { activity: 'A', assignees: ['rui', 'rui'] });
  assert.deepEqual(who(i1), [['rui'], true]);
  assert.deepEqual([lastAct(i1).event, lastAct(i1).element, lastAct(i1).note], ['assign', 'A', 'rui']);
  assert.equal(run(g, w, i1, 'setAssignees', { activity: 'A', assignees: ['rui'] }), i1, 'sem alteração');
  assert.deepEqual(who(run(g, w, i1, 'setAssignees', { activity: 'A', assignees: [] })), [[], true]);
  for (const assignees of [null, ['ana']]) {
    const i2 = run(g, w, i1, 'setAssignees', { activity: 'A', assignees });
    assert.deepEqual(who(i2), [['ana'], false]);
    assert.equal('A' in i2.activities, false, 'registo vazio removido');
  }
  assert.equal(run(g, w, i0, 'setAssignees', { activity: 'A', assignees: null }), i0);
  assert.throws(() => run(g, w, inst({}, {}, { cancelled: true }), 'setAssignees', { activity: 'A', assignees: [] }), /cancelada/);
  assert.throws(() => run(g, w, i0, 'setAssignees', { activity: 'S', assignees: [] }), /inexistente/);
});

test('responsáveis trocados sobrevivem a concluir, reabrir e retrabalho', () => {
  const g = gr('S:s A:a X:x E:e', 'S>A A>X X>A=Refazer X>E=Seguir'), w = wfP();
  let i = run(g, w, inst(), 'setAssignees', { activity: 'A', assignees: ['rui'] });
  i = run(g, w, i, 'complete', { activity: 'A' });
  assert.deepEqual(i.activities.A.assignees, ['rui']);
  assert.deepEqual(run(g, w, i, 'reopen', { activity: 'A' }).activities.A.assignees, ['rui']);
  const r = run(g, w, i, 'decide', { gateway: 'X', flow: 'X_A' });
  assert.equal(lastAct(r).event, 'rework');
  assert.deepEqual(r.activities.A.assignees, ['rui']);
  assert.equal(E.derive(g, w, r).nodes.A.status, 'active');
});

test('tasks: atividades ativas e decisões pendentes, com responsáveis e prazo', () => {
  const g = gr('S:s A:a X:x B:a C:a E:e', 'S>A A>X X>B=Sim X>C=Não B>E C>E'), w = wfP();
  w.activities.A.deadline = { amount: 2, unit: 'days', after: '', basis: 'planned', warn: 0, warnUnit: 'days' };
  const tasks = (i, today) => { const d = E.derive(g, w, i); return E.tasks(d, E.alerts(d, today || '2026-12-01')); };
  assert.deepEqual(tasks(inst(), '2026-12-05'), [{ id: 'A', kind: 'activity', name: 'A', assignees: ['ana'], due: '2026-12-03', estimated: false, left: -2, level: 'late' }]);
  const dec = tasks(inst({ A: D }));
  assert.deepEqual(dec.map(k => [k.id, k.kind, k.assignees, k.due, k.left]), [['X', 'decision', [], '', null]]);
  assert.deepEqual(tasks(inst({ A: D }, { X: 'X_B' })).map(k => [k.id, k.assignees]), [['B', ['ana', 'rui']]]);
  assert.deepEqual(tasks(inst({ A: D }, { X: 'X_C' })).map(k => [k.id, k.assignees]), [['C', []]]);
  assert.deepEqual(tasks(inst({ A: D, B: D }, { X: 'X_B' })), []);
  assert.deepEqual(tasks(inst({}, {}, { cancelled: true })), []);
});

test('setFired edita a data de um evento disparado; o interrompente leva a conclusão consigo', () => {
  const build = interrupting => {
    const g = gr('S:s A:a C:a E:e', 'S>A A>E');
    g.nodes.T = { id: 'T', kind: 'boundary', type: 'boundaryEvent', name: 'prazo', incoming: [], outgoing: ['T_C'], dataInputs: [], attachedTo: 'A', interrupting, trigger: 'timer' };
    g.flows.T_C = { id: 'T_C', source: 'T', target: 'C', name: '' };
    g.nodes.C.incoming.push('T_C');
    return g;
  };
  const w = wf({ A: act('none', []), C: act('none', []) });
  const when = '2027-01-05T12:00:00Z';
  let g = build(true);
  assert.throws(() => run(g, w, inst(), 'setFired', { event: 'T', at: when }), /ainda não foi disparado/);
  let i = run(g, w, inst(), 'fireBoundary', { event: 'T' });
  i = run(g, w, i, 'setFired', { event: 'T', at: when, dayOnly: true });
  assert.equal(i.boundaries.T, when);
  assert.equal(i.boundaryDayOnly.T, true);
  assert.equal(i.activities.A.done, when);
  assert.equal(i.activities.A.doneDayOnly, true);
  assert.equal(lastAct(i).event, 'redate_event');
  assert.throws(() => run(g, w, i, 'setFired', { event: 'T', at: '2000-01-01T12:00:00Z' }), /anterior ao início/);
  // editar a conclusão da atividade interrompida move o evento
  i = run(g, w, i, 'setDone', { activity: 'A', at: '2027-01-06T12:00:00Z' });
  assert.equal(i.boundaries.T, '2027-01-06T12:00:00Z');
  assert.equal(i.boundaryDayOnly.T, undefined);

  g = build(false);
  i = run(g, w, inst(), 'fireBoundary', { event: 'T' });
  assert.throws(() => run(g, w, i, 'setStart', { activity: 'A', at: '2026-12-01T11:30:00Z' }), /posterior a um evento/);
  i = run(g, w, i, 'complete', { activity: 'A' });
  assert.throws(() => run(g, w, i, 'setFired', { event: 'T', at: '2027-02-01T12:00:00Z' }), /posterior à conclusão/);
});

test('prazo a partir da data de um entregável: valor registado, fórmula ou nenhum', () => {
  const g = gr('S:s A:a B:a E:e', 'S>A A>B B>E');
  const date = extra => Object.assign({ id: 'd', label: 'D', uri: '', required: false, dataObject: false, type: 'date', variable: 'limite' }, extra);
  const build = input => wf({ A: Object.assign(act('none', []), { inputs: [input] }), B: withDl({ amount: 2, after: '$limite', warn: 5 }) });
  const filled = inst({ A: { done: '', checks: { d: { checked: false, value: '2027-01-10' } } } });
  let d = E.derive(g, build(date()), filled);
  assert.deepEqual(d.nodes.B.deadline, { due: '2027-01-12', estimated: false, warnFrom: '2027-01-07' });
  assert.equal(d.nodes.B.deadlineVar, 'limite');
  assert.equal(E.derive(g, build(date()), inst()).nodes.B.deadline, null);
  const formula = build(date({ formula: '$inicio + 3', variable: 'limite' }));
  formula.activities.A.inputs.push({ id: 'i', label: 'I', uri: '', required: false, dataObject: false, type: 'today', variable: 'inicio' });
  assert.equal(E.derive(g, formula, inst({}, {}, { created: NOON })).nodes.B.deadline.due, '2026-12-06');
  // o valor escrito à mão prevalece sobre a fórmula
  assert.equal(E.derive(g, formula, filled).nodes.B.deadline.due, '2027-01-12');
  const warnings = w => require('../app/js/model.js').validateWorkflow(w, null, g).map(x => x.message).join('|');
  assert.doesNotMatch(warnings(build(date())), /prazo/);
  assert.match(warnings(build(date({ type: 'text' }))), /não é a variável de uma data/);
});

test('prazo antes da referência: subtrai o período, mantém o aviso e vai para o ficheiro', () => {
  const g = gr('S:s A:a B:a E:e', 'S>A A>B B>E');
  const w = wf({ A: withDl({ amount: 30 }), B: withDl({ amount: 1, unit: 'weeks', after: 'A', before: true, warn: 10 }) });
  const d = E.derive(g, w, instN());
  assert.equal(d.nodes.A.deadline.due, '2026-12-31');
  assert.deepEqual(d.nodes.B.deadline, { due: '2026-12-24', estimated: false, warnFrom: '2026-12-14' });
  const io = require('../app/js/toml-io.js');
  assert.equal(io.parseWorkflow(io.serializeWorkflow(w)).activities.B.deadline.before, true);
  assert.equal(io.parseWorkflow(io.serializeWorkflow(w)).activities.A.deadline.before, undefined);
  const warnings = require('../app/js/model.js').validateWorkflow(w, null, g).map(x => x.message).join('|');
  assert.doesNotMatch(warnings, /antecedência/);
});

test('data da decisão só com o dia: fica marcada, vai para o ficheiro e desaparece com a decisão', () => {
  const g = gr('S:s X:x A:a B:a E:e', 'S>X X>A X>B A>E B>E');
  const w = wf({ A: act('none', []), B: act('none', []) });
  let i = run(g, w, inst(), 'decide', { gateway: 'X', flow: 'X_A' });
  i = run(g, w, i, 'setDecisionDate', { gateway: 'X', at: NOON, dayOnly: true });
  assert.deepEqual(i.gatewayDayOnly, { X: true });
  assert.match(lastAct(i).note, / → 2026-12-01$/);
  assert.deepEqual(parseInstance(serializeInstance(i)).gatewayDayOnly, { X: true });
  const comHora = run(g, w, i, 'setDecisionDate', { gateway: 'X', at: NOON });
  assert.deepEqual(comHora.gatewayDayOnly, {}, 'a mesma hora, agora indicada, deixa de ser só o dia');
  assert.deepEqual(run(g, w, i, 'reopenDecision', { gateway: 'X' }).gatewayDayOnly, {});
});
