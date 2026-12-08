const test = require('node:test');
require('../app/js/i18n.js').setLang('pt'); // os testes verificam as mensagens em português
const assert = require('node:assert/strict');
const u = require('../app/js/util.js');

test('slug remove acentos e pontuação', () => {
  assert.equal(u.slug('Admissão de João!'), 'admissao-de-joao');
  assert.equal(u.slug('  --Ação  ção-- '), 'acao-cao');
  assert.equal(u.slug(''), '');
});

test('randomId tem prefixo e tamanho', () => {
  const id = u.randomId('in_');
  assert.match(id, /^in_[a-z0-9]{6}$/);
  assert.notEqual(u.randomId('in_'), u.randomId('in_'));
});

test('nowIso sem milissegundos', () => {
  assert.equal(u.nowIso(new Date('2026-12-01T16:00:00.123Z')), '2026-12-01T16:00:00Z');
  assert.match(u.nowIso(), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
});

test('parseFolder: profundidade arbitrária e nomes saneados', () => {
  const { parseFolder, folderLabel } = require('../app/js/util.js');
  assert.deepEqual(parseFolder('2026/Cliente A/ Assunto '), ['2026', 'Cliente A', 'Assunto']);
  assert.deepEqual(parseFolder('/a//../b/./c:d/'), ['a', 'b', 'cd']);
  assert.deepEqual(parseFolder(''), []);
  assert.equal(folderLabel(['a', 'b']), 'a / b');
});

test('multiSort: vários critérios, vazios no fim, estável', () => {
  const { multiSort } = require('../app/js/util.js');
  const cols = { f: { value: r => r.f }, n: { value: r => r.n } };
  const rows = [{ f: ['2026', 'b'], n: 1 }, { f: ['2025'], n: 2 }, { f: ['2026', 'a'], n: 3 }, { f: [], n: 4 }, { f: ['2026', 'a'], n: 5 }];
  assert.deepEqual(multiSort(rows, [{ key: 'f', dir: 'asc' }, { key: 'n', dir: 'desc' }], cols).map(r => r.n), [2, 5, 3, 1, 4]);
  assert.deepEqual(multiSort(rows, [{ key: 'f', dir: 'desc' }], cols).map(r => r.n), [1, 3, 5, 2, 4]);
  assert.deepEqual(multiSort([{ n: 10 }, { n: 9 }], [{ key: 'n', dir: 'asc' }], cols).map(r => r.n), [9, 10]);
});

test('safeUri: só http(s), mailto e relativos; resiste a tabs/controlo no esquema', () => {
  const { safeUri, parseFolder } = require('../app/js/util.js');
  for (const ok of ['https://a.pt/x.pdf', 'HTTP://a', 'mailto:a@b.pt', 'docs/x.pdf', '/x', '#a', 'a:b'.replace('a', 'https')]) assert.ok(safeUri(ok), ok);
  for (const bad of ['javascript:alert(1)', ' JavaScript:1', 'java\tscript:alert(1)', 'java\nscript:1', '\u0001javascript:1', 'jav&#x09;ascript:1'.replace('&#x09;', '​'),
    'data:text/html,x', 'vbscript:x', 'file:///etc/passwd', 'blob:x', '', '   ', null]) assert.equal(safeUri(bad), null, String(bad));
  assert.deepEqual(parseFolder('.git/.hidden/ok'), ['git', 'hidden', 'ok']);
});

test('router: %-sequência malformada dá notfound em vez de lançar', () => {
  global.WF = { ui: {} }; global.document = undefined;
  require('../app/js/ui/router.js');
  assert.equal(global.WF.ui.router.parse('#/w/%E0%A4%A').name, 'notfound');
  assert.equal(global.WF.ui.router.parse('#/w/x/i/y').name, 'instance');
  delete global.WF;
});

test('localPath: file:/// vira caminho local decodificado; outros esquemas não', () => {
  const { localPath } = require('../app/js/util.js');
  assert.equal(localPath('file:///home/ana/Docs/Projeto%20X/a.pdf'), '/home/ana/Docs/Projeto X/a.pdf');
  assert.equal(localPath('file:///C:/Docs/a.pdf'), 'C:/Docs/a.pdf');
  assert.equal(localPath('file://servidor/partilha/a.pdf'), '//servidor/partilha/a.pdf');
  assert.equal(localPath('file://localhost/tmp/a.pdf'), '/tmp/a.pdf');
  for (const no of ['https://a.pt/x.pdf', '/home/ana/a.pdf', 'file:', 'file://', '', null]) assert.equal(localPath(no), null, String(no));
});

test('docsPath: docs:caminho relativo, sem "..", e docsType nunca devolve HTML/SVG', () => {
  const { docsPath, docsType } = require('../app/js/util.js');
  assert.equal(docsPath('docs:requisitos/Relatorio%20final.pdf'), 'requisitos/Relatorio final.pdf');
  assert.equal(docsPath('docs:/a\\b//c.pdf'), 'a/b/c.pdf');
  assert.equal(docsPath('DOCS:x.txt'), 'x.txt');
  for (const no of ['docs:', 'docs:../x.pdf', 'docs:a/../x', 'docs:./x', 'https://a.pt/x', 'x.pdf', null]) assert.equal(docsPath(no), null, String(no));
  assert.equal(docsType('a.PDF'), 'application/pdf');
  for (const f of ['a.html', 'a.svg', 'a.xml', 'a.js']) assert.equal(docsType(f), 'text/plain', f);
  assert.equal(docsType('a.docx'), 'application/octet-stream');
});

test('addPeriod: dias, semanas e meses (fim do mês, anos bissextos, negativos)', () => {
  assert.equal(u.addPeriod('2026-12-30', 3, 'days'), '2027-01-02');
  assert.equal(u.addPeriod('2026-12-01', 2, 'weeks'), '2026-12-15');
  assert.equal(u.addPeriod('2026-01-31', 1, 'months'), '2026-02-28');
  assert.equal(u.addPeriod('2028-01-31', 1, 'months'), '2028-02-29');
  assert.equal(u.addPeriod('2026-11-15', 3, 'months'), '2027-02-15');
  assert.equal(u.addPeriod('2026-01-15', -2, 'months'), '2025-11-15');
  assert.equal(u.addPeriod('2026-03-10', -10, 'days'), '2026-02-28');
  assert.equal(u.addPeriod('2026-12-01', 0, 'days'), '2026-12-01');
  assert.equal(u.addPeriod('2026-02-30', 1, 'days'), '');
  assert.equal(u.addPeriod('2026-12-01', 1, 'anos'), '');
});

test('diffDays e localDate', () => {
  assert.equal(u.diffDays('2026-12-01', '2026-12-04'), 3);
  assert.equal(u.diffDays('2026-12-04', '2026-12-01'), -3);
  assert.equal(u.diffDays('2026-02-27', '2026-03-01'), 2);
  assert.ok(Number.isNaN(u.diffDays('x', '2026-12-01')));
  const d = new Date(2026, 11, 8, 12, 0, 0);
  assert.equal(u.localDate(u.nowIso(d)), '2026-12-08');
  assert.equal(u.localDate('lixo'), '');
});
