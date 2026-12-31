const test = require('node:test');
require('../app/js/i18n.js').setLang('pt'); // os testes verificam as mensagens em português
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const io = require('../app/js/toml-io.js');

const EX = path.join(__dirname, '..', 'exemplo');
const read = (...p) => fs.readFileSync(path.join(EX, ...p), 'utf8');
const model = require('../app/js/model.js');

test('departamentos fazem round-trip em users.toml e nas atividades do workflow', () => {
  const users = [{ id: 'a', name: 'A' }], deps = [{ id: 'd', name: 'Dep', members: ['a'] }];
  const text = io.serializeUsers(users, deps);
  assert.deepEqual(io.parseUsers(text), users);
  assert.deepEqual(io.parseDepartments(text), deps);
  const wf = io.parseWorkflow('schema = 1\nid = "w"\n[activities.A]\ndepartments = ["d", "d", ""]\n');
  assert.deepEqual(wf.activities.A.departments, ['d']);
  assert.deepEqual(io.parseWorkflow(io.serializeWorkflow(wf)).activities.A.departments, ['d']);
  assert.deepEqual(model.rebuildActivities(wf.activities, [{ id: 'A', name: 'x', dataInputs: [] }]).A.departments, ['d']);
});

test('workflow de exemplo: serialize(parse(f)) === f', () => {
  const f = read('workflows', 'admissao.toml');
  assert.equal(io.serializeWorkflow(io.parseWorkflow(f)), f);
});

test('instâncias de exemplo: serialize(parse(f)) === f', () => {
  for (const n of ['2026-12-01-joao-silva.toml', '2026-12-02-maria-costa.toml']) {
    const f = read('instances', 'admissao', n);
    assert.equal(io.serializeInstance(io.parseInstance(f)), f, n);
  }
});

test('parse do workflow de exemplo', () => {
  const wf = io.parseWorkflow(read('workflows', 'admissao.toml'));
  assert.equal(wf.id, 'admissao');
  assert.equal(wf.updated, '2026-12-19T02:10:10Z');
  assert.equal(wf.activities.Activity_Docs.inputs.length, 3);
  assert.deepEqual(wf.activities.Activity_Docs.inputs[2],
    { id: 'DataObjectReference_Form', label: '', uri: 'https://exemplo.pt/modelos/formulario.pdf', link: true, type: 'text', required: false, dataObject: true });
  assert.deepEqual(wf.activities.Activity_Acolh.inputs, []);
  assert.equal(wf.notes, 'Exemplo com gateway exclusivo (com retrabalho), ramo paralelo e um Data Object.');
});

test('parse da instância: datas normalizadas e defaults', () => {
  const i = io.parseInstance(read('instances', 'admissao', '2026-12-01-joao-silva.toml'));
  assert.equal(i.created, '2026-12-01T16:10:00Z');
  assert.equal(i.activities.Activity_Docs.done, '2026-12-02T10:00:00Z');
  assert.equal(i.activities.Activity_Docs.checks.in_cc0001.note, 'cópia certificada');
  const vazia = io.parseInstance('schema = 1\nid = "x"\nworkflow = "w"\ntitle = "t"\n[activities.A]\n').activities.A;
  assert.equal(vazia.done, '');
  assert.equal(vazia.forced, false);
  assert.equal(i.gateways.Gateway_Valid, 'Flow_Sim');
  assert.equal(i.log.length, 5);
  assert.equal(i.notes, 'Entra a 15 de dezembro.\nFalta confirmar o equipamento.');
});

test('parse(serialize(obj)) deep-equal obj (workflow)', () => {
  const wf = {
    schema: 1, id: 'x', name: 'Nome "com" \\ aspas', description: 'd\tcom tab', updated: '2026-01-02T03:04:05Z',
    notes: 'linha 1\n  linha 2 com """ aspas e \\ e # cardinal\n\nfim',
    activities: {
      'Activity.com.ponto': { name: 'Ação ç', inputs: [
        { id: 'in_a', label: 'Rótulo # não é comentário', uri: 'https://x/?a=1&b="2"', link: true, type: 'date', required: false, dataObject: false },
        { id: 'DO_1', label: '', uri: '', link: false, type: 'money', required: true, dataObject: true }] },
      Act_B: { name: '', inputs: [] }
    }
  };
  assert.deepEqual(io.parseWorkflow(io.serializeWorkflow(wf)), wf);
});

test('parse(serialize(obj)) deep-equal obj (instância)', () => {
  const inst = {
    schema: 1, id: 'i-1', workflow: 'x', title: 'Título "q" \\ ç', description: 'Resumo "curto"', created: '2026-01-02T03:04:05Z', updated: '2026-01-02T03:04:06Z',
    cancelled: true, notes: 'a\nb\tc\u0001d',
    gateways: { 'Gateway.1': 'Flow_1' },
    activities: {
      'Act.1': { done: '2026-01-02T03:04:07Z', forced: true, skipped: true, checks: {
        'in.a': { checked: true, at: '2026-01-02T03:04:08Z', uri: 'u', note: 'n "x"', value: '1234.50' },
        in_b: { checked: false, at: '', uri: '', note: '', value: '' } } },
      Act_2: { done: '', forced: false, skipped: false, checks: { in_c: { checked: true, at: '', uri: '', note: '', value: '' } } },
      Act_3: { done: '', forced: false, skipped: false, checks: {} }
    },
    log: [{ at: '2026-01-02T03:04:05Z', event: 'create', element: '', note: '' },
          { at: '2026-01-02T03:04:09Z', event: 'force', element: 'Act.1', note: 'porque sim' }]
  };
  assert.deepEqual(io.parseInstance(io.serializeInstance(inst)), inst);
});

test('serialização é idempotente e põe o log no fim', () => {
  const f = read('instances', 'admissao', '2026-12-01-joao-silva.toml');
  const once = io.serializeInstance(io.parseInstance(f));
  assert.equal(io.serializeInstance(io.parseInstance(once)), once);
  assert.ok(once.indexOf('[[log]]') > once.lastIndexOf('[activities.'));
});

test('ficheiro reformatado à mão é lido corretamente', () => {
  const hand = `
# comentário
cancelled = false
workflow = "admissao"
id = "i-1"
title = 'Sem escapes'
created = "2026-12-01T16:10:00Z"
updated = 2026-12-01T16:10:00.500+00:00
log = [ { at = 2026-12-01T16:10:00Z, event = "create" } ]

[activities]
Activity_Docs = { done = 2026-12-02T10:00:00Z, checks = { in_a = { checked = true, uri = "u" } } }
`;
  const i = io.parseInstance(hand);
  assert.equal(i.title, 'Sem escapes');
  assert.equal(i.created, '2026-12-01T16:10:00Z');
  assert.equal(i.updated, '2026-12-01T16:10:00Z');
  assert.equal(i.activities.Activity_Docs.done, '2026-12-02T10:00:00Z');
  assert.deepEqual(i.activities.Activity_Docs.checks.in_a, { checked: true, at: '', uri: 'u', note: '', value: '' });
  assert.deepEqual(i.log, [{ at: '2026-12-01T16:10:00Z', event: 'create', element: '', note: '' }]);

  const w = io.parseWorkflow(`id = "w"\nname = "W"\nactivities = { A = { inputs = [ { id = "x", label = "L" } ] } }`);
  assert.deepEqual(w.activities.A, { name: '', inputs: [{ id: 'x', label: 'L', uri: '', link: false, type: 'text', required: true, dataObject: false }] });
  // formato antigo: rule = "all" → obrigatórios; "none"/"any"/"min" → opcionais
  const old = r => io.parseWorkflow(`id = "w"\n[activities.A]\nrule = "${r}"\ninputs = [ { id = "x", label = "L" } ]`).activities.A.inputs[0].required;
  assert.equal(old('all'), true); assert.equal(old('none'), false); assert.equal(old('min'), false);
});

test('erros claros em ficheiros inválidos', () => {
  assert.throws(() => io.parseWorkflow('name = "x"'), /id/);
  assert.throws(() => io.parseWorkflow('id = "w"\nschema = 2'), /esquema/);
  assert.throws(() => io.parseInstance('id = "i"'), /workflow/);
  assert.throws(() => io.parseWorkflow('isto não é toml ='), /./);
});

test('opções e valores de lista/checklist fazem round-trip', () => {
  const io = require('../app/js/toml-io.js');
  const wf = { schema: 1, id: 'x', name: 'X', description: '', updated: '2026-01-02T03:04:05Z', notes: '', activities: { A: { name: 'A',
    inputs: [{ id: 'l', label: 'L', uri: '', link: false, type: 'list', options: ['um, dois', 'tr"ês'], required: true, dataObject: false }] } } };
  assert.deepEqual(io.parseWorkflow(io.serializeWorkflow(wf)), wf);
  const inst = { schema: 1, id: 'i', workflow: 'x', title: 't', created: '2026-01-02T03:04:05Z', updated: '2026-01-02T03:04:05Z', cancelled: false, notes: '', gateways: {},
    activities: { A: { done: '', forced: false, skipped: false, checks: { c: { checked: false, at: '', uri: '', note: '', value: '', values: ['a', 'b'] } } } }, log: [] };
  assert.deepEqual(io.parseInstance(io.serializeInstance(inst)), inst);
});

test('started faz round-trip', () => {
  const io = require('../app/js/toml-io.js');
  const inst = { schema: 1, id: 'i', workflow: 'x', title: 't', created: '2026-01-02T03:04:05Z', updated: '2026-01-02T03:04:05Z', cancelled: false, notes: '', gateways: {},
    activities: { A: { done: '2026-01-03T00:00:00Z', started: '2026-01-02T05:00:00Z', forced: false, skipped: false, checks: {} } }, log: [] };
  assert.deepEqual(io.parseInstance(io.serializeInstance(inst)), inst);
});

test('boundaries fazem round-trip', () => {
  const io = require('../app/js/toml-io.js');
  const inst = { schema: 1, id: 'i', workflow: 'x', title: 't', created: '2026-01-02T03:04:05Z', updated: '2026-01-02T03:04:05Z', cancelled: false, notes: '', gateways: {},
    boundaries: { 'Event.1': '2026-01-03T00:00:00Z' }, activities: {}, log: [] };
  assert.deepEqual(io.parseInstance(io.serializeInstance(inst)), inst);
  inst.boundaryDayOnly = { 'Event.1': true };
  assert.deepEqual(io.parseInstance(io.serializeInstance(inst)), inst);
});

test('limites min/max fazem round-trip', () => {
  const io = require('../app/js/toml-io.js');
  const wf = { schema: 1, id: 'x', name: 'X', description: '', updated: '2026-01-02T03:04:05Z', notes: '', activities: { A: { name: 'A',
    inputs: [{ id: 'n', label: 'N', uri: '', link: false, type: 'money', min: 0, max: 99.5, required: true, dataObject: false },
             { id: 'k', label: 'K', uri: '', link: false, type: 'number', min: -3, required: true, dataObject: false }] } } };
  assert.deepEqual(io.parseWorkflow(io.serializeWorkflow(wf)), wf);
});

test('limites só de aviso fazem round-trip (apenas em dinheiro)', () => {
  const io = require('../app/js/toml-io.js');
  const wf = { schema: 1, id: 'x', name: 'X', description: '', updated: '2026-01-02T03:04:05Z', notes: '', activities: { A: { name: 'A',
    inputs: [{ id: 'n', label: 'N', uri: '', link: false, type: 'money', max: 99.5, limits: 'warn', required: true, dataObject: false }] } } };
  const text = io.serializeWorkflow(wf);
  assert.match(text, /limits = "warn"/);
  assert.deepEqual(io.parseWorkflow(text), wf);
  const other = io.parseWorkflow(text.replace('type = "money"', 'type = "number"'));
  assert.equal(other.activities.A.inputs[0].limits, undefined);
});

test('início e conclusão só com o dia fazem round-trip', () => {
  const io = require('../app/js/toml-io.js');
  const i = { schema: 1, id: 'i', workflow: 'x', title: 't', created: '2026-01-02T03:04:05Z', updated: '2026-01-02T03:04:05Z', cancelled: false, notes: '', gateways: {}, log: [],
    activities: { A: { started: '2026-01-02T12:00:00Z', startedDayOnly: true, done: '2026-01-03T12:00:00Z', doneDayOnly: true, forced: false, skipped: false, checks: {} } } };
  assert.deepEqual(io.parseInstance(io.serializeInstance(i)), i);
});

test('variável e fórmula fazem round-trip', () => {
  const io = require('../app/js/toml-io.js');
  const wf = { schema: 1, id: 'x', name: 'X', description: '', updated: '2026-01-02T03:04:05Z', notes: '', activities: { A: { name: 'A',
    inputs: [{ id: 'd', label: 'D', uri: '', link: false, type: 'date', variable: 'data-início', formula: '$a + ($b - $a) / 3', required: true, dataObject: false }] } } };
  assert.deepEqual(io.parseWorkflow(io.serializeWorkflow(wf)), wf);
});

test('ids com separadores de caminho ou ponto inicial são rejeitados', () => {
  const io = require('../app/js/toml-io.js');
  for (const id of ['../x', 'a/b', 'a\\b', '.', '..', '.oculto'])
    assert.throws(() => io.parseInstance(`schema = 1\nid = ${JSON.stringify(id)}\nworkflow = "w"\n`), /inválido|Invalid/i);
  assert.throws(() => io.parseInstance('schema = 1\nid = "ok"\nworkflow = "../w"\n'), /inválido|Invalid/i);
  assert.throws(() => io.parseWorkflow('schema = 1\nid = "../w"\n'), /inválido|Invalid/i);
});

test('prazos e timers fazem round-trip e a forma é canónica', () => {
  const io = require('../app/js/toml-io.js');
  const wf = { schema: 1, id: 'x', name: 'X', description: '', updated: '2026-01-02T03:04:05Z', notes: '', activities: {
    A: { name: 'A', inputs: [] },
    B: { name: 'B', inputs: [], deadline: { amount: 10, unit: 'days', after: '', basis: 'planned', warn: 0, warnUnit: 'days' } },
    C: { name: 'C', inputs: [], deadline: { amount: 2, unit: 'months', after: 'B', basis: 'actual', warn: 1, warnUnit: 'weeks' } } },
    timers: { T1: { amount: 5, unit: 'days' }, T2: { fraction: '2/3' } } };
  const text = io.serializeWorkflow(wf);
  assert.match(text, /deadline = \{ amount = 10, unit = "days" \}/);
  assert.match(text, /deadline = \{ amount = 2, unit = "months", after = "B", basis = "actual", warn = 1, warn_unit = "weeks" \}/);
  assert.deepEqual(io.parseWorkflow(text), wf);
  assert.equal(io.serializeWorkflow(io.parseWorkflow(text)), text);
});

test('prazos e timers inválidos são ignorados; workflow sem eles não ganha campos', () => {
  const io = require('../app/js/toml-io.js');
  const w = io.parseWorkflow('schema = 1\nid = "x"\n[activities.A]\ndeadline = { amount = -1 }\n[activities.B]\ndeadline = { amount = 3, unit = "anos", basis = "xx" }\n' +
    '[timers.T1]\nfraction = "4/3"\n[timers.T2]\namount = "a"\n');
  assert.equal(w.activities.A.deadline, undefined);
  assert.deepEqual(w.activities.B.deadline, { amount: 3, unit: 'days', after: '', basis: 'planned', warn: 0, warnUnit: 'days' });
  assert.equal(w.timers, undefined);
});

test('prazo com quantidade em texto ou fracionária é lido (arredondado) e não se perde ao regravar', () => {
  const io = require('../app/js/toml-io.js');
  const w = io.parseWorkflow('schema = 1\nid = "x"\n[activities.A]\ndeadline = { amount = "5", unit = "weeks" }\n[activities.B]\ndeadline = { amount = 1.4, unit = "days" }\n');
  assert.equal(w.activities.A.deadline.amount, 5);
  assert.equal(w.activities.B.deadline.amount, 1);
  assert.match(io.serializeWorkflow(w), /deadline = \{ amount = 5, unit = "weeks" \}/);
});

test('todos os workflows e instâncias de exemplo fazem ida e volta sem diferenças', () => {
  const fs = require('node:fs'), path = require('node:path');
  const io = require('../app/js/toml-io.js');
  const root = path.join(__dirname, '..', 'exemplo');
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  const files = walk(root).filter(f => f.endsWith('.toml') && !['users.toml', 'settings.toml'].includes(path.basename(f)));
  const users = fs.readFileSync(path.join(root, 'users.toml'), 'utf8');
  assert.equal(io.serializeUsers(io.parseUsers(users)), users, 'users.toml');
  const settings = fs.readFileSync(path.join(root, 'settings.toml'), 'utf8');
  assert.equal(io.serializeSettings(io.parseSettings(settings)), settings, 'settings.toml');
  assert.ok(files.length > 50, 'ficheiros de exemplo: ' + files.length);
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8'), isWf = path.basename(path.dirname(f)) === 'workflows';
    assert.equal(isWf ? io.serializeWorkflow(io.parseWorkflow(text)) : io.serializeInstance(io.parseInstance(text)), text, path.relative(root, f));
  }
});

test('workflow: path (pasta) faz ida e volta e é normalizado', () => {
  const base = { schema: 1, id: 'x', name: 'X', description: '', updated: '2026-01-02T03:04:05Z', notes: '', activities: {} };
  const s = io.serializeWorkflow(Object.assign({}, base, { path: ['Vendas', 'Clientes'] }));
  assert.match(s, /^path = "Vendas\/Clientes"$/m);
  assert.deepEqual(io.parseWorkflow(s).path, ['Vendas', 'Clientes']);
  assert.equal(io.parseWorkflow(io.serializeWorkflow(base)).path, undefined);
  assert.deepEqual(io.parseWorkflow(s.replace('Vendas/Clientes', ' A // ../B ')).path, ['A', 'B']);
});

test('assignees: ida e volta em workflows e instâncias; ausente e [] são distintos na instância', () => {
  const wf = io.parseWorkflow('schema = 1\nid = "w"\n[activities.A]\nassignees = ["ana", "", "rui", "ana"]\n[activities.B]\nassignees = "ana"\n[activities.C]\nassignees = []\n');
  assert.deepEqual(wf.activities.A.assignees, ['ana', 'rui']);
  assert.equal('assignees' in wf.activities.B, false);
  assert.equal('assignees' in wf.activities.C, false);
  assert.deepEqual(io.parseWorkflow(io.serializeWorkflow(wf)), wf);

  const inst = io.parseInstance('schema = 1\nid = "i"\nworkflow = "w"\n[activities.A]\nassignees = ["rui"]\n[activities.A.checks.x]\nchecked = true\n[activities.B]\nassignees = []\n[activities.C]\ndone = 2026-12-01T10:00:00Z\n');
  assert.deepEqual(inst.activities.A.assignees, ['rui']);
  assert.deepEqual(inst.activities.B.assignees, []);
  assert.equal('assignees' in inst.activities.C, false);
  assert.deepEqual(io.parseInstance(io.serializeInstance(inst)), inst);
});

test('users.toml: ida e volta, repetidos e sem id ignorados, nome em falta = id', () => {
  const users = [{ id: 'ana', name: 'Ana "A" Costa' }, { id: 'rui', name: 'Rui' }];
  assert.deepEqual(io.parseUsers(io.serializeUsers(users)), users);
  assert.deepEqual(io.parseUsers(io.serializeUsers([])), []);
  assert.deepEqual(io.parseUsers('[[users]]\nid = "a"\n[[users]]\nid = "a"\nname = "B"\n[[users]]\nname = "C"\n'), [{ id: 'a', name: 'a' }]);
  assert.throws(() => io.parseUsers('schema = 2'), /não suportada/);
});

test('follow (sub-processo) faz round-trip; omitido quando falso', () => {
  const w = { schema: 1, id: 'w', name: 'W', description: '', updated: '', notes: '', activities: { SP: { name: 'Sub', follow: true, inputs: [] } } };
  const text = io.serializeWorkflow(w);
  assert.match(text, /\[activities\.SP\]\nname = "Sub"\nfollow = true/);
  assert.equal(io.parseWorkflow(text).activities.SP.follow, true);
  assert.doesNotMatch(io.serializeWorkflow(io.parseWorkflow(text.replace('follow = true', 'follow = false'))), /follow/);
});

test('atividades de chamada: calls, called, called_past e called_by fazem ida e volta', () => {
  const io = require('../app/js/toml-io.js');
  const wf = { schema: 1, id: 'x', name: 'X', description: '', updated: '2026-01-02T03:04:05Z', notes: '',
    activities: { A: { name: 'A', inputs: [], calls: 'itsm-ticket' } } };
  assert.deepEqual(io.parseWorkflow(io.serializeWorkflow(wf)), wf);
  const inst = { schema: 1, id: 'i', workflow: 'x', title: 't', created: '2026-01-02T03:04:05Z', updated: '2026-01-02T03:04:05Z', cancelled: false, notes: '', gateways: {},
    calledBy: { workflow: 'pai', instance: 'caso-1', activity: 'Activity.1' },
    activities: { A: { done: '', forced: false, skipped: false, checks: {}, called: { workflow: 'w', instance: 'b' },
      calledPast: [{ workflow: 'w', instance: 'a' }] } }, log: [] };
  assert.deepEqual(io.parseInstance(io.serializeInstance(inst)), inst);
});

test('atividades de chamada: ligações que sairiam da pasta de dados são ignoradas', () => {
  const io = require('../app/js/toml-io.js');
  const inst = io.parseInstance(['schema = 1', 'id = "i"', 'workflow = "x"', 'called_by = { workflow = "..", instance = "a", activity = "A" }',
    '[activities.A]', 'called = { workflow = "w", instance = "../../fora" }',
    'called_past = [{ workflow = "w", instance = "a" }, { workflow = ".w", instance = "b" }, "lixo"]'].join('\n'));
  assert.equal(inst.calledBy, undefined);
  assert.equal(inst.activities.A.called, undefined);
  assert.deepEqual(inst.activities.A.calledPast, [{ workflow: 'w', instance: 'a' }]);
  const wf = io.parseWorkflow('schema = 1\nid = "x"\nname = "X"\n[activities.A]\ncalls = "../fora"');
  assert.equal(wf.activities.A.calls, undefined);
});

test('rebuildActivities mantém calls e newInstance aceita calledBy', () => {
  const model = require('../app/js/model.js');
  const out = model.rebuildActivities({ A: { name: 'A', inputs: [], calls: 'w' } }, [{ id: 'A', name: 'A', dataInputs: [] }]);
  assert.equal(out.A.calls, 'w');
  const by = { workflow: 'pai', instance: 'c', activity: 'A' };
  assert.deepEqual(model.newInstance({ workflow: 'x', title: 't', existingIds: [], calledBy: by }).calledBy, by);
});
