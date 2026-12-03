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
