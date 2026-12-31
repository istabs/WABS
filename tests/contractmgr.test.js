/* Pasta do ContractMgr (só leitura): concursos ligados e entradas do journal vindas do diário de uma atividade. */
const test = require('node:test');
const assert = require('node:assert/strict');
const CM = require('../app/js/contractmgr.js');
const { MemoryStorage, readOnlyView } = require('../app/js/storage.js');

const REF = { workflow: 'w', instance: 'i', activity: 'A' };
const note = (id, extra) => Object.assign({ id, at: '2026-12-10T10:00:00Z', by: 'ana', byName: 'Ana', text: 'nota ' + id, body: 'corpo' }, extra);
const entry = (id, extra) => '\n[[journal]]\nid = "n' + id + '"\ndate = 2026-12-10\nauthor_name = "Rui"\ndescription = "journal ' + id + '"\n' +
  'source = "wabs:w/i/A/' + id + '"\nbody = "<p>corpo</p>"\n' + (extra || '');
const tender = (name, o) => 'schema = 1\naka = "' + name + '"\nstate = "go"\n' +
  (o && o.head !== undefined ? o.head : 'sync = true\nsync_workflow = "w"\nsync_instance = "i"\n') +
  '\n[phases]\ngo = { due_on = 2026-01-05, real_on = 2026-01-05 }\n' +
  '\n[synced]\n"phases.go.real_on" = "2026-01-05"\n' + ((o && o.synced) || []).map((id) => '"journal.' + id + '" = "A"\n').join('') + ((o && o.journal) || '');
const read = (files, cache) => CM.read(new MemoryStorage(Object.fromEntries(Object.entries(files).map(([k, v]) => ['tenders/' + k, v]))), cache);
const states = (rows) => rows.map((r) => [r.id, r.state, r.journals.join(), r.pending.join()]);

test('parseSource: só o formato do contrato', () => {
  assert.deepEqual(CM.parseSource('wabs:w/i/A/j1'), { workflow: 'w', instance: 'i', activity: 'A', id: 'j1' });
  for (const bad of ['', 'wabs:w/i/A', 'wabs:w/i/A/j1/x', 'wabs:w//A/j1', 'x:w/i/A/j1', null, 3, {}]) assert.equal(CM.parseSource(bad), null);
});

test('linked: só concursos marcados que nomeiam esta instância; nenhum, um e vários', async () => {
  const { tenders, problems } = await read({
    '1.toml': tender('Um'), '2.toml': tender('Dois'), '3.toml': tender('Outra', { head: 'sync = true\nsync_workflow = "w"\nsync_instance = "x"\n' }),
    '4.toml': tender('Por marcar', { head: 'sync_workflow = "w"\nsync_instance = "i"\n' }), '5.toml': tender('Sem sync', { head: '' })
  });
  assert.deepEqual(problems, []);
  assert.deepEqual(CM.linked(tenders, 'w', 'i').map((x) => x.name), ['Um', 'Dois']);
  assert.deepEqual(CM.linked(tenders, 'w', 'nada'), []);
  assert.deepEqual(CM.linked([], 'w', 'i'), []);
});

test('nome do concurso: aka, internal_id, reference ou o id', () => {
  const name = (s) => CM.parseTender('12', s).name;
  assert.equal(name('aka = "a"\ninternal_id = "b"'), 'a');
  assert.equal(name('aka = ""\ninternal_id = "b"'), 'b');
  assert.equal(name('reference = "c"'), 'c');
  assert.equal(name('aka = 3'), '12');
});

test('merge: sem pasta ou sem concurso ligado, o diário tal como está, mais recentes primeiro', async () => {
  const notes = [note('a'), note('b', { at: '2026-12-11T10:00:00Z' }), note('c', { at: '2026-12-11T10:00:00Z' })];
  assert.deepEqual(states(CM.merge(notes, null, REF)), [['c', '', '', ''], ['b', '', '', ''], ['a', '', '', '']]);
  const { tenders } = await read({ '1.toml': tender('Um', { head: '' }) });
  assert.deepEqual(states(CM.merge(notes.slice(0, 1), tenders, REF)), [['a', '', '', '']]);
  assert.deepEqual(CM.merge([], tenders, REF), []);
});

test('merge: por sincronizar, no journal, importada e apagada, e só no journal', async () => {
  const { tenders } = await read({ '1.toml': tender('Um', { synced: ['b', 'c', 'd'], journal: entry('b') + entry('d') }) });
  const rows = CM.merge([note('a'), note('b'), note('c')], tenders, REF);
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.deepEqual(['a', 'b', 'c', 'd'].map((id) => [by[id].state, by[id].journals.join(), by[id].pending.join()]),
    [['pending', '', 'Um'], ['journal', 'Um', ''], ['gone', '', ''], ['journal', 'Um', '']]);
  assert.equal(by.a.text, 'nota a');
  assert.deepEqual([by.b.text, by.b.byName, by.b.body, by.b.html], ['journal b', 'Rui', '', '<p>corpo</p>'], 'vale a versão do journal');
  assert.deepEqual([by.b.at, by.b.date], ['2026-12-10T10:00:00Z', ''], 'mesmo dia: mantém a hora');
  assert.deepEqual([by.d.at, by.d.date], ['', '2026-12-10']);
});

test('merge: o dia alterado no journal é o que se mostra', async () => {
  const { tenders } = await read({ '1.toml': tender('Um', { journal: entry('a').replace('2026-12-10', '2026-12-08') }) });
  const [r] = CM.merge([note('a')], tenders, REF);
  assert.deepEqual([r.at, r.date], ['', '2026-12-08']);
});

test('merge: só as entradas desta atividade, instância e workflow', async () => {
  const other = (s) => entry('z').replace('wabs:w/i/A/z', s);
  const { tenders } = await read({ '1.toml': tender('Um', { journal: other('wabs:w/i/B/z') + other('wabs:w/x/A/z') + other('wabs:x/i/A/z') + other('wabs:w/i/A') }) });
  assert.deepEqual(CM.merge([], tenders, REF), []);
});

test('merge: vários lotes, com uma entrada partilhada (also) e outra que falta num deles', async () => {
  const { tenders } = await read({ '1.toml': tender('Um', { journal: entry('a', 'also = ["2", "nada"]\n') + entry('b') }), '2.toml': tender('Dois') });
  assert.deepEqual(states(CM.merge([note('a'), note('b')], tenders, REF)), [['b', 'journal', 'Um', 'Dois'], ['a', 'journal', 'Um,Dois', '']]);
});

test('merge: a entrada vê-se mesmo que o concurso já não esteja ligado', async () => {
  const { tenders } = await read({ '1.toml': tender('Um', { head: '', journal: entry('a') }) });
  assert.deepEqual(states(CM.merge([note('a')], tenders, REF)), [['a', 'journal', 'Um', '']]);
});

test('read: um ficheiro ilegível ou grande demais não impede os outros', async () => {
  const { tenders, problems } = await read({ '1.toml': tender('Um'), '2.toml': 'isto não é TOML', '3.toml': '# ' + 'x'.repeat(CM.MAX_FILE), 'nota.md': 'x', '.tmp.toml': 'x' });
  assert.deepEqual(tenders.map((x) => x.name), ['Um']);
  assert.deepEqual(problems.map((p) => p.path), ['tenders/2.toml', 'tenders/3.toml']);
  assert.ok(problems[0].reason);
  assert.equal(problems[1].reason, '');
  assert.deepEqual(await read({}), { tenders: [], problems: [] });
});

test('read: valores de tipo errado ou hostis ignoram-se', () => {
  const x = CM.parseTender('1', 'aka = ["x"]\nsync = "true"\nsync_workflow = 3\njournal = [1, "a", { source = 5 }, { source = "wabs:w/i/A/__proto__", date = "ontem", description = 7, body = false, also = "2", author_name = [] }]\n' +
    '[synced]\n"journal.__proto__" = "A"\n"journal.constructor" = 3\n');
  assert.deepEqual([x.name, x.sync, x.workflow], ['1', false, '']);
  assert.deepEqual(x.entries, [{ from: { workflow: 'w', instance: 'i', activity: 'A', id: '__proto__' }, date: '', byName: '', text: '', html: '', also: [] }]);
  assert.deepEqual(Object.keys(x.imported), ['__proto__', 'constructor']);
  assert.equal(CM.parseTender('1', 'synced = 1\njournal = "x"').entries.length, 0);
  assert.equal(CM.merge([note('toString')], [Object.assign(CM.parseTender('1', tender('Um')))], REF)[0].state, 'pending', 'um id com nome de Object.prototype não conta como importado');
});

test('read: a cache só serve enquanto o ficheiro não muda', async () => {
  const st = new MemoryStorage({ 'tenders/1.toml': tender('Um') }), cache = new Map();
  const first = (await CM.read(st, cache)).tenders[0];
  assert.equal((await CM.read(st, cache)).tenders[0], first);
  await st.write('tenders/1.toml', tender('Novo'));
  assert.equal((await CM.read(st, cache)).tenders[0].name, 'Novo');
});

test('a pasta do ContractMgr nunca é escrita: a vista só tem list e read', async () => {
  const st = new MemoryStorage({ 'tenders/1.toml': tender('Um') });
  for (const k of ['write', 'remove', 'removeDir']) st[k] = () => { throw new Error('escreveu'); };
  const view = readOnlyView(st);
  assert.deepEqual(Object.keys(view).sort(), ['list', 'name', 'read', 'readOnly']);
  assert.equal((await CM.read(view)).tenders.length, 1);
});
