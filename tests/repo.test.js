const test = require('node:test');
require('../app/js/i18n.js').setLang('pt'); // os testes verificam as mensagens em português
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { MemoryStorage } = require('../app/js/storage.js');
const { Repo } = require('../app/js/repo.js');
const { build } = require('../tools/gen-exemplo.js');

const seed = () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'app/js/exemplo.js'), 'utf8');
  const self = {}; new Function('self', src)(self);
  return self.WF.exemplo;
};
const mk = () => { const s = new MemoryStorage(seed()); return { s, r: new Repo(s, { graphFn: null }) }; };

test('app/js/exemplo.js está em sincronia com exemplo/', () => {
  assert.equal(fs.readFileSync(path.join(__dirname, '..', 'app/js/exemplo.js'), 'utf8'), build());
});

test('listWorkflows e listInstances', async () => {
  const { r } = mk();
  const wfs = await r.listWorkflows();
  assert.deepEqual(wfs.map(w => w.id), ['admissao', 'cprev-template']);
  assert.equal(wfs[0].wf.name, 'Admissão de colaborador');
  assert.equal(wfs[0].instanceCount, 8);
  assert.equal(wfs[1].instanceCount, 0);
  const insts = await r.listInstances('admissao');
  assert.deepEqual(insts.map(i => i.id), ['2026-12-01-joao-silva', '2026-12-02-maria-costa', '2026-12-04-eva-santos', '2026-12-05-david-rocha', '2026-12-08-carla-dias', '2026-12-12-filipe-gomes', '2026-12-13-bruno-alves', '2026-12-16-ana-ferreira']);
  assert.equal(insts[0].inst.title, 'João Silva');
});

test('ficheiro inválido aparece como erro sem rebentar a lista', async () => {
  const { s, r } = mk();
  await s.write('workflows/mau.toml', 'isto não é toml =');
  await s.write('instances/admissao/mau.toml', 'id = "x"');
  const wfs = await r.listWorkflows();
  assert.ok(wfs.find(w => w.id === 'mau').error);
  assert.ok((await r.listInstances('admissao')).find(i => i.id === 'mau').error);
});

test('loadWorkflow e diagrama em falta', async () => {
  const { s, r } = mk();
  const a = await r.loadWorkflow('admissao');
  assert.equal(a.missingDiagram, false);
  assert.match(a.xml, /Activity_Docs/);
  await s.remove('workflows/admissao.bpmn');
  const b = await r.loadWorkflow('admissao');
  assert.equal(b.missingDiagram, true);
  assert.match(b.xml, /startEvent/);
  await assert.rejects(r.loadWorkflow('nao-existe'), /não existe/);
});

test('createWorkflow cria .toml e .bpmn com id único', async () => {
  const { s, r } = mk();
  const w1 = await r.createWorkflow('Nova Ação!', 'desc');
  assert.equal(w1.id, 'nova-acao');
  assert.ok(s.files['workflows/nova-acao.toml'] && s.files['workflows/nova-acao.bpmn']);
  const w2 = await r.createWorkflow('Nova Ação!');
  assert.equal(w2.id, 'nova-acao-2');
  assert.equal((await r.loadWorkflow('nova-acao')).wf.description, 'desc');
});

test('createInstance, saveInstance e id único', async () => {
  const { s, r } = mk();
  const i1 = await r.createInstance('admissao', 'Ana Reis');
  assert.match(i1.id, /^\d{4}-\d\d-\d\d-ana-reis$/);
  assert.ok(s.files['instances/admissao/' + i1.id + '.toml']);
  const i2 = await r.createInstance('admissao', 'Ana Reis');
  assert.equal(i2.id, i1.id + '-2');
  const l = await r.loadInstance('admissao', i1.id);
  l.notes = 'olá';
  await r.saveInstance(l);
  assert.equal((await r.loadInstance('admissao', i1.id)).notes, 'olá');
});

test('conflito: gravar sobre ficheiro alterado por fora', async () => {
  const { s, r } = mk();
  const i = await r.loadInstance('admissao', '2026-12-02-maria-costa');
  assert.equal(await r.changedOnDisk(), false);
  await s.write('instances/admissao/2026-12-02-maria-costa.toml', s.files['instances/admissao/2026-12-02-maria-costa.toml'].text + '\n');
  assert.equal(await r.changedOnDisk(), true);
  i.notes = 'x';
  await assert.rejects(r.saveInstance(i), e => e.code === 'conflict' && /maria-costa/.test(e.path));
  await r.saveInstance(i, { force: true });
  assert.equal(await r.changedOnDisk(), false);
  await r.saveInstance(i); // já sem conflito
});

test('conflito: ficheiro apagado por fora', async () => {
  const { s, r } = mk();
  const i = await r.loadInstance('admissao', '2026-12-02-maria-costa');
  await s.remove('instances/admissao/2026-12-02-maria-costa.toml');
  assert.equal(await r.changedOnDisk(), true);
  await assert.rejects(r.saveInstance(i), e => e.code === 'conflict');
});

test('saveWorkflow grava .bpmn e .toml e atualiza updated', async () => {
  const { s, r } = mk();
  const { wf, xml } = await r.loadWorkflow('admissao');
  await r.saveWorkflow(wf, xml + '<!-- x -->');
  assert.match(s.files['workflows/admissao.bpmn'].text, /<!-- x -->/);
  assert.notEqual(wf.updated, '2026-12-01T16:00:00Z');
  assert.equal((await r.loadWorkflow('admissao')).wf.updated, wf.updated);
});

test('deleteWorkflow remove .toml, .bpmn e instâncias', async () => {
  const { s, r } = mk();
  await r.listWorkflows(); await r.listInstances('admissao');
  await r.deleteWorkflow('admissao');
  assert.deepEqual(Object.keys(s.files), ['workflows/cprev-template.bpmn', 'workflows/cprev-template.toml']);
  assert.equal(await r.changedOnDisk(), false);
});

test('modo só de leitura recusa gravações', async () => {
  const { s } = mk();
  s.readOnly = true;
  const r = new Repo(s, { graphFn: null });
  await r.loadInstance('admissao', '2026-12-02-maria-costa');
  await assert.rejects(r.createWorkflow('x'), /só para leitura/);
  await assert.rejects(r.createInstance('admissao', 'x'), /só para leitura/);
  await assert.rejects(r.deleteWorkflow('admissao'), /só para leitura/);
});

test('MemoryStorage.list distingue ficheiros e pastas', async () => {
  const { s } = mk();
  assert.deepEqual(await s.list(''), [{ name: 'instances', kind: 'dir' }, { name: 'workflows', kind: 'dir' }]);
  assert.deepEqual((await s.list('workflows')).map(e => e.name), ['admissao.bpmn', 'admissao.toml', 'cprev-template.bpmn', 'cprev-template.toml']);
  assert.deepEqual(await s.list('nada'), []);
});

test('listAllInstances junta as instâncias de todos os workflows', async () => {
  const { r } = mk();
  const all = await r.listAllInstances();
  assert.deepEqual(all.map(x => x.wfId + '/' + x.id), ['2026-12-01-joao-silva', '2026-12-02-maria-costa', '2026-12-04-eva-santos', '2026-12-05-david-rocha', '2026-12-08-carla-dias', '2026-12-12-filipe-gomes', '2026-12-13-bruno-alves', '2026-12-16-ana-ferreira'].map(id => 'admissao/' + id));
  assert.equal(all[0].wf.name, 'Admissão de colaborador');
  assert.ok(all[0].inst); // o grafo só existe no browser (DOMParser)
});

test('cloneWorkflow copia diagrama e entregáveis, sem instâncias', async () => {
  const { r } = mk();
  const w = await r.cloneWorkflow('admissao', 'Admissão de colaborador (cópia)');
  assert.equal(w.id, 'admissao-de-colaborador-copia');
  const l = await r.loadWorkflow(w.id);
  const o = await r.loadWorkflow('admissao');
  assert.equal(l.wf.name, 'Admissão de colaborador (cópia)');
  assert.deepEqual(l.wf.activities, o.wf.activities);
  assert.equal(l.xml, o.xml);
  assert.deepEqual(await r.instanceIds(w.id), []);
  assert.equal((await r.instanceIds('admissao')).length, 8);
});

test('instâncias em hierarquia de pastas de profundidade arbitrária', async () => {
  const { s, r } = mk();
  const a = await r.createInstance('admissao', 'Caso A', '2026/Cliente X/Assunto 1');
  const b = await r.createInstance('admissao', 'Caso B', ['2025']);
  assert.ok(s.files[`instances/admissao/2026/Cliente X/Assunto 1/${a.id}.toml`]);
  const r2 = new Repo(s, { graphFn: null });   // repositório novo: descobre as pastas pela leitura
  const rows = await r2.listInstances('admissao');
  assert.deepEqual(rows.find(x => x.id === a.id).folder, ['2026', 'Cliente X', 'Assunto 1']);
  assert.deepEqual(rows.find(x => x.id === b.id).folder, ['2025']);
  assert.deepEqual(rows.find(x => x.id === '2026-12-01-joao-silva').folder, []);
  assert.equal((await r2.loadInstance('admissao', a.id)).title, 'Caso A');
  assert.deepEqual((await r2.instanceFolders('admissao')).map(f => f.join('/')), ['2025', '2026', '2026/Cliente X', '2026/Cliente X/Assunto 1']);
  // mover e apagar
  await r2.moveInstance('admissao', a.id, 'Arquivo/2026');
  assert.ok(!s.files[`instances/admissao/2026/Cliente X/Assunto 1/${a.id}.toml`]);
  assert.deepEqual(await r2.instanceFolder('admissao', a.id), ['Arquivo', '2026']);
  const inst = await r2.loadInstance('admissao', a.id); inst.notes = 'x';
  await r2.saveInstance(inst);
  assert.ok(s.files[`instances/admissao/Arquivo/2026/${a.id}.toml`].text.includes('notes'));
  await r2.deleteInstance('admissao', a.id);
  assert.ok(!s.files[`instances/admissao/Arquivo/2026/${a.id}.toml`]);
  assert.equal((await r2.listAllInstances()).length, 9);
});

test('id duplicado em pastas diferentes: o primeiro prevalece e o outro aparece como erro', async () => {
  const { s, r } = mk();
  const src = s.files['instances/admissao/2026-12-01-joao-silva.toml'].text;
  await s.write('instances/admissao/Arquivo/2026-12-01-joao-silva.toml', src);
  const rows = await r.listInstances('admissao');
  const same = rows.filter(x => x.id === '2026-12-01-joao-silva');
  assert.equal(same.length, 2);
  assert.ok(same.find(x => x.inst && x.folder.length === 0));
  const dup = same.find(x => x.duplicate);
  assert.deepEqual(dup.folder, ['Arquivo']);
  assert.match(dup.error, /duplicado/);
  assert.equal((await r.instanceIds('admissao')).filter(i => i === '2026-12-01-joao-silva').length, 1);
});
