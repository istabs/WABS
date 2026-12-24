# WABS — instruções para o Claude

## Subir a versão

Quando o utilizador der o comando `patch`, `minor` ou `major` (sozinho, como mensagem):

1. Correr `npm run bump -- <patch|minor|major>` (atualiza `package.json` e `app/js/version.js`).
2. Correr `npm test` e confirmar que passa.
3. Fazer commit (incluindo quaisquer alterações pendentes), merge em `main` (`--no-ff`, a partir de um ramo `release/<versão>`) e push para `origin`, sem pedir confirmação.
4. Reportar a versão antiga → nova e o resultado do push.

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
- Correr `npm test` antes do merge; só fundir se passar.
- Commit, merge e push só quando o utilizador o pedir (ou pelo comando `patch`/`minor`/`major`).

## Planos

Qualquer plano (em resposta, em modo de plano ou em ficheiro) termina sempre com uma tabela que indica, para cada fase, o modelo e o esforço aconselhados:

| Fase | Modelo aconselhado | Esforço aconselhado |
|---|---|---|
| 1. … | Fable / Opus / Sonnet / Haiku | low / medium / high / xhigh / max |

Uma linha por fase do plano, pela mesma ordem; a tabela é a última coisa do plano.
