const test = require('node:test');
const assert = require('node:assert/strict');
const m = require('../app/js/model.js');

const man = (id, label, uri) => ({ id, label, uri: uri || '', link: false, type: 'text', dataObject: false });
const dob = (id, uri) => ({ id, label: '', uri: uri || '', link: false, type: 'text', dataObject: true });

test('effectiveInputs: acrescenta Data Objects ligados no fim', () => {
  const cfg = { inputs: [man('a', 'A'), man('b', 'B')] };
  const r = m.effectiveInputs(cfg, [{ id: 'D1', name: 'Formulário' }]);
  assert.deepEqual(r.map(i => i.id), ['a', 'b', 'D1']);
  assert.deepEqual(r[2], { id: 'D1', label: 'Formulário', uri: '', link: false, type: 'text', dataObject: true });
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
    A: { name: 'A', rule: 'any', inputs: [] },
    B: { name: 'B', rule: 'min', min: 3, inputs: [man('x', 'X'), man('y', 'Y')] },
    C: { name: 'C', rule: 'all', inputs: [man('x', 'X'), man('x', 'X2')] },
    D: { name: 'D', rule: 'min', min: 2, inputs: [man('x', 'X')] }
  } };
  const w = m.validateWorkflow(wf, { D: [{ id: 'DO', name: 'Doc' }] });
  assert.deepEqual(w.map(x => x.activity), ['A', 'B', 'C']);
  assert.match(w[2].message, /repetido/);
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
  assert.deepEqual(r, [man('a', 'A', 'u'), { id: 'D1', label: '', uri: '', link: false, type: 'text', dataObject: true }]);
});

test('rebuildActivities: apaga removidas, atualiza nomes, ordena pelo diagrama', () => {
  const acts = {
    B: { name: 'velho', rule: 'min', min: 2, inputs: [man('b', 'B')] },
    GONE: { name: 'x', rule: 'all', inputs: [] },
    A: { name: '', rule: 'any', inputs: [] },
  };
  const r = m.rebuildActivities(acts, [
    { id: 'A', name: 'Alfa', dataInputs: [] },
    { id: 'B', name: 'Beta', dataInputs: [{ id: 'D', name: 'Doc' }] },
    { id: 'C', name: 'Sem config', dataInputs: [] },
    { id: 'E', name: 'Só DO', dataInputs: [{ id: 'D2', name: 'Doc2' }] },
  ]);
  assert.deepEqual(Object.keys(r), ['A', 'B', 'E']);
  assert.equal(r.B.name, 'Beta');
  assert.equal(r.B.min, 2);
  assert.deepEqual(r.B.inputs.map(i => i.id), ['b', 'D']);
  assert.deepEqual(r.E, { name: 'Só DO', rule: 'none', inputs: [{ id: 'D2', label: '', uri: '', link: false, type: 'text', dataObject: true }] });
});

test('rebuildActivities: min inválido passa a 1', () => {
  const r = m.rebuildActivities({ A: { rule: 'min', min: 0, inputs: [] } }, [{ id: 'A', name: '', dataInputs: [] }]);
  assert.equal(r.A.min, 1);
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

test('tipo número: como dinheiro, sem €', () => {
  const m = require('../app/js/model.js');
  assert.equal(m.normalizeValue('number', '1.234,5'), '1234.50');
  assert.equal(m.formatMoney('1234.50', true), '1.234,50');
  assert.equal(m.normalizeValue('number', 'x'), null);
});
