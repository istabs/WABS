// Sobe a versão em package.json e app/js/version.js e escreve a nova impressão digital dos ficheiros da aplicação
// em sw.js e app/js/build.js (tools/stamp.js): version.js é um desses ficheiros, por isso a impressão muda com a versão.
// Uso: npm run bump -- patch|minor|major   (ou um valor explícito: npm run bump -- 1.2.3)
//
// Segue o SemVer (MAJOR.MINOR.PATCH):
// +----------------------------------------+-------+---------------+
// | Quando	                                | Tipo  | Exemplo       |
// +========================================+=======+===============+
// | Correções pequenas, sem funcionalidade | patch | 1.0.1 → 1.0.2 |
// | nova                                   |       |               |
// +----------------------------------------+-------+---------------+
// | Funcionalidade nova compatível com os  | minor | 1.0.1 → 1.1.0 |
// | dados existentes                       |       |               |
// +----------------------------------------+-------+---------------+
// | Mudança que quebra compatibilidade,    | major | 1.0.1 → 2.0.0 |
// | por exemplo no formato dos ficheiros   |       |               |
// +----------------------------------------+-------+---------------+

const fs = require('node:fs');
const path = require('node:path');

const pkgFile = path.join(__dirname, '..', 'package.json');
const verFile = path.join(__dirname, '..', 'app', 'js', 'version.js');
const arg = process.argv[2];
const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(pkg.version);
if (!m) { console.error('Versão atual inválida: ' + pkg.version); process.exit(1); }
let [maj, min, pat] = m.slice(1).map(Number);

let next;
if (arg === 'patch') next = [maj, min, pat + 1].join('.');
else if (arg === 'minor') next = [maj, min + 1, 0].join('.');
else if (arg === 'major') next = [maj + 1, 0, 0].join('.');
else if (/^\d+\.\d+\.\d+$/.test(arg || '')) next = arg;
else { console.error('Uso: npm run bump -- patch|minor|major|X.Y.Z'); process.exit(1); }

const ver = fs.readFileSync(verFile, 'utf8');
if (!/return '\d+\.\d+\.\d+';/.test(ver)) { console.error('Não encontrei a versão em ' + verFile); process.exit(1); }
fs.writeFileSync(verFile, ver.replace(/return '\d+\.\d+\.\d+';/, "return '" + next + "';"));
fs.writeFileSync(pkgFile, fs.readFileSync(pkgFile, 'utf8').replace(/("version":\s*")[^"]+/, '$1' + next));
console.log(pkg.version + ' → ' + next + ', impressão digital ' + require('./stamp.js').stamp().value);
