const test = require('node:test');
require('../app/js/i18n.js').setLang('pt'); // os testes verificam as mensagens em português
const assert = require('node:assert/strict');
const m = require('../app/js/model.js');

const man = (id, label, uri) => ({ id, label, uri: uri || '', link: false, type: 'text', required: true, dataObject: false });
const dob = (id, uri) => ({ id, label: '', uri: uri || '', link: false, type: 'text', required: true, dataObject: true });

test('effectiveInputs: acrescenta Data Objects ligados no fim', () => {
  const cfg = { inputs: [man('a', 'A'), man('b', 'B')] };
  const r = m.effectiveInputs(cfg, [{ id: 'D1', name: 'Formulário' }]);
  assert.deepEqual(r.map(i => i.id), ['a', 'b', 'D1']);
  assert.deepEqual(r[2], { id: 'D1', label: 'Formulário', uri: '', link: false, type: 'bool', required: true, dataObject: true });
});

test('effectiveInputs: descarta Data Objects já não ligados e mantém a ordem', () => {
  const cfg = { inputs: [dob('D1'), man('a', 'A'), dob('D2', 'u2')] };
  const r = m.effectiveInputs(cfg, [{ id: 'D2', name: 'Novo nome' }]);
  assert.deepEqual(r.map(i => i.id), ['a', 'D2']);
  assert.equal(r[1].label, 'Novo nome');
  assert.equal(r[1].uri, 'u2');
});

test('effectiveInputs: sem configuração nem Data Objects', () => {
  assert.deepEqual(m.effectiveInputs(undefined, undefined), []);
  assert.deepEqual(m.effectiveInputs({ inputs: [man('a', 'A')] }, []).map(i => i.id), ['a']);
});

test('validateWorkflow', () => {
  const wf = { activities: {
    A: { name: 'A', inputs: [] },
    B: { name: 'B', rule: 'min', min: 3, inputs: [man('x', 'X'), man('y', 'Y')] },
    C: { name: 'C', inputs: [man('x', 'X'), man('x', 'X2')] },
    D: { name: 'D', inputs: [man('x', 'X')] }
  } };
  const w = m.validateWorkflow(wf, { D: [{ id: 'DO', name: 'Doc' }] });
  assert.deepEqual(w.map(x => x.activity), ['C']);
  assert.match(w[0].message, /repetido/);
});

test('uniqueId e newInstance', () => {
  assert.equal(m.uniqueId('a', []), 'a');
  assert.equal(m.uniqueId('a', ['a', 'a-2']), 'a-3');
  const i = m.newInstance({ workflow: 'w', title: 'João Silva', now: '2026-12-01T16:10:00Z', existingIds: ['2026-12-01-joao-silva'] });
  assert.equal(i.id, '2026-12-01-joao-silva-2');
  assert.equal(i.log[0].event, 'create');
  assert.equal(i.cancelled, false);
});

test('newWorkflow e minimalBpmn', () => {
  const w = m.newWorkflow({ id: 'x', name: 'X', now: '2026-12-01T00:00:00Z' });
  assert.equal(w.updated, '2026-12-01T00:00:00Z');
  assert.deepEqual(w.activities, {});
  const xml = m.minimalBpmn('meu-workflow');
  assert.match(xml, /Process_meu_workflow/);
  assert.match(xml, /startEvent/);
});

test('instância criada serializa e relê igual', () => {
  const io = require('../app/js/toml-io.js');
  const i = m.newInstance({ workflow: 'w', title: 'T', now: '2026-12-01T16:10:00Z' });
  assert.deepEqual(io.parseInstance(io.serializeInstance(i)), i);
});

test('storedInputs materializa Data Objects ligados', () => {
  const r = m.storedInputs({ inputs: [man('a', 'A', 'u'), dob('OLD')] }, [{ id: 'D1', name: 'Doc' }]);
  assert.deepEqual(r, [man('a', 'A', 'u'), { id: 'D1', label: '', uri: '', link: false, type: 'bool', required: true, dataObject: true }]);
});

test('rebuildActivities: apaga removidas, atualiza nomes, ordena pelo diagrama', () => {
  const acts = {
    B: { name: 'velho', inputs: [man('b', 'B')] },
    GONE: { name: 'x', inputs: [] },
    A: { name: '', inputs: [] },
  };
  const r = m.rebuildActivities(acts, [
    { id: 'A', name: 'Alfa', dataInputs: [] },
    { id: 'B', name: 'Beta', dataInputs: [{ id: 'D', name: 'Doc' }] },
    { id: 'C', name: 'Sem config', dataInputs: [] },
    { id: 'E', name: 'Só DO', dataInputs: [{ id: 'D2', name: 'Doc2' }] },
  ]);
  assert.deepEqual(Object.keys(r), ['A', 'B', 'E']);
  assert.equal(r.B.name, 'Beta');
  assert.deepEqual(r.B.inputs.map(i => i.id), ['b', 'D']);
  assert.deepEqual(r.E, { name: 'Só DO', inputs: [{ id: 'D2', label: '', uri: '', link: false, type: 'bool', required: true, dataObject: true }] });
});

test('required: por omissão true, false é preservado', () => {
  const cfg = { inputs: [Object.assign(man('a', 'A'), { required: false }), { id: 'b', label: 'B' }] };
  assert.deepEqual(m.effectiveInputs(cfg, []).map(i => i.required), [false, true]);
  assert.deepEqual(m.storedInputs(cfg, []).map(i => i.required), [false, true]);
});

test('tipos de entrada: normalizeValue e formatMoney', () => {
  const m = require('../app/js/model.js');
  assert.equal(m.normalizeValue('money', '1.234,5 €'), '1234.50');
  assert.equal(m.normalizeValue('money', '12'), '12.00');
  assert.equal(m.normalizeValue('money', '1234.56'), '1234.56');
  assert.equal(m.normalizeValue('money', 'abc'), null);
  assert.equal(m.normalizeValue('money', ''), '');
  assert.equal(m.formatMoney('1234567.80'), '1.234.567,80 €');
  assert.equal(m.normalizeValue('date', '2026-02-30'), null);
  assert.equal(m.normalizeValue('date', '2026-12-02'), '2026-12-02');
});

test('tipos número (inteiro) e real', () => {
  const m = require('../app/js/model.js');
  assert.equal(m.normalizeValue('number', '1.234'), '1234');
  assert.equal(m.normalizeValue('number', '-007'), '-7');
  assert.equal(m.normalizeValue('number', ''), '');
  assert.equal(m.normalizeValue('number', '1,5'), null);
  assert.equal(m.normalizeValue('number', '2.5'), null);
  assert.equal(m.normalizeValue('number', 'x'), null);
  assert.equal(m.normalizeValue('real', '1.234,5678'), '1234.5678');
  assert.equal(m.normalizeValue('real', '3,10'), '3.1');
  assert.equal(m.normalizeValue('real', '12'), '12');
  assert.equal(m.normalizeValue('real', '-0,0'), '0');
  assert.equal(m.normalizeValue('real', '1,2,3'), null);
  assert.equal(m.displayValue('number', '1234567'), '1.234.567');
  assert.equal(m.displayValue('real', '1234.5'), '1.234,5');
  assert.equal(m.displayValue('money', '1234.50'), '1.234,50 €');
});

test('limites de dinheiro que só avisam', () => {
  const r = m.effectiveInputs({ inputs: [{ id: 'a', label: 'A', type: 'money', min: 10, max: 100, limits: 'warn' },
    { id: 'b', label: 'B', type: 'money', max: 100 }, { id: 'c', label: 'C', type: 'number', max: 100, limits: 'warn' }] }, []);
  assert.deepEqual(r.map(i => i.limits), ['warn', undefined, undefined]);
  assert.match(m.checkRange(r[0], '5.00'), /abaixo do mínimo|below the minimum/);
  assert.match(m.checkRange(r[0], '100.01'), /acima do máximo|above the maximum/);
  assert.equal(m.checkRange(r[0], '50.00'), '');
  assert.match(m.checkRange(r[1], '100.01'), /no máximo|at most/);
});

test('limites min/max em número e dinheiro', () => {
  const cfg = { inputs: [{ id: 'n', label: 'N', type: 'real', min: 1, max: 10 }, { id: 't', label: 'T', type: 'text', min: 5 }] };
  const r = m.storedInputs(cfg, []);
  assert.equal(r[0].min, 1); assert.equal(r[0].max, 10); assert.equal(r[1].min, undefined);
  assert.match(m.checkRange(r[0], '0.50'), /pelo menos 1\b/);
  assert.match(m.checkRange(r[0], '10.01'), /no máximo 10\b/);
  assert.equal(m.checkRange(r[0], '5.00'), '');
  assert.equal(m.checkRange(r[0], ''), '');
  const w = m.validateWorkflow({ activities: { A: { name: 'A', inputs: [{ id: 'x', label: 'X', type: 'money', min: 5, max: 1 }] } } });
  assert.match(w[0].message, /mínimo maior/);
});

test('validateWorkflow: variáveis e fórmulas', () => {
  const i = (id, o) => Object.assign({ id, label: id, type: 'number' }, o);
  const wf = { activities: {
    A: { name: 'A', inputs: [i('a', { variable: 'x' }), i('b', { variable: 'x' }), i('c', { variable: 'a-1' }), i('d', { formula: '1 +' }),
                             i('e', { variable: 'p', formula: '$q + 1' }), i('f', { variable: 'q', formula: '$p + 1' }), i('g', { formula: '$zz * 2' })] }
  } };
  const msgs = m.validateWorkflow(wf).map(w => w.message).join('\n');
  assert.match(msgs, /«x» está definida em mais de um/);
  assert.match(msgs, /inválido «a-1»/);
  assert.match(msgs, /Fórmula do entregável «d»/);
  assert.match(msgs, /Ciclo entre fórmulas/);
  assert.match(msgs, /«zz», que não existe/);
});

const dl = (o) => Object.assign({ amount: 5, unit: 'days', after: '', basis: 'planned', warn: 0, warnUnit: 'days' }, o);
const nodesOf = (...ids) => ({ nodes: Object.fromEntries(ids.map(id => [id, { id, kind: 'activity', name: id }])) });

test('rebuildActivities preserva o prazo (mesmo sem entregáveis) e rebuildTimers só mantém timers existentes', () => {
  const r = m.rebuildActivities({ A: { name: '', inputs: [], deadline: dl() } }, [{ id: 'A', name: 'Alfa', dataInputs: [] }]);
  assert.deepEqual(r.A, { name: 'Alfa', deadline: dl(), inputs: [] });
  const g = { nodes: { A: { kind: 'activity' }, T1: { kind: 'boundary', trigger: 'timer' }, M1: { kind: 'boundary', trigger: 'message' } } };
  const timers = m.rebuildTimers({ T1: { amount: 1, unit: 'days' }, M1: { amount: 1, unit: 'days' }, GONE: { fraction: '1/3' } }, g);
  assert.deepEqual(timers, { T1: { amount: 1, unit: 'days' } });
});

test('validateWorkflow: prazos (referência, base prevista, ciclo, antecedência) e timers', () => {
  const wf = { activities: {
    A: { name: 'A', inputs: [], deadline: dl({ after: 'B' }) },
    B: { name: 'B', inputs: [], deadline: dl({ after: 'A' }) },
    C: { name: 'C', inputs: [], deadline: dl({ after: 'NOPE' }) },
    D: { name: 'D', inputs: [], deadline: dl({ after: 'E' }) },
    E: { name: 'E', inputs: [] },
    F: { name: 'F', inputs: [], deadline: dl({ amount: 1, warn: 2 }) },
    G: { name: 'G', inputs: [], deadline: dl({ after: 'E', basis: 'actual' }) } },
    timers: { T1: { fraction: '1/3' }, T2: { fraction: '5/3' } } };
  const g = nodesOf('A', 'B', 'C', 'D', 'E', 'F', 'G', 'H');
  g.nodes.T1 = { id: 'T1', kind: 'boundary', trigger: 'timer', attachedTo: 'H', name: 'um terço' };
  g.nodes.T2 = { id: 'T2', kind: 'boundary', trigger: 'timer', attachedTo: 'A', name: '' };
  const msgs = m.validateWorkflow(wf, {}, g).map(w => w.message);
  assert.equal(msgs.filter(x => /Ciclo entre prazos/.test(x)).length, 1);
  assert.ok(msgs.some(x => /«C» refere uma atividade que não existe/.test(x)));
  assert.ok(msgs.some(x => /«D» conta a partir da data prevista de «E», que não tem prazo/.test(x)));
  assert.ok(!msgs.some(x => /«G»/.test(x)), 'base real sem prazo da referência é válida');
  assert.ok(msgs.some(x => /antecedência de aviso da atividade «F»/.test(x)));
  assert.ok(msgs.some(x => /«um terço» usa uma fração do prazo, mas a atividade «H» não tem prazo/.test(x)));
  assert.ok(msgs.some(x => /fração do evento «T2» é inválida/.test(x)));
  assert.deepEqual(m.validateWorkflow({ activities: { A: { name: 'A', inputs: [], deadline: dl({ after: 'X' }) }, X: { name: 'X', inputs: [], deadline: dl() } } }, {}), [], 'sem grafo não verifica referências');
});

test('rebuildActivities conserva os responsáveis e apaga os de atividades que já não existem', () => {
  const acts = { A: { name: 'A', inputs: [], assignees: ['ana'] }, B: { name: 'B', inputs: [], assignees: ['rui'] } };
  const out = m.rebuildActivities(acts, [{ id: 'A', name: 'Novo' }]);
  assert.deepEqual(out, { A: { name: 'Novo', assignees: ['ana'], inputs: [] } });
  assert.notEqual(out.A.assignees, acts.A.assignees);
});

test('rebuildActivities preserva follow', () => {
  const r = m.rebuildActivities({ SP: { name: '', follow: true, inputs: [] } }, [{ id: 'SP', name: 'Sub', dataInputs: [] }]);
  assert.deepEqual(r.SP, { name: 'Sub', follow: true, inputs: [] });
});
