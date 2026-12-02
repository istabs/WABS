# Workflows BPMN

Aplicação de browser para **desenhar workflows em BPMN** e **seguir instâncias** desses workflows.
Não tem servidor nem base de dados: tudo fica em ficheiros de texto (`.toml` e `.bpmn`) numa pasta do
seu computador. Se alterar um workflow, todas as suas instâncias mudam de acordo.

## Como abrir

Precisa de **Chrome ou Edge** para ler e gravar numa pasta (File System Access API).

- **Duplo clique em `index.html`** funciona.
- Em alternativa, sirva a pasta do projeto com qualquer servidor estático e abra-a no browser:
  `python3 -m http.server 8000` e `http://localhost:8000/`. (Os dados continuam a ficar na sua pasta.)

Na primeira vez, escolha a **pasta de dados** (pode ser nova e vazia, ou estar em OneDrive, Dropbox ou git).
Nas vezes seguintes, o botão «Reabrir pasta» pede de novo permissão com um clique.

Outros modos:

- **Demonstração**: `?demo` (ex.: `index.html?demo`) abre dados de exemplo no armazenamento privado do
  browser, sem tocar em nenhuma pasta. `?demo=reset` repõe os dados. Aberto por `file://`, o browser
  bloqueia esse armazenamento e a demonstração fica só em memória (o cabeçalho avisa que não é guardada).
- **Só leitura**: em Safari ou Firefox (sem acesso a pastas), a app abre a pasta por seleção de
  ficheiros, em modo só de leitura. Todas as ações de edição ficam desativadas.

## Como se usa

1. **Novo workflow** (página inicial) cria um diagrama com um evento de início e abre o editor.
2. **Desenhar** — edite o diagrama BPMN. Selecione uma atividade para definir:
   - a **condição** para a concluir: nenhuma, pelo menos uma, todas, ou pelo menos N entradas marcadas;
   - a lista de **entradas** (ex.: documentos), cada uma com um link de referência opcional.
   Um **Data Object** ligado a uma atividade (seta do Data Object para a atividade) entra
   automaticamente na lista de entradas dessa atividade. Grave com o botão ou Ctrl/Cmd+S.
   Ao gravar, a app indica que instâncias mudam de estado e pede confirmação.
3. **Nova instância** (página do workflow) cria um caso a seguir. Na instância:
   - marque as entradas, registe o link do documento concreto e notas;
   - **Concluir** só fica ativo quando a condição está cumprida; **Forçar…** e **Saltar…** ignoram a
     condição, com justificação obrigatória, que fica no histórico;
   - nos gateways exclusivos escolha o fluxo de saída; escolher um fluxo que volta atrás reabre as
     atividades do ciclo (retrabalho); **Alterar decisão** apaga uma decisão já tomada;
   - **Reabrir** volta a abrir uma atividade concluída (as marcações mantêm-se).

## Ficheiros

```
<pasta de dados>/
  workflows/<id>.toml        condição e entradas de cada atividade, nome, notas
  workflows/<id>.bpmn        o diagrama (BPMN 2.0 normal; abre no Camunda Modeler, bpmn.io…)
  instances/<id>/<instância>.toml   o que aconteceu em cada instância
```

Pode editar os `.toml` à mão (a app deteta a alteração quando a janela recupera o foco) e o `.bpmn` com
outro editor BPMN. Exemplos completos em [exemplo/](exemplo/).

**Workflow** (`workflows/admissao.toml`):

```toml
schema = 1
id = "admissao"
name = "Admissão de colaborador"
updated = 2026-12-01T16:00:00Z

[activities.Activity_Docs]          # id do elemento no diagrama
name = "Recolher documentos"        # informativo (vem do diagrama)
rule = "min"                        # none | any | all | min
min = 2                             # só com rule = "min"
inputs = [
  { id = "in_cc0001", label = "Cartão de cidadão", uri = "https://exemplo.pt/modelos/cc.pdf" },
  { id = "DataObjectReference_Form", dataObject = true },   # vem de um Data Object do diagrama
]
```

**Instância** (`instances/admissao/2026-12-01-joao-silva.toml`):

```toml
schema = 1
id = "2026-12-01-joao-silva"
workflow = "admissao"
title = "João Silva"
cancelled = false

[gateways]
Gateway_Valid = "Flow_Sim"                      # fluxo escolhido

[activities.Activity_Docs]
done = 2026-12-02T10:00:00Z                     # ausente = não concluída
[activities.Activity_Docs.checks.in_cc0001]
checked = true
uri = "https://drive.exemplo.pt/joao/cc.pdf"    # documento desta instância

[[log]]                                         # histórico, sempre no fim
at = 2026-12-02T10:00:00Z
event = "complete"
element = "Activity_Docs"
```

## Como as instâncias seguem o workflow

A instância **não guarda cópia do workflow nem a «posição atual»**: guarda só factos (atividade concluída,
entrada marcada, decisão num gateway), ligados a ids do diagrama. O estado mostrado (ativa, pendente,
concluída…) é sempre **calculado** a partir do workflow atual e desses factos. Por isso não há migrações:

| Alteração ao workflow | Efeito nas instâncias |
|---|---|
| Nova atividade antes do ponto atual | Passa a ativa; as seguintes já concluídas ficam «concluídas antecipadamente» |
| Atividade removida | Os seus factos ficam **órfãos**; o fluxo segue pelo novo caminho |
| Entrada acrescentada | Aparece por marcar; atividades já concluídas mantêm-se, com aviso de condição não cumprida |
| Entrada removida / condição alterada | Reavaliado; marcações sem entrada ficam órfãs |
| Renomear, mover, mudar o tipo de tarefa | Sem efeito (os ids mantêm-se) |
| Apagar e recriar um elemento | Id novo: o estado do antigo fica órfão |

Os órfãos **nunca são apagados automaticamente**: se desfizer a alteração ao workflow, o estado volta.
A página da instância lista-os e permite limpá-los.

## BPMN suportado

Tarefas de qualquer tipo, sub-processos (contam como uma só atividade), eventos de início/fim e
intermédios, gateways exclusivos (decisão manual) e paralelos (bifurcação e junção), Data Objects como
entradas. Pools e lanes são só visuais. **Não suportado** (a app avisa): gateways inclusivos e baseados em
eventos (tratados como exclusivos), execução do interior de sub-processos, temporizadores automáticos
e saídas de dados. Eventos de fronteira (ex.: «1/3 prazo») não disparam sozinhos: disparam-se à mão no cartão da atividade.

## Limitações

- Comentários escritos à mão nos `.toml` não sobrevivem a uma regravação feita pela app.
- Um `notes` escrito como string simples perde uma quebra de linha final ao ser regravado.
- Datas são normalizadas para UTC sem milissegundos.
- Se um ficheiro foi alterado fora da app, gravar pede para escolher entre recarregar e substituir.
- Entradas só de uma instância (fora do workflow) e vários utilizadores em simultâneo não estão previstos.

## Desenvolvimento

Sem build: HTML, CSS e JavaScript em scripts clássicos (funciona em `file://`). A lógica (formatos,
grafo, motor) está em módulos puros que correm no browser e em Node.

```
app/js/      util, toml-io, model, bpmn-graph, engine, storage, repo, main, ui/*
app/css/     app.css
vendor/      bpmn-js 18.33.1 e smol-toml 1.9.1 (versões fixas, copiadas para o projeto)
exemplo/     dados de exemplo; app/js/exemplo.js é gerado a partir deles
tests/       testes
tools/       gen-exemplo.js
```

**Testes**

```
node --test                      # formatos, modelo, motor e repositório (sem dependências)
```

e abrir `http://localhost:8000/tests/graph.html` (servidor estático) para o teste da leitura de BPMN,
que precisa de `DOMParser`.

**Regenerar `app/js/exemplo.js`** depois de alterar `exemplo/`: `node tools/gen-exemplo.js` (um teste falha
se ficarem desfasados).

**Regenerar `vendor/smol-toml/smol-toml.js`** (o pacote só publica ESM/CJS; gera-se um bundle clássico):

```
# numa pasta temporária, fora do projeto
npm init -y && npm install smol-toml@1.9.1 esbuild
npx esbuild node_modules/smol-toml/dist/index.js --bundle --minify --format=iife --global-name=TOML \
  --footer:js="if(typeof module==='object'&&module.exports)module.exports=TOML;" \
  --outfile=<projeto>/vendor/smol-toml/smol-toml.js
```

**bpmn-js**: copiar de `https://unpkg.com/bpmn-js@18.33.1/dist/` os ficheiros
`bpmn-modeler.production.min.js`, `bpmn-navigated-viewer.production.min.js`, `assets/diagram-js.css`,
`assets/bpmn-js.css` e `assets/bpmn-font/css/bpmn-embedded.css` para `vendor/bpmn-js/`.
