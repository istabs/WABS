const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const i18n = require('../app/js/i18n.js');

const ROOT = path.join(__dirname, '..', 'app/js');
const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name !== 'i18n') walk(p); }
    else if (e.name.endsWith('.js') && !['i18n.js', 'exemplo.js'].includes(e.name)) files.push(p);
  }
})(ROOT);
for (const f of fs.readdirSync(path.join(ROOT, 'i18n'))) require(path.join(ROOT, 'i18n', f));

const KEY = /\bt\('((?:[^'\\\n]|\\.)*)'/g;
const unesc = s => s.replace(/\\(.)/g, (m, c) => c === 'n' ? '\n' : c);
const ph = s => (s.match(/\{\w+\}/g) || []).sort().join(',');
const used = new Map();
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(KEY)) used.set(unesc(m[1]), path.relative(ROOT, f));
}

test('todas as chaves t() têm tradução em en, fr e de, com os mesmos marcadores', () => {
  assert.ok(used.size > 100, 'extraiu ' + used.size + ' chaves');
  const problems = [];
  for (const [key, file] of used) {
    const e = i18n._dict[key];
    for (const l of ['en', 'fr', 'de']) {
      if (!e || !e[l]) problems.push(file + ' [' + l + '] falta: ' + key);
      else if (ph(e[l]) !== ph(key)) problems.push(file + ' [' + l + '] marcadores: ' + key);
    }
  }
  assert.deepEqual(problems, []);
});

test('o dicionário não tem entradas sem uso', () => {
  const unused = Object.keys(i18n._dict).filter(k => !used.has(k));
  assert.deepEqual(unused, []);
});

test('t(): língua por omissão inglês, pt devolve a chave, substituição de marcadores', () => {
  i18n.add({ 'Olá {nome}': { en: 'Hello {nome}', de: 'Hallo {nome}' } });
  assert.equal(i18n.getLang(), 'en');
  assert.equal(i18n.t('Olá {nome}', { nome: 'Ana' }), 'Hello Ana');
  i18n.setLang('de'); assert.equal(i18n.t('Olá {nome}', { nome: 'Ana' }), 'Hallo Ana');
  i18n.setLang('fr'); assert.equal(i18n.t('Olá {nome}', { nome: 'Ana' }), 'Olá Ana', 'sem tradução → chave');
  i18n.setLang('pt'); assert.equal(i18n.t('Olá {nome}', { nome: 'Ana' }), 'Olá Ana');
  i18n.setLang('xx'); assert.equal(i18n.getLang(), 'pt', 'língua inválida é ignorada');
  delete i18n._dict['Olá {nome}'];
});
