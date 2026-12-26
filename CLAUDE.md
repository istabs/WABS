# WABS — instruções para o Claude

## Subir a versão

Quando o utilizador der o comando `patch`, `minor` ou `major` (sozinho, como mensagem):

1. Correr `npm run bump -- <patch|minor|major>` (atualiza `package.json` e `app/js/version.js`, e escreve a nova impressão digital em `sw.js` e `app/js/build.js`).
2. Correr `npm test` e confirmar que passa.
3. Fazer commit (incluindo quaisquer alterações pendentes), merge em `main` (`--no-ff`, a partir de um ramo `release/<versão>`) e push para `origin`, sem pedir confirmação.
4. Reportar a versão antiga → nova e o resultado do push, com a nota de publicação de «Alterar ficheiros da aplicação» (passo 5).

## Ramos e alterações

Nunca alterar nem fazer commit diretamente em `main`. Cada alteração vive no seu próprio ramo, criado a partir de `main` atualizado, e entra em `main` por merge `--no-ff` (como no histórico: «Merge feature/…»).

Prefixos dos ramos (nome em minúsculas, com hífenes, descritivo e curto):

| Prefixo | Quando | Exemplo |
|---|---|---|
| `feature/` | funcionalidade nova ou melhoria | `feature/ordenar-workflows` |
| `fix/` | correção de um erro | `fix/rota-ao-trocar-pasta` |
| `hotfix/` | correção urgente de algo já publicado | `hotfix/gravar-toml` |
| `release/` | subida de versão (`release/1.0.2`) | `release/1.0.2` |
| `docs/` | só documentação ou instruções | `docs/claude-md` |
| `refactor/` | reestruturação sem mudar comportamento | `refactor/util-sort` |
| `chore/` | tarefas de manutenção (scripts, configuração) | `chore/vscode-launch` |

Regras:

- Um ramo por assunto: não misturar alterações não relacionadas no mesmo ramo. Se houver alterações pendentes de assuntos diferentes, separá-las em ramos e commits distintos.
- Mensagens de commit em português, no imperativo ou descritivas, curtas na primeira linha.
- Correr `npm test` antes do merge; só fundir se passar. Se o ramo alterou ficheiros da aplicação, `npm run stamp` vem antes (secção seguinte).
- Commit, merge e push só quando o utilizador o pedir (ou pelo comando `patch`/`minor`/`major`).

## Alterar ficheiros da aplicação

A aplicação arranca da cache do service worker, que tem o nome da impressão digital dos ficheiros (`BUILD` em `sw.js`, igual a `WF.build` em `app/js/build.js`). É essa impressão que leva uma alteração até à aplicação instalada. Mantê-la certa faz parte de cada alteração: é o Claude que o faz, sem o utilizador ter de pedir nem de se lembrar.

Ficheiros da aplicação: `index.html`, `manifest.webmanifest`, `sw.js` e tudo em `app/`, `vendor/` e `assets/` (inclui `app/js/exemplo.js` quando é gerado de novo por `tools/gen-exemplo.js`). Sempre que uma alteração toque num deles:

1. **Ficheiro novo ou removido.** Um script, folha de estilos ou imagem novos da página entram em `index.html` (os scripts com `defer`, na ordem em que têm de correr) **e** na lista `FILES` de `sw.js`; um ficheiro removido sai dos dois.
2. **Carimbar.** No fim das edições, correr `npm run stamp`. Voltar a correr se houver mais edições depois: a impressão tem de ser a dos ficheiros tal como vão para o commit.
3. **Testar.** Correr `npm test` depois de carimbar (falha enquanto a impressão estiver desatualizada, ou se um ficheiro da página faltar em `FILES`). `sw.js` e `app/js/build.js` alterados pelo carimbo fazem parte da mesma alteração e vão no mesmo commit.
4. **Dizer como ver a alteração.** Ao reportar o trabalho, dizer ao utilizador como a ver em `http://localhost:8000`: a página corre a cópia do worker, por isso recarregar uma vez, esperar pelo aviso «Há uma nova versão da aplicação» e carregar em **Recarregar** (ou recarregar com Shift, que ignora o worker). Aberta por duplo clique (`file://`) não há worker: basta recarregar. Se for o Claude a verificar no browser, segue o mesmo caminho, depois do passo 2.
5. **Nota de publicação.** Ao reportar um push para `main` (que publica no GitHub Pages), lembrar que a primeira abertura da aplicação instalada ainda corre a versão anterior, e que o aviso com **Recarregar** aparece um ou dois segundos depois.

Alterações só a documentação, testes ou ferramentas (`README.md`, `CLAUDE.md`, `tests/`, `tools/`, `exemplo/`) não mudam a impressão: os passos 2, 4 e 5 não se aplicam.

## Planos

Qualquer plano (em resposta, em modo de plano ou em ficheiro) termina sempre com uma tabela que indica, para cada fase, o modelo e o esforço aconselhados:

| Fase | Modelo aconselhado | Esforço aconselhado |
|---|---|---|
| 1. … | Fable / Opus / Sonnet / Haiku | low / medium / high / xhigh / max |

Uma linha por fase do plano, pela mesma ordem; a tabela é a última coisa do plano.
