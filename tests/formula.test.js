const test = require('node:test');
require('../app/js/i18n.js').setLang('pt');
const assert = require('node:assert/strict');
const F = require('../app/js/formula.js');
const run = (src, vars) => F.evaluate(F.parse(src).ast, n => vars[n]);

test('aritmética, precedência, parênteses e menos unário', () => {
  assert.equal(run('1 + 2 * 3', {}), 7);
  assert.equal(run('(1 + 2) * 3', {}), 9);
  assert.equal(run('-$a + 10 / 4', { a: 1 }), 1.5);
});

test('hífen: nome entre letras; subtração com espaços', () => {
  assert.deepEqual(F.parse('$prazo-propostas / 3').vars, ['prazo-propostas']);
  assert.equal(run('$a-b - 1', { 'a-b': 5 }), 4);
  assert.equal(run('$x -1', { x: 5 }), 4);
  assert.ok(F.validName('data-início')); assert.ok(!F.validName('a-1')); assert.ok(!F.validName('1a')); assert.ok(!F.validName('a b'));
});

test('variável em falta e divisão por zero dão null; sintaxe inválida lança', () => {
  assert.equal(run('$a / 3', {}), null);
  assert.equal(run('1 / 0', {}), null);
  assert.throws(() => F.parse('1 +'), /inválida/);
  assert.throws(() => F.parse('(1'), /inválida/);
  assert.throws(() => F.parse('1 # 2'), /carácter/);
  assert.throws(() => F.parse('a + 1'), /carácter/, 'variáveis levam $');
  assert.throws(() => F.parse('$ + 1'), /carácter/);
  assert.throws(() => F.parse(''), /inválida/);
});

test('datas: dias desde 1970; exemplo data-início + (prazo - data-início) / 3', () => {
  const v = { 'data-início': F.toNum('date', '2026-01-01'), 'prazo-propostas': F.toNum('date', '2026-01-31') };
  assert.equal(F.fromNum('date', run('$data-início + ($prazo-propostas - $data-início) / 3', v)), '2026-01-11');
  assert.equal(F.fromNum('money', 1234.5), '1234.50');
  assert.equal(F.toNum('text', 'x'), undefined);
});
