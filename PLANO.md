# Plano — Aplicação de workflows BPMN sem servidor

## Contexto

Pretende-se uma aplicação para **desenhar workflows em BPMN** e **seguir instâncias** desses workflows, acedida pelo browser, **sem servidor e sem base de dados**: todos os registos vivem em ficheiros de texto (`.toml`, com o diagrama em `.bpmn`) numa pasta local. Alterar um workflow tem de se refletir de imediato em todas as suas instâncias. Cada atividade tem uma lista editável de entregáveis (ex.: documentos), cada uma com checkbox e link opcional, e uma condição sobre as checkboxes para poder ser concluída.

A pasta do projeto (`/Users/abs/Projects/Workflow`) está vazia (`index.html` com 0 bytes), por isso é uma construção de raiz. O plano está escrito para ser executado por Opus ou Sonnet, um marco por sessão.

### Decisões já tomadas com o utilizador

| Tema | Decisão |
|---|---|
| Armazenamento | Pasta local via File System Access API (Chrome/Edge). Noutros browsers: modo só de leitura. |
| Formato | **TOML** para workflows e instâncias; diagrama num ficheiro **`.bpmn`** normal ao lado. (Preferido a md + frontmatter YAML: os registos são estado aninhado quase sem prosa, e o TOML é mais robusto à edição manual e à sincronização.) |
| Progressão | Guiada pelo fluxo BPMN, com override (forçar/saltar) registado no histórico. |
| Entregáveis | Lista editável no painel da atividade **e** Data Objects BPMN ligados à atividade entram automaticamente na lista. |
| Links | URI de referência no workflow + URI do documento concreto em cada instância. |

### Ideia central da arquitetura

**A instância não guarda cópia do workflow nem "posição atual".** Guarda apenas *factos* indexados por ids estáveis (atividade X concluída em tal data; entrada Y marcada; gateway Z decidiu o fluxo W). O estado visível (o que está ativo, pendente, concluído) é **sempre derivado** em tempo real a partir de `definição atual do workflow + factos da instância`. Assim, qualquer alteração ao workflow aplica-se a todas as instâncias sem migrações.

---

## Stack e restrições (obrigatórias)

- **Sem build em execução, sem framework.** HTML + CSS + JavaScript em *scripts clássicos* (não ES modules — não carregam em `file://`). Namespace global único `WF`.
- Bibliotecas em `vendor/`, com versão fixa:
  - `bpmn-js@18.33.1` (descarregar de unpkg com `curl`): `dist/bpmn-modeler.production.min.js`, `dist/bpmn-navigated-viewer.production.min.js`, `dist/assets/diagram-js.css`, `dist/assets/bpmn-js.css`, `dist/assets/bpmn-font/` (usar `css/bpmn-embedded.css`, que embute a fonte).
  - `smol-toml@1.9.1` — só publica ESM/CJS, por isso gera-se **uma única vez** um bundle clássico e guarda-se o resultado em `vendor/`. Numa pasta temporária fora do projeto:
    ```
    npm init -y && npm install smol-toml@1.9.1 esbuild
    npx esbuild node_modules/smol-toml/dist/index.js --bundle --minify --format=iife --global-name=TOML \
      --footer:js="if(typeof module==='object'&&module.exports)module.exports=TOML;" \
      --outfile=/Users/abs/Projects/Workflow/vendor/smol-toml/smol-toml.js
    ```
    O rodapé permite `require()` nos testes em Node. Registar o comando no README. O projeto não fica com `package.json` nem `node_modules`.
- Os dois UMD do bpmn-js definem ambos `window.BpmnJS`. Carregar o viewer, guardar `window.BpmnViewer = window.BpmnJS` num `<script>` inline, depois carregar o modeler e guardar `window.BpmnModeler = window.BpmnJS`.
- Interface em português (pt-PT), textos diretamente no código.
- A lógica (formatos, grafo, motor) fica em módulos **puros**, sem DOM, utilizáveis no browser e em Node para testes (`node --test`, sem dependências). Padrão de cada módulo puro:
  ```js
  (function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else (root.WF = root.WF || {}).engine = api;   // nome do módulo
  })(typeof self !== 'undefined' ? self : globalThis, function () { /* ... */ return {}; });
  ```

## Estrutura do projeto

```
index.html                 entrada única; carrega vendor + app/js por ordem
app/css/app.css
app/js/util.js             slug, ids aleatórios, datas ISO, helper h() para DOM
app/js/toml-io.js          [puro] leitura (smol-toml) e escrita (serializador próprio) de workflows e instâncias
app/js/model.js            [puro] normalização/validação de workflow e instância; fusão com Data Objects
app/js/bpmn-graph.js       XML BPMN → grafo simples (DOMParser)
app/js/engine.js           [puro] derive(), avaliação de condições, ações
app/js/storage.js          adaptadores de pasta (leitura/escrita, só leitura) + persistência do handle
app/js/repo.js             carregar/gravar workflows e instâncias, cache, deteção de conflitos
app/js/ui/router.js        router por hash
app/js/ui/home.js          lista de workflows
app/js/ui/workflow.js      página do workflow (instâncias)
app/js/ui/designer.js      editor BPMN + painel de propriedades
app/js/ui/instance.js      seguimento de uma instância
app/js/main.js             arranque
vendor/bpmn-js/…  vendor/smol-toml/smol-toml.js
tests/*.test.js            node --test
exemplo/                   pasta de dados de exemplo (workflows/ e instances/)
PLANO.md  README.md
```

---

## Formato dos dados

Pasta de dados escolhida pelo utilizador (independente da pasta da app):

```
<pasta>/workflows/<workflow-id>.toml      configuração: condições e entregáveis por atividade
<pasta>/workflows/<workflow-id>.bpmn      diagrama BPMN 2.0 (XML normal, abre em qualquer editor BPMN)
<pasta>/instances/<workflow-id>/<instance-id>.toml
```

### Leitura e escrita (`toml-io.js`)

- **Leitura** com `TOML.parse` (tolera qualquer TOML válido escrito à mão). Valores de data vêm como objetos `Date`: normalizar para string `AAAA-MM-DDTHH:MM:SSZ` (UTC, sem milissegundos) logo após o parse; aceitar também datas entre aspas.
- **Escrita com serializador próprio**, não com `TOML.stringify`: o esquema é fixo, por isso emite-se exatamente a disposição dos exemplos abaixo (ordem de chaves canónica, uma entrada por linha, histórico no fim). Diffs estáveis e legíveis.
  - Strings entre aspas duplas, a escapar `\`, `"` e caracteres de controlo. `notes` em string multilinha `"""`, a escapar `\` e sequências `"""`.
  - Datas como datetime TOML nativo, sem aspas.
  - Chaves de tabela que não cumpram `^[A-Za-z0-9_-]+$` (ids BPMN podem ter `.` ou letras acentuadas) vão entre aspas.
  - Omitir campos opcionais vazios (`forced`, `skipped`, `note`, `uri`, `min`).
- Campo `schema = 1` em todos os ficheiros. Comentários escritos à mão não sobrevivem a uma regravação pela app (documentar no README).

### Workflow — `workflows/admissao.toml` (+ `workflows/admissao.bpmn`)

```toml
schema = 1
id = "admissao"                      # = nome dos ficheiros; imutável depois de criado
name = "Admissão de colaborador"
description = "Processo de entrada de novos colaboradores"
updated = 2026-12-01T16:00:00Z
notes = """
Notas livres sobre o workflow.
"""

[activities.Activity_1a2b3c]         # id do elemento BPMN
name = "Recolher documentos"         # informativo: reescrito a cada gravação a partir do diagrama, ignorado na leitura
inputs = [
  { id = "in_k3f9aq", label = "Cartão de cidadão", required = false, uri = "https://exemplo.pt/modelos/cc.pdf" },
  { id = "DataObjectReference_0x7", dataObject = true },
]

[activities.SubProcess_4d5e6f]
name = "Preparar posto de trabalho"
follow = true                        # seguir o interior (ver a adenda sobre sub-processos)
```

- `inputs[].id` de entregáveis manuais: aleatório (`in_` + 6 caracteres), nunca reutilizado, estável quando o rótulo muda. `uri` é o link de referência (opcional).
- Entregáveis com `dataObject = true` vêm de um Data Object do diagrama: `id` = id do `dataObjectReference`, rótulo = nome do Data Object (não se guarda `label`).
- **O `.bpmn` é a fonte de verdade** para que atividades existem, os seus nomes e fluxos. O `.toml` guarda só o que o BPMN não tem: condição e entregáveis.
- `required` (omissível, por omissão `true`): o entregável tem de estar marcado para concluir a atividade. Ficheiros antigos com `rule` por atividade são lidos como: `all` → todos obrigatórios; `none`/`any`/`min` → nenhum.
- Atividade sem tabela em `activities` ⇒ sem entregáveis.
- **Fusão com Data Objects** (`model.effectiveInputs`): para cada atividade, parte-se da lista do `.toml`; entregáveis `dataObject` cujo Data Object já não está ligado à atividade são descartadas; Data Objects ligados (via `dataInputAssociation`) que não constam da lista são acrescentados no fim.
- Gravação de um workflow: escrever primeiro o `.bpmn`, depois o `.toml`. `.toml` sem `.bpmn` ⇒ abrir com diagrama mínimo e aviso. O `.bpmn` pode ser editado por fora (ex.: Camunda Modeler); a app recarrega-o.

### Instância — `instances/admissao/2026-12-01-joao-silva.toml`

```toml
schema = 1
id = "2026-12-01-joao-silva"         # <data>-<slug do título>; sufixo -2, -3… se já existir
workflow = "admissao"
title = "João Silva"
created = 2026-12-01T16:10:00Z
updated = 2026-12-02T10:00:00Z
cancelled = false
notes = """
Notas livres da instância.
"""

[gateways]
Gateway_0abc = "Flow_0xyz"           # fluxo de saída escolhido

[activities.Activity_1a2b3c]
done = 2026-12-02T10:00:00Z          # ausente = não concluída
forced = true                        # concluída sem cumprir a condição (opcional)
skipped = true                       # saltada (opcional; implica forced)

[activities.Activity_1a2b3c.checks.in_k3f9aq]
checked = true
at = 2026-12-01T17:00:00Z
uri = "https://drive.exemplo.pt/joao/cc.pdf"   # documento concreto desta instância
note = "cópia certificada"

[[log]]
at = 2026-12-02T10:00:00Z
event = "complete"
element = "Activity_1a2b3c"
note = ""
```

Eventos de `log`: `create`, `check`, `uncheck`, `complete`, `force`, `skip`, `reopen`, `decide`, `rework`, `cancel`, `reactivate`, `start` (atividade passa a ativa; alimenta o cronograma/Gantt), `undecide`, `redate` e `redate_start` (edição das datas de conclusão e de início; a de início fica em `started` nos factos da atividade), `cleanup`, `uri`, `note`, `value`, `notes`. Todas as ações sobre uma instância são registadas. Os blocos `[[log]]` ficam sempre no fim do ficheiro, por ordem cronológica.

---

## Grafo e motor

### `bpmn-graph.js` — extração do grafo

`parse(xml)` com `DOMParser`, a comparar por `localName` (ignora prefixos de namespace). Devolve:

```
{ nodes: { [id]: { id, kind, type, name, incoming: [flowId], outgoing: [flowId], dataInputs: [{id, name}] } },
  flows: { [id]: { id, source, target, name } },
  warnings: [ ... ] }
```

| `kind` | Elementos BPMN |
|---|---|
| `activity` | `task`, `userTask`, `manualTask`, `serviceTask`, `sendTask`, `receiveTask`, `scriptTask`, `businessRuleTask`, `subProcess`, `callActivity` |
| `start` / `end` | `startEvent` / `endEvent` |
| `xor` | `exclusiveGateway` |
| `and` | `parallelGateway` |
| `pass` | eventos intermédios e qualquer outro nó de fluxo |

- Os sub-processos são percorridos recursivamente (`parent`/`children`), mas `scope()` só mantém o interior dos que têm `follow`; o dos outros é ignorado (aviso). Pools/lanes são apenas visuais; `messageFlow` é ignorado. `inclusiveGateway` e `eventBasedGateway` geram aviso (tratados como `xor`). Eventos de fronteira (`boundaryEvent`) são **disparados manualmente** na instância enquanto a atividade está ativa: facto `[boundaries] <id> = <data>`, eventos de log `boundary` e `interrupt`; interrompentes (por omissão em BPMN) terminam a atividade sem seguir o fluxo normal, os de `cancelActivity="false"` seguem em paralelo. Reabrir a atividade rearma o evento.
- `dataInputs` de uma atividade: para cada `dataInputAssociation` filho, o `sourceRef` aponta para um `dataObjectReference`/`dataStoreReference` — recolher `id` e `name`.

### `engine.js` — derivação (função pura)

`derive(graph, workflow, instance)` → `{ nodes: {[id]: NodeState}, takenFlows, status, orphans, warnings }`

```
fired = {}  arrivals = {}  takenFlows = {}
para cada nó start: fire(nó)

arrive(fluxo):  takenFlows += fluxo; n = alvo; arrivals[n] += fluxo; n.reached = true
                se n não disparou: evaluate(n)
evaluate(n):
  start / end / pass : fire(n)
  activity : se factos.done → fire(n)   senão estado = active
  xor      : se outgoing ≤ 1 → fire(n)
             senão c = instance.gateways[n.id]; se c ∈ outgoing → fire(n, [c])  senão estado = active (aguarda decisão)
  and      : se |arrivals[n]| == |incoming| → fire(n)   senão estado = waiting
fire(n, fluxos = n.outgoing):  fired += n; estado = done; para cada fluxo: arrive(fluxo)
```

- `fired` impede re-disparo, logo ciclos no diagrama não criam ciclos infinitos. Implementar com fila explícita.
- Sub-processo seguido (`follow`): ao ficar ativo, arrancam os seus nós de início; conclui sozinho quando nada no interior está `active`/`waiting` e foi alcançado um nó sem saída. Fechado por `force`/`skip`/interrupção, o interior fica só de leitura (`closedBy`). Só as atividades folha contam para o progresso e para as tarefas. Detalhe na adenda no fim.
- Nós nunca alcançados: `pending`. Atividade com `done` mas não alcançada: `pending` com `ahead: true` ("concluída antecipadamente"); passa sozinha quando o fluxo lá chegar.
- `NodeState` de atividade inclui: `status`, `reached`, `ahead`, `inputs` (lista efetiva), `checked`, `total`, `ruleOk`, `forced`, `skipped`, `stale` (= `done && !ruleOk && !forced` — concluída, mas a condição atual já não é cumprida).
- Condição (`ruleOk`): todos os entregáveis com `required` estão marcados (sem obrigatórios ⇒ sempre cumprida; `requiredChecked`/`requiredTotal` no `NodeState`). Só contam checks de entregáveis que existem na lista efetiva.
- `status` da instância: `cancelled` se `instance.cancelled`; `done` se algum `end` disparou e não há nós `active`/`waiting`; `stuck` se não há nós `active` nem `end` disparado; senão `active`.
- `orphans`: chaves em `instance.activities`, `checks` e `gateways` que já não existem no workflow. **Nunca são apagadas automaticamente** (desfazer a alteração ao workflow recupera o estado); a UI lista-as e permite limpar.

### Ações (redutores puros `(graph, workflow, instance, args) → nova instância`, cada um acrescenta ao `log` e atualiza `updated`)

| Ação | Regra |
|---|---|
| `toggleCheck`, `setCheckUri`, `setCheckNote` | Permitidas em atividades não concluídas, mesmo ainda pendentes (documentos podem chegar cedo). |
| `complete(activity)` | Exige `active` e `ruleOk`. |
| `force(activity, note)` | Conclui sem `ruleOk` ou sem estar `active`; `note` obrigatória; grava `forced = true`. |
| `skip(activity, note)` | Como `force`, mais `skipped = true`. |
| `reopen(activity)` | Remove `done`/`forced`/`skipped`; mantém os checks. |
| `decide(gateway, flow)` | Se o alvo do fluxo **ainda não foi alcançado**: grava a decisão. Se **já foi alcançado** (arco de retorno = retrabalho): calcular R = (nós alcançáveis a partir do alvo) ∩ (nós que alcançam o gateway) ∪ {gateway}; remover `done`/`forced`/`skipped` das atividades de R e as decisões dos gateways de R (mantém checks); registar `rework`; não gravar a decisão. |
| `cancel` / `reactivate` | Alterna `cancelled`. |

### Como as alterações ao workflow se propagam

| Alteração no workflow | Efeito nas instâncias |
|---|---|
| Nova atividade antes do ponto atual | Passa a `active`; as seguintes já concluídas ficam `ahead`. |
| Atividade removida | Os seus factos ficam órfãos; o fluxo segue pelo novo caminho. |
| Entregável acrescentado | Aparece por marcar; atividades já concluídas mantêm-se concluídas mas com aviso `stale`. |
| Entregável removido / condição alterada | Reavaliado; checks sem entregável ficam órfãos. |
| Renomear, mover, mudar tipo de tarefa | Sem efeito no estado (ids mantêm-se). |
| Apagar e recriar um elemento | Id novo ⇒ o estado antigo fica órfão (documentar no README). |

---

## Armazenamento (`storage.js`, `repo.js`)

Interface comum dos adaptadores: `list(dir)`, `read(path) → {text, lastModified}`, `write(path, text)`, `remove(path)`, `readOnly`.

- **`FolderStorage(dirHandle)`** — recebe qualquer `FileSystemDirectoryHandle`. Escrita com `createWritable()`; cria subpastas com `getDirectoryHandle(nome, {create: true})`.
- **Pasta real**: `showDirectoryPicker({mode: 'readwrite', id: 'workflow-dados'})`. Guardar o handle em IndexedDB; no arranque, `queryPermission` e, se necessário, botão "Reabrir pasta «nome»" que chama `requestPermission` (exige gesto do utilizador).
- **Modo demonstração `?demo`**: usa a raiz do OPFS (`navigator.storage.getDirectory()`) como `dirHandle`, semeada com o conteúdo de `exemplo/` (embutido como strings num `app/js/exemplo.js`). Exercita exatamente o mesmo código da pasta real sem o seletor nativo — é o que permite testar a UI de forma automatizada.
- **`ReadOnlyStorage`**: quando `showDirectoryPicker` não existe (Safari/Firefox), abrir a pasta com `<input type="file" webkitdirectory>`; `readOnly = true`, a UI desativa todas as ações de edição e mostra um aviso.
- **Conflitos**: `repo` guarda o `lastModified` de cada ficheiro lido (incluindo o `.bpmn`); antes de gravar, relê-o; se mudou, pergunta "recarregar" ou "substituir". Recarregar a vista quando a janela recupera o foco e algum `lastModified` mudou.
- Workflows = ficheiros `*.toml` em `workflows/`. Apagar um workflow remove o `.toml`, o `.bpmn` e a pasta de instâncias, após confirmação que indica quantas instâncias existem.

---

## Interface

Router por hash; cabeçalho com nome da pasta, botão de trocar pasta e indicador de modo (edição / só leitura / demo).

1. **`#/` Início** — sem pasta: ecrã "Escolher pasta de dados". Com pasta: lista de workflows (nome, descrição, n.º de ficheiros de instância) e "Novo workflow" (pede nome → id = slug; cria o `.toml` e um `.bpmn` mínimo com um evento de início).
2. **`#/w/<id>` Workflow** — tabela de instâncias (título, estado, atividades ativas, n.º de concluídas, atualizado), filtro por estado e texto, "Nova instância", botão "Desenhar". O estado de cada linha vem de `derive` aplicado na hora.
3. **`#/w/<id>/edit` Desenhar** — `BpmnModeler` à esquerda; painel próprio à direita (não usar `bpmn-js-properties-panel`):
   - nada selecionado: nome e descrição do workflow, notas, avisos de validação;
   - atividade selecionada: nome (sincronizado com o diagrama via `modeling.updateProperties`), condição (select + N quando `min`), lista de entregáveis (adicionar, editar rótulo e URI, reordenar, remover). Entregáveis de Data Objects têm ícone e rótulo só de leitura, mas URI editável;
   - reagir a `selection.changed` e `commandStack.changed` (marca "por gravar" e refaz a fusão com Data Objects).
   - Gravar (botão e Ctrl/Cmd+S): `saveXML({format: true})` → reconstruir `activities` (apagar tabelas de atividades que já não existem) → escrever `.bpmn` e `.toml`. Botão "Importar .bpmn" substitui o diagrama.
   - Validação (avisos, não bloqueia): sem evento de início; elementos não suportados; `any` sem entregáveis; `min` maior que o n.º de entregáveis; saídas de gateway exclusivo sem nome.
4. **`#/w/<id>/i/<instId>` Instância** — `BpmnViewer` (navigated) à esquerda com marcadores CSS por estado (`canvas.addMarker`: concluída, ativa, à espera, pendente, forçada/saltada; Data Object marcado fica a verde) e etiqueta "2/3" por atividade (`overlays.add`). Clicar num elemento seleciona-o no painel. Painel à direita:
   - cartões das atividades ativas: checklist (checkbox, rótulo, link para o URI de referência, campo URI da instância com link, nota), texto da condição ("Pelo menos 2 — 1/3 marcadas"), **Concluir** (desativado até `ruleOk`), menu "Forçar… / Saltar…" (pede justificação);
   - gateways a aguardar decisão: um botão por fluxo de saída (nome do fluxo ou, na falta, nome do alvo);
   - lista de todas as atividades com estado, "Reabrir" nas concluídas, avisos `stale` e `ahead`;
   - órfãos (com "limpar"), histórico (`log`), notas, cancelar/reativar.
   - Cada ação grava o ficheiro de imediato; campos de texto com debounce.

---

## Marcos (um por sessão, pela ordem)

Cada marco termina com os critérios verificados e descritos no fim da sessão. Modelo sugerido entre parênteses; os testes do marco são o critério, não o modelo.

Escolha de modelo e esforço: Sonnet com esforço *medium* nos marcos M0, M1, M3, M5 e M6; Opus com esforço *high* em M2 e M4 (ou Opus em todos, se se preferir um só modelo: *medium* nos simples, *high* em M2 e M4). Se o Sonnet falhar os critérios de um marco à segunda tentativa, repetir esse marco com Opus. *Extra high* só para diagnosticar um marco que falhou ou rever o M2. Fable só para essa revisão ou se um marco obrigar a repensar o desenho.

**M0 — Esqueleto e prova técnica** (Sonnet)
Copiar este plano para `PLANO.md`. Descarregar `vendor/bpmn-js` e gerar `vendor/smol-toml/smol-toml.js`. `index.html` com os scripts por ordem e o truque `BpmnViewer`/`BpmnModeler`. Página de prova: modeler a abrir um diagrama mínimo, `TOML.parse` a funcionar, escolher pasta e escrever/ler um ficheiro.
*Critérios:* em Chrome, via `file://`, o modeler desenha, o global `TOML` existe e a escrita na pasta funciona; `node -e "require('./vendor/smol-toml/smol-toml.js').parse('a = 1')"` corre sem erro. Se `showDirectoryPicker` ou IndexedDB falharem em `file://`, registar no README que a app se abre por `python3 -m http.server` ou alojamento estático (os dados continuam locais) e prosseguir.

**M1 — Formatos e modelo** (Sonnet)
`util.js`, `toml-io.js`, `model.js`, pasta `exemplo/` com um workflow (inclui gateway exclusivo, paralelo, um ciclo de retrabalho e um Data Object) e duas instâncias.
*Critérios:* `node --test tests/` verde — `serialize(parse(ficheiro)) === ficheiro` byte a byte para os ficheiros de exemplo; `parse(serialize(obj))` igual a `obj`; strings com aspas, `\`, quebras de linha, `#` e acentos; chaves com `.`; normalização de datas; ficheiro reformatado à mão (ordem de chaves diferente, tabelas inline vs. normais) é lido corretamente; `effectiveInputs` (acrescenta, descarta, mantém ordem); validações.

**M2 — Grafo e motor** (Opus recomendado)
`bpmn-graph.js`, `engine.js` conforme a secção "Grafo e motor".
*Critérios:* testes com grafos em objetos simples a cobrir: sequência; XOR com e sem decisão; AND fork/join; ciclo com retrabalho; cada tipo de condição; `force`/`skip`/`reopen`; todas as linhas da tabela de propagação (derivar a mesma instância contra o workflow antes e depois da alteração); órfãos; `stuck`. `bpmn-graph.parse` testado no browser com o XML de exemplo (página `tests/graph.html` que mostra passou/falhou).

**M3 — Armazenamento e navegação** (Sonnet)
`storage.js`, `repo.js`, `router.js`, `home.js`, `workflow.js`, modo `?demo`, modo só de leitura.
*Critérios:* em `?demo`, lista de workflows e de instâncias com estados corretos; criar workflow e instância cria os ficheiros; conflito detetado quando o ficheiro é alterado por fora.

**M4 — Editor de workflows** (Opus recomendado)
`designer.js` completo.
*Critérios:* criar atividades, editar condição e entregáveis, ligar um Data Object a uma atividade e vê-lo surgir na lista; gravar, recarregar a página e encontrar tudo igual; o `.toml` gravado segue a disposição dos exemplos e o `.bpmn` abre sem erros em https://demo.bpmn.io; importar um `.bpmn` externo.

**M5 — Seguimento de instâncias** (Sonnet)
`instance.js` completo.
*Critérios:* percorrer o workflow de exemplo do início ao fim, incluindo decisão num gateway, ramo paralelo, retrabalho, forçar e reabrir; o ficheiro da instância reflete cada ação; marcadores e etiquetas do diagrama coincidem com o painel.

**M6 — Acabamentos** (Sonnet)
Resumo de impacto ao gravar um workflow (derivar todas as instâncias antes/depois e listar as que mudam de estado ou ganham órfãos, com confirmação); estados vazios e mensagens de erro; `README.md` (como abrir, formato dos ficheiros, como regenerar `vendor/`, limitações).

### Fora de âmbito na v1
Entregáveis ad hoc só de uma instância; saídas de atividades (`dataOutputAssociation`); execução do interior de sub-processos (entretanto feita: ver a adenda no fim); gateways inclusivos e baseados em eventos; temporizadores; multiutilizador/GitHub (a interface de `storage` já permite acrescentar um adaptador mais tarde).

---

## Verificação ponta a ponta

1. `node --test tests/` — todos os testes verdes.
2. `python3 -m http.server 8000` na raiz e abrir `http://localhost:8000/?demo` em Chrome; consola sem erros.
3. Cenário de propagação (o requisito central):
   1. criar workflow `A → B → Fim`, com B em `all` e duos entregáveis;
   2. criar duas instâncias; na primeira concluir A; na segunda concluir A e B;
   3. editar o workflow: inserir X entre A e B e acrescentar uma terceira entrada a B; gravar (ver resumo de impacto);
   4. instância 1: X ativa, B pendente com 3 entregáveis; instância 2: X ativa, B "concluída antecipadamente" com aviso `stale`;
   5. remover X: ambas voltam ao estado anterior e o estado de X aparece como órfão.
4. Abrir `index.html` por duplo clique (`file://`) em Chrome, escolher uma pasta real, repetir o passo 3.1–3.2, fechar e reabrir o browser: a pasta reabre com um clique e os `.toml`/`.bpmn` no disco correspondem ao que se vê.
5. Editar um `.toml` de instância num editor de texto (pôr `checked = true` numa entrada), voltar à app: a alteração aparece.
6. Abrir em Safari ou Firefox: modo só de leitura, sem ações de edição.

### Tipos de entrada e links (adenda)

Cada entrada do workflow tem `type` (`text` por omissão, `date` AAAA-MM-DD, `money` `#.##0,00 €`, `number` inteiro `#.##0`, `real` `#.##0,####`, `bool` = «Label»: rótulo com caixa de validação e link opcional, sem campo de texto; `label` lê-se como `bool`) e `link = true` opcional (só então há URI de referência no workflow e URI da instância). `date`/`money`/`number` guardam `value` canónico na instância (`2026-12-02`, `1234.50`); `text` usa o campo `note`; `bool` não tem campo de texto. Entregáveis antigas com `uri` e sem `link` são lidas como `link = true`.

Os tipos numéricos aceitam limites `min`/`max`. Em `money`, `limits = "warn"` torna-os só de aviso: o valor fora deles é aceite e a instância mostra um aviso; sem essa chave são obrigatórios e o valor é recusado. Um valor calculado por fórmula (ou gravado antes de os limites mudarem) fora de limites é assinalado, mas não impede concluir a atividade.

No início e na conclusão de uma atividade basta indicar o dia; sem hora assumem-se as 12:00 locais para cálculos, a hora não é mostrada e a instância guarda `started_day_only`/`done_day_only`. Quando um dos dois só tem o dia, a ordem início/conclusão é verificada por dias.

Tipos `list` (escolha de uma opção) e `checklist` (várias): as opções definem-se no workflow (`options = ["a", "b"]`, uma por linha no desenhador). Na instância, `list` guarda `value` e `checklist` guarda `values = [...]` (pela ordem das opções). Opções entretanto removidas do workflow continuam visíveis, marcadas "(removida)".

### Seguir o interior de sub-processos (adenda — implementado)

**Objetivo.** Um sub-processo pode ser acompanhado por dentro nas instâncias: as atividades interiores têm estado, entregáveis, prazos e responsáveis próprios, e o sub-processo conclui-se sozinho quando o interior termina. É uma opção por sub-processo, desligada por omissão: sem ela, tudo fica como hoje (uma só atividade, com aviso).

Caso de referência: «Preparação e autorização» em `ccp-ajuste-direto` e `consulta-previa` (sub-processo recolhido, com plano próprio no `.bpmn`; início → tarefa → paralelo com duas tarefas → duas tarefas em série → evento intermédio final, **sem evento de fim**; sem eventos de fronteira).

#### Decisões

1. **Opção no `.toml` do workflow**, não no diagrama: `follow = true` na tabela da atividade. Só para `subProcess` simples com nós no interior; não para `adHocSubProcess` (sem ordem), `callActivity` (sem interior), nem sub-processos de evento (`triggeredByEvent`). `transaction` conta como `subProcess`.
2. **O sub-processo seguido não tem checklist nem «Concluir».** Os entregáveis que tiver configurados ficam guardados no `.toml` mas não são usados (aviso no desenhador); desligar a opção recupera-os.
3. **Fim do interior** = nada ativo nem à espera lá dentro **e** pelo menos um nó sem saídas disparou (evento de fim ou qualquer outro nó terminal). É a regra BPMN de «não restam tokens» e cobre o diagrama de referência.
4. **Início do interior** = eventos de início do sub-processo; se não houver, os nós sem entradas (aviso no desenhador).
5. **A conclusão é derivada, não gravada.** A instância continua a guardar só factos; a data de conclusão do sub-processo é a da última conclusão ou decisão de gateway no interior (recursivo), nunca anterior ao início do sub-processo.
6. **Um facto `done` no próprio sub-processo fecha-o por inteiro** (forçado, saltado, interrompido por evento de fronteira, ou concluído antes de a opção ser ligada): o fluxo segue como hoje e o interior não é executado. É a mesma regra que trata as instâncias existentes.
7. **Nada é apagado automaticamente** ao ligar/desligar a opção: o que deixa de ter correspondência fica órfão, como nas restantes alterações ao workflow.
8. Sub-processos dentro de sub-processos: cada um tem a sua opção; o interior de um não seguido é podado com tudo o que contém.

#### Formato

```toml
[activities.Activity_0nwpbec]
name = "Preparação e autorização"
follow = true                        # seguir o interior nas instâncias (omitido = false)
```

Atividades interiores têm a sua tabela `[activities.<id>]` normal (os ids BPMN são únicos no ficheiro). A instância não ganha campos novos. No `log`, `stamp` passa a registar também `complete` (conclusão derivada de um sub-processo seguido) e `interrupt` para atividades interiores que estavam em curso quando o sub-processo foi fechado por facto.

#### Grafo (`bpmn-graph.js`)

- `fromDocument` passa a percorrer recursivamente `process` e sub-processos: cada nó interior leva `parent = <id do sub-processo>`; os fluxos interiores entram em `flows`. O sub-processo é emitido antes dos seus filhos (a ordem do documento dá o agrupamento na UI). Deixa de emitir o aviso «interior ignorado».
- `assemble` aceita e preserva `parent`; cada sub-processo com filhos fica com `children: [ids]`.
- Nova função pura `scope(graph, activities)` → grafo efetivo: para cada sub-processo com filhos, se `activities[id].follow` marca `follow = true` no nó; senão remove todos os descendentes e respetivos fluxos e acrescenta o aviso «interior ignorado» (com a indicação de que a opção existe). Avisos novos para sub-processo seguido: sem início explícito; sem nenhum nó terminal (nunca termina).
- Quem chama `fromXml` passa a aplicar `scope` com a configuração do workflow: `repo.loadWorkflow`, e `validate`/`save` do desenhador. Exceção: ao gravar, `rebuildActivities` e `rebuildTimers` usam o grafo completo, para não apagar a configuração das atividades interiores quando a opção está desligada. Todos os consumidores continuam a ver um grafo plano; só `parent`/`children`/`follow` são novos.

#### Motor (`engine.js`)

Derivação — acrescentos ao algoritmo atual (mesma fila, mesmo `fired`):

```
evaluate(S seguido):
  com facto done → como hoje (fire, ou interrompido); âmbito fechado
  sem facto      → estado = active; entered += S; fire de cada início interior
quando a fila esvazia, até não haver alterações:
  para cada S em entered ainda não disparado:
    se nenhum filho está active/waiting e algum filho sem saídas (não fronteira) disparou:
      S.done = data derivada; S.auto = true; fire(S)          # e a fila volta a correr
no fim:
  S entered, não concluído e sem nenhum filho active → S.status = waiting + aviso (interior bloqueado)
  filhos de um S fechado por facto: com done → done (sem ahead); os outros → pending
```

- Estado de `S` seguido: `follow: true`, `inputs = []`, `innerDone`/`innerTotal` (atividades-folha do interior, recursivo), `auto` quando a conclusão é derivada.
- `summary` (contagens e `active`) e `tasks()` só contam atividades-folha; cada tarefa leva `parent`/`parentName`.
- Prazos: `computeDeadlines` passa a correr depois da travessia e usa a data de conclusão efetiva (derivada para `S`), para `after = S` com base real, atrasos e timers de fronteira em `S`.
- Alcançáveis (alertas): ao chegar a um `S` seguido ainda não entrado, desce aos inícios interiores.
- Órfãos: vistos (`checks`) gravados num `S` seguido são órfãos; o facto `done` de `S` não é.

Ações:

| Ação | Num sub-processo seguido `S` |
|---|---|
| `complete(S)`, `setDone(S)` | Erro: conclui-se pelo interior. |
| `force(S)` / `skip(S)` | Permitido enquanto não concluído; grava o facto e fecha o âmbito. |
| `reopen(S)` | Com facto: apaga-o e o interior retoma onde estava. Conclusão derivada: erro a indicar que se reabre uma atividade interior. |
| Qualquer ação num nó interior de `S` fechado | Erro: reabrir `S` primeiro (nós com `closedBy = <id de S>`). |
| `reopen(interior)` | Como hoje; `S` volta a ativo por derivação e o que está a jusante fica «concluído antecipadamente». |
| `decide` com retrabalho | Ciclo dentro de `S`: como hoje. Ciclo exterior que contém `S`: além do facto de `S`, limpa o interior (recursivo) — `done`/`forced`/`skipped`/`started` das atividades, decisões e datas dos gateways, eventos de fronteira; mantém os vistos. |
| `fireBoundary` em `S` | Como hoje; se interrompente, o facto fecha o âmbito. |
| `stamp` | `start` de `S` como hoje; `complete` quando a conclusão derivada acontece com segmento aberto; `interrupt` nos segmentos interiores abertos quando `S` é fechado por facto. |

#### Instâncias existentes

| Situação quando a opção é ligada | Efeito |
|---|---|
| `S` ainda não alcançado | Nada muda até o fluxo lá chegar. |
| `S` ativo | Passam a ativas as primeiras atividades interiores; os vistos já feitos em `S` ficam órfãos. |
| `S` concluído | Continua concluído (decisão 6); interior pendente, só de leitura; vistos de `S` órfãos. |

Desligar a opção: os factos das atividades interiores ficam órfãos e `S` volta a ser uma atividade simples. O resumo de impacto ao gravar já mostra estas mudanças (`impact` compara derivações). Hoje só uma instância (de teste) regista este sub-processo.

#### Interface

Desenhador (`designer.js`):
- Painel de um sub-processo elegível: caixa «Seguir o interior nas instâncias». Ligada: esconde o editor de entregáveis (nota a explicar; aviso de validação se existirem entregáveis guardados); mantém nome e prazo.
- Elemento interior de um sub-processo **não** seguido: em vez do formulário, indicação para ligar a opção no sub-processo (hoje a configuração seria descartada ao gravar).
- `model.rebuildActivities` preserva `follow` e os entregáveis guardados; `toml-io` lê e escreve `follow`.
- Avisos que apontam para elementos interiores mudam primeiro de plano (`canvas.setRootElement(canvas.findRoot(id))`).

Instância (`instance.js`) e listas:
- O viewer incluído já tem *drilldown* (bpmn-js 18): confirmar que marcadores e etiquetas funcionam no plano interior e repintar ao mudar de plano (`root.set`).
- Etiqueta de `S` no diagrama: `innerDone/innerTotal`.
- Painel: o cartão de `S` é um grupo — cabeçalho (nome, estado, progresso, prazo, eventos de fronteira, Forçar/Saltar, Reabrir se fechado por facto, «Ver interior») e os cartões interiores indentados por baixo; âmbito fechado → cartões interiores só de leitura.
- Clicar num cartão ou elemento de outro plano muda o diagrama para esse plano.
- Cronograma: linha de `S` seguida das interiores, indentadas.
- Página de tarefas e colunas «ativas»: «`S` › atividade».

#### Fases

Um ramo `feature/seguir-subprocessos`, um commit por fase; a app continua utilizável entre fases porque a opção nasce desligada. No fim, `minor`.

**Fase 1 — Formato e grafo.** `follow` em `toml-io` e `model.rebuildActivities`; travessia recursiva, `parent`/`children` e `scope()` em `bpmn-graph`; `repo.loadWorkflow` e desenhador a aplicar `scope`.
*Critérios:* `npm test` verde com testes novos — ida e volta do `.toml` com `follow`; `scope` a podar/manter (incluindo aninhados) e os avisos novos; sem `follow`, o grafo efetivo e os avisos dos workflows de exemplo são iguais aos de hoje. `tests/graph.html` com um caso de XML aninhado.

**Fase 2 — Motor.** Tudo o que está em «Motor» e «Instâncias existentes».
*Critérios:* testes com grafos em objetos simples (`gr()` com `parent`) a cobrir: entrada e conclusão derivada; interior com paralelo; terminal que não é evento de fim; aninhado; interior bloqueado; forçar/saltar/reabrir `S`; reabrir uma atividade interior depois de `S` concluído; retrabalho dentro de `S` e retrabalho exterior que contém `S`; evento de fronteira interrompente em `S` e num filho; prazo `after = S` com base real; `tasks`, `summary`, órfãos; as três linhas da tabela de instâncias existentes e o desligar da opção; `stamp`/cronograma. Todos os testes atuais continuam verdes sem alterações.

**Fase 3 — Desenhador.** Pontos de «Desenhador».
*Critérios:* em `?demo`, ligar a opção num sub-processo, configurar entregáveis e prazo numa atividade interior, gravar, recarregar e encontrar tudo igual; desligar e voltar a ligar não perde os entregáveis do sub-processo; o resumo de impacto aparece quando há instâncias afetadas; chaves `t()` novas traduzidas (teste de i18n verde).

**Fase 4 — Instância e listas.** Pontos de «Instância e listas».
*Critérios:* em `?demo`, percorrer um sub-processo seguido do início ao fim: abrir o interior, concluir as atividades (incluindo o ramo paralelo), ver `S` concluir-se e o fluxo exterior avançar; forçar `S` a meio; reabrir uma atividade interior; marcadores, etiquetas e painel coincidem nos dois planos; tarefas e listas mostram «`S` › atividade».

**Fase 5 — Exemplo, documentação e verificação.** Um workflow de `exemplo/` ganha um sub-processo seguido e uma instância a meio (regenerar `exemplo.js`); README e as secções «Grafo e motor»/«Formato dos dados» deste plano atualizados; verificação ponta a ponta em Chrome (`?demo` e pasta real) e modo só de leitura.
*Critérios:* `npm test` verde; consola sem erros; os dois fluxos de trabalho de referência abrem sem avisos novos com a opção desligada.

Depois de publicar (manual, na app, fora das fases): ligar a opção em `ccp-ajuste-direto` e `consulta-previa`, recriar os quatro entregáveis de «Preparação e autorização» nas atividades interiores e atribuir-lhes departamentos.

#### Fora de âmbito

Sub-processos ad hoc e de evento; `callActivity` para outro workflow; evento de fim «terminate»; mover entregáveis do sub-processo para o interior preservando os vistos das instâncias; herança de responsáveis/departamentos do sub-processo para o interior.

#### Modelo e esforço por fase

Se a fase 2 falhar os critérios à segunda tentativa, repeti-la com Fable em *high*; nas restantes, subir para Opus.

| Fase | Modelo aconselhado | Esforço aconselhado |
|---|---|---|
| 1. Formato e grafo | Sonnet | medium |
| 2. Motor | Opus | high |
| 3. Desenhador | Sonnet | medium |
| 4. Instância e listas | Sonnet | high |
| 5. Exemplo, documentação e verificação | Sonnet | medium |
