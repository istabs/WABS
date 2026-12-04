const test = require('node:test');
const assert = require('node:assert/strict');
const version = require('../app/js/version.js');
const pkg = require('../package.json');

test('a versão é SemVer e coincide com package.json', () => {
  assert.match(version, /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/);
  assert.equal(version, pkg.version);
});
