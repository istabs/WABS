// Gera app/js/exemplo.js (modo demonstração) a partir da pasta exemplo/.
// Uso: node tools/gen-exemplo.js
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const EX = path.join(ROOT, 'exemplo');

function walk(dir, rel = '') {
  return fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)
    .flatMap(e => e.isDirectory() ? walk(dir, rel + e.name + '/') : [rel + e.name]);
}

function build() {
  const files = {};
  for (const p of walk(EX)) if (/\.(toml|bpmn)$/.test(p)) files[p] = fs.readFileSync(path.join(EX, p), 'utf8');
  return '/* GERADO por tools/gen-exemplo.js a partir de exemplo/ — não editar à mão. */\n' +
    '(self.WF = self.WF || {}).exemplo = ' + JSON.stringify(files, null, 1) + ';\n';
}

module.exports = { build };
if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, 'app/js/exemplo.js'), build());
  console.log('app/js/exemplo.js gerado');
}
