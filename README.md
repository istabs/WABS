# BPMN Workflows

A browser application to **design workflows in BPMN** and **track instances** of those workflows.
It has no server and no database: everything is stored as text files (`.toml` and `.bpmn`) in a folder on
your computer. If you change a workflow, all of its instances change accordingly.

## How to open

You need **Chrome or Edge** to read and write to a folder (File System Access API).

- **Double-clicking `index.html`** works.
- Alternatively, serve the project folder with any static server and open it in the browser:
  `python3 -m http.server 8000` and `http://localhost:8000/`. (Your data still stays in your folder.)

The first time, choose the **data folder** (it can be new and empty, or inside OneDrive, Dropbox or git).
On later visits, the "Reopen folder" button asks for permission again with one click.

Other modes:

- **Demo**: `?demo` (e.g. `index.html?demo`) opens sample data in the browser's private storage,
  without touching any folder. `?demo=reset` restores the data. When opened via `file://`, the browser
  blocks that storage and the demo is kept in memory only (the header warns that it is not saved).
- **Read-only**: in Safari or Firefox (no folder access), the app opens the folder through file
  selection, in read-only mode. All editing actions are disabled.

## Installing from GitHub

The app is static and ships all its dependencies in the `vendor/` folder, so it behaves the same on macOS, Windows and Linux.

**Clone and run** (needs only Node ≥ 18, or Python):

```
git clone https://github.com/istabs/WABS.git WABS && cd WABS
node serve.js            # or: npm start   — serves at http://localhost:8000 and opens the browser
# without Node:  python3 -m http.server 8000
```

**Install as an app** (Chrome/Edge: "Install" icon in the address bar): works from
`http://localhost:8000` or from the published site. To publish it, enable *Settings → Pages → Source: GitHub Actions*
in the repository; the `.github/workflows/pages.yml` workflow runs the tests and publishes on every push to `main`.
The site lives at `https://<user>.github.io/<repository>/`. After the first visit it works offline
(`sw.js`), and the data stays in the folder you choose, never on the server.

Updating on another machine: `git pull` (or, in the installed app, just reopen it while online).

## How to use

1. **New workflow** (home page) creates a diagram with a start event and opens the editor.
2. **Design** — edit the BPMN diagram. Select an activity to define:
   - the list of **deliverables** (e.g. documents), each with an optional reference link and a
     **Required** checkbox: the activity can only be completed when all required ones are ticked.
     The **Integer** (`number`), **Real number** (`real`, any number of decimal places) and **Money** types accept a **Minimum** and/or **Maximum** (`min`/`max` in the `.toml`); values outside the limits are rejected in the instance.
     **Variables and formulas** (types Date, Integer, Real number and Money): give a deliverable a name (e.g. `proposal-deadline`) and,
     in another deliverable, a formula that refers to it with `$`, such as `$start-date + ($proposal-deadline - $start-date) / 3`. Operators
     `+ - * /` and parentheses; a hyphen between letters is part of the name, so **subtract with spaces** (`$a - $b`).
     Dates count in days: date − date = days, date + days = date (rounded to the day). The calculated value pre-fills
     the field in the instance (in italics); if you change it by hand, your value prevails and a "↺ calculated" button appears to restore it.
     Formulas can be chained; if a variable is missing, there is no calculated value. In the `.toml`: `var = "…"`, `formula = "…"`.
     (Old files with `rule`: `all` → all required; `none`/`any`/`min` → none.)
   A **Data Object** linked to an activity (arrow from the Data Object to the activity) is added
   automatically to that activity's list of deliverables. Save with the button or Ctrl/Cmd+S.
   When saving, the app tells you which instances change state and asks for confirmation.
3. **New instance** (workflow page) creates a case to track. In the instance:
   - tick the deliverables, record the link to the actual document, and add notes;
   - **Complete** is only enabled when the condition is met; **Force…** and **Skip…** bypass the
     condition, with a mandatory justification that is kept in the history;
   - at exclusive gateways, choose the outgoing flow; choosing a flow that goes back reopens
     the activities in the loop (rework); **Change decision** erases a decision already made;
   - **Reopen** reopens a completed activity (the ticks are kept).

## Files

```
<data folder>/
  workflows/<id>.toml        condition and deliverables of each activity, name, notes
  workflows/<id>.bpmn        the diagram (plain BPMN 2.0; opens in Camunda Modeler, bpmn.io…)
  instances/<id>/<folders…>/<instance>.toml   what happened in each instance (folders optional, any depth)
```

You can edit the `.toml` files by hand (the app detects the change when the window regains focus) and the `.bpmn` with
another BPMN editor. Complete examples in [exemplo/](exemplo/).

**Workflow** (`workflows/admissao.toml`):

```toml
schema = 1
id = "admissao"
name = "Employee onboarding"
updated = 2026-12-01T16:00:00Z

[activities.Activity_Docs]          # id of the element in the diagram
name = "Collect documents"          # informational (comes from the diagram)
inputs = [
  { id = "in_cc0001", label = "ID card", required = false, uri = "https://example.com/templates/id.pdf" },
  { id = "DataObjectReference_Form", dataObject = true },   # comes from a Data Object in the diagram
]
```

**Instance** (`instances/admissao/2026-12-01-joao-silva.toml`):

```toml
schema = 1
id = "2026-12-01-joao-silva"
workflow = "admissao"
title = "João Silva"
cancelled = false

[gateways]
Gateway_Valid = "Flow_Sim"                      # chosen flow

[activities.Activity_Docs]
done = 2026-12-02T10:00:00Z                     # absent = not completed
[activities.Activity_Docs.checks.in_cc0001]
checked = true
uri = "https://drive.example.com/joao/id.pdf"   # this instance's document

[[log]]                                         # history, always at the end
at = 2026-12-02T10:00:00Z
event = "complete"
element = "Activity_Docs"
```

## Organising instances in folders

Instances can be arranged in a hierarchy of **any structure and depth**, such as `2026/Subject`, `Subject/2026` or
`Client/2026/Subject`. The hierarchy is simply the sub-folders under `instances/<workflow>/`: choose the folder when creating
an instance (levels separated by `/`; existing folders are suggested), move it later with **Move…** on the instance page, or move
the `.toml` file by hand. Instance ids stay unique within a workflow, regardless of folder.

In the instance tables, a **Folder** column and the "Group by folders" option show the hierarchy, and the list can be sorted by
**several criteria** at once: click a header to sort by it, Shift+click to add a further criterion (click again to reverse it, a
third time to remove it), or use the "Sort by" bar to add, reverse and remove criteria. Empty values always come last.

Two files with the same id in different folders cannot coexist: the first one found is used and the other is listed as an error until you rename or delete it.

## Security notes

The page has a Content-Security-Policy (no inline scripts, no `eval`). Document links accept only `http(s)`, `mailto` and relative
URIs. Previewing a document from another server asks for confirmation first (it reveals your IP to that server), loads it in a
sandboxed frame, and can remember the server in this browser.

## How instances follow the workflow

An instance **stores neither a copy of the workflow nor the "current position"**: it stores only facts (activity completed,
input ticked, decision at a gateway), linked to diagram ids. The state shown (active, pending,
completed…) is always **calculated** from the current workflow and those facts. That is why there are no migrations:

| Change to the workflow | Effect on instances |
|---|---|
| New activity before the current point | It becomes active; the following ones already completed become "completed ahead of time" |
| Activity removed | Its facts become **orphans**; the flow follows the new path |
| Deliverable added | It appears unticked; activities already completed stay completed, with a warning that the condition is not met |
| Deliverable removed / condition changed | Re-evaluated; ticks without a deliverable become orphans |
| Rename, move, change the task type | No effect (the ids are kept) |
| Delete and recreate an element | New id: the old one's state becomes orphaned |

Orphans are **never deleted automatically**: if you undo the change to the workflow, the state comes back.
The instance page lists them and lets you clear them.

## Supported BPMN

Tasks of any type, sub-processes (counted as a single activity), start/end and
intermediate events, exclusive gateways (manual decision) and parallel gateways (fork and join), Data Objects as
deliverables. Pools and lanes are visual only. **Not supported** (the app warns you): inclusive and event-based
gateways (treated as exclusive), execution of the inside of sub-processes, automatic timers
and data outputs. Boundary events (e.g. "1/3 deadline") do not fire on their own: trigger them by hand on the activity card.

## Limitations

- Comments written by hand in the `.toml` files do not survive a rewrite by the app.
- A `notes` value written as a plain string loses a trailing line break when rewritten.
- Dates are normalised to UTC without milliseconds.
- If a file was changed outside the app, saving asks you to choose between reloading and overwriting.
- Deliverables belonging only to one instance (outside the workflow) and several simultaneous users are not supported.

## Development

No build: HTML, CSS and JavaScript in classic scripts (works on `file://`). The logic (formats,
graph, engine) lives in pure modules that run in the browser and in Node.

```
app/js/      util, toml-io, model, bpmn-graph, engine, storage, repo, main, ui/*
app/css/     app.css
vendor/      bpmn-js 18.33.1 and smol-toml 1.9.1 (pinned versions, copied into the project)
exemplo/     sample data; app/js/exemplo.js is generated from it
tests/       tests
tools/       gen-exemplo.js
```

**Tests**

```
node --test                      # formats, model, engine and repository (no dependencies)
```

and open `http://localhost:8000/tests/graph.html` (static server) for the BPMN reading test,
which needs `DOMParser`.

**Regenerate `app/js/exemplo.js`** after changing `exemplo/`: `node tools/gen-exemplo.js` (a test fails
if they get out of sync).

**Regenerate `vendor/smol-toml/smol-toml.js`** (the package only publishes ESM/CJS; a classic bundle is generated):

```
# in a temporary folder, outside the project
npm init -y && npm install smol-toml@1.9.1 esbuild
npx esbuild node_modules/smol-toml/dist/index.js --bundle --minify --format=iife --global-name=TOML \
  --footer:js="if(typeof module==='object'&&module.exports)module.exports=TOML;" \
  --outfile=<project>/vendor/smol-toml/smol-toml.js
```

**bpmn-js**: copy from `https://unpkg.com/bpmn-js@18.33.1/dist/` the files
`bpmn-modeler.production.min.js`, `bpmn-navigated-viewer.production.min.js`, `assets/diagram-js.css`,
`assets/bpmn-js.css` and `assets/bpmn-font/css/bpmn-embedded.css` into `vendor/bpmn-js/`.

## EU AI Act (Regulation (EU) 2024/1689)

- **No AI system.** The application does not contain, call or embed any AI model or service. It is
  deterministic software (BPMN editing, a rule/formula engine and TOML files) that runs entirely in your
  browser and sends no data anywhere. It does not generate, manipulate or classify content, and it does not
  interact with people through an AI system, so the transparency obligations of Article 50 do not apply, and
  no AI-system risk classification (prohibited, high-risk) is triggered by its features.
- **Decisions stay human.** Gateway decisions, forcing and skipping activities are always made by the user
  and recorded in the instance history. If you use the app for decisions about people (e.g. staff
  onboarding), you remain responsible for complying with the applicable law, including the GDPR.
- **AI-assisted development.** Parts of the source code, tests and documentation (including this README's
  English translation) were written with the help of an AI assistant (Claude, by Anthropic) and reviewed by the
  maintainer. This disclosure is voluntary; it is not required by the AI Act for software of this kind.
- **If you add AI features** (e.g. text generation or automated decisions) or build on this project
  within a larger system, re-assess your obligations under the AI Act, including Article 50 (disclosing AI
  interaction and AI-generated content) and Article 4 (AI literacy).
