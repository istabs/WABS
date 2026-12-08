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
   - a **Deadline**: *N* days, weeks or months after the instance starts or after another activity, counted from that
     activity's **planned** completion (its own deadline) or its **actual** completion (estimated with the planned date until it is
     completed), plus an optional **risk warning** lead time. In the `.toml`:
     `deadline = { amount = 10, unit = "days", after = "Activity_A", basis = "actual", warn = 3, warn_unit = "days" }`
     (`unit`: `days`/`weeks`/`months`; no `after` = instance start; `basis`: `planned` by default). Select a **boundary timer event** to set when it is due:
     *N* units after the activity starts (`[timers.<id>]` with `amount`/`unit`) or a fraction of the activity's deadline (`fraction = "1/3"`);
     a `<timeDuration>` such as `P5D`, `P2W` or `P1M` in the diagram is used when nothing is set.
   A **Data Object** linked to an activity (arrow from the Data Object to the activity) is added
   automatically to that activity's list of deliverables. Save with the button or Ctrl/Cmd+S.
   When saving, the app tells you which instances change state and asks for confirmation.
3. **New instance** (workflow page) creates a case to track. In the instance:
   - tick the deliverables, record the link to the actual document, and add notes;
   - **Complete** is only enabled when the condition is met; **Force…** and **Skip…** bypass the
     condition, with a mandatory justification that is kept in the history;
   - at exclusive gateways, choose the outgoing flow; choosing a flow that goes back reopens
     the activities in the loop (rework); **Change decision** erases a decision already made;
   - **Reopen** reopens a completed activity (the ticks are kept);
   - **deadlines**: an unfinished activity (active, or pending and still reachable) is shown with a **yellow** background when it is
     at risk (today is within the warning lead time) and **red** when it is late (today is after its deadline); the day of the deadline itself is still on time.
     A boundary timer that is due but not fired turns its activity yellow (red if the event interrupts it). Estimated deadlines are marked "(estimated)".
     The lists of instances show the next deadline and the number of late/at-risk activities. Nothing is stored in the instance: it is all calculated.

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

## Links to documents

A document link accepts `http(s)://` addresses, `mailto:` and relative paths. For a file on your own computer, enter a
`file:///` address, for example `file:///home/user/Documents/Project/report.pdf` (on Windows, `file:///C:/Documents/report.pdf`;
spaces may be written as `%20` or left as they are). Browsers do not open `file:` links from a web page, so the app shows the
path as text with a **Copy path** button, to paste into your file manager or a viewer. Paths are specific to each computer: for
a document that others must open too, use a shared `https://` link.

**Documents folder (Chrome, Edge).** To open a local file with one click, choose a **Documents folder…** in the header (read-only
access, asked once; the browser may ask again after a restart) and write the link relative to it, for example
`docs:reports/2026/summary.pdf`. The file opens in a new tab. Only files inside that folder can be reached (`..` is refused), and
HTML, SVG and script files open as plain text. The same `docs:` link works for anyone who chooses a folder with the same
structure. The folder choice is stored in this browser only.

## Organising instances in folders

Instances can be arranged in a hierarchy of **any structure and depth**, such as `2026/Subject`, `Subject/2026` or
`Client/2026/Subject`. The hierarchy is simply the sub-folders under `instances/<workflow>/`: choose the folder when creating
an instance (levels separated by `/`; existing folders are suggested), move it later with **Move…** on the instance page, or move
the `.toml` file by hand. Instance ids stay unique within a workflow, regardless of folder.

In the instance tables, a **Folder** column and the "Group by folders" option show the hierarchy, and the list can be sorted by
**several criteria** at once: click a header to sort by it, Shift+click to add a further criterion (click again to reverse it, a
third time to remove it), or use the "Sort by" bar to add, reverse and remove criteria. Empty values always come last.

Two files with the same id in different folders cannot coexist: the first one found is used and the other is listed as an error until you rename or delete it.

## Versioning

The app follows [Semantic Versioning](https://semver.org/) (`MAJOR.MINOR.PATCH`):

- **MAJOR**: a change that breaks existing data folders (e.g. a new `schema` that older files cannot be read with) or removes a feature;
- **MINOR**: new backwards-compatible features;
- **PATCH**: bug fixes, security fixes and documentation.

The version is shown in the header, next to the icon. It lives in `app/js/version.js` and must equal `version` in `package.json`
(a test enforces this). To release: bump both, run `npm test`, commit, and tag it (`git tag vX.Y.Z && git push --tags`).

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
and data outputs. Boundary timer events (e.g. "1/3 deadline") have a due date and highlight the activity once it passes,
but they do not fire on their own: trigger them by hand on the activity card.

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
  --banner:js="/*! smol-toml 1.9.1 | BSD-3-Clause | Copyright (c) Squirrel Chat et al., All rights reserved. See ./LICENSE */" \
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

## GDPR (Regulation (EU) 2016/679)

This section describes how the software handles personal data. It is technical information, not legal advice.

**Assessment.** The application is a client-side tool with no server component, no analytics, no telemetry, no
advertising and no third-party scripts, fonts or trackers (all dependencies are vendored in `vendor/`). The
maintainers receive no personal data from it and do not process any on your behalf, so they are neither
controller nor processor for the data you enter. **You** (or your organisation) are the controller of any
personal data you put in your workflows and instances, and you are responsible for the lawfulness of that
processing (Art. 5 and 6), for informing data subjects (Art. 13–14) and for the other duties below.

**Where personal data may appear.** Instance titles and ids (e.g. a person's name, as in the example
`2026-12-01-joao-silva`), notes, links to documents, justifications for forcing/skipping an activity, the
history (`[[log]]`) and folder names. The example data in `exemplo/` is fictitious.

**Where it is stored.**

| Data | Location | Purpose / retention |
|---|---|---|
| Workflows and instances (`.toml`, `.bpmn`) | The data folder you choose, on your device or sync service (OneDrive, Dropbox, git…) | Kept until you delete the files |
| Reference to the chosen folder (IndexedDB `wf-app`) | This browser only | Lets the app reopen the folder; removed by clearing site data |
| Language preference (`wf.lang`) and trusted preview servers (`localStorage`) | This browser only | Strictly functional, no identifier; removed by clearing site data |
| Offline cache of the app's own files (`sw.js`) | This browser only | Contains application code only, never your data |
| Demo mode (`?demo`) | Browser private storage or memory | Fictitious sample data; `?demo=reset` restores it |

The app sets **no cookies** and uses no tracking or advertising identifiers. The storage above is strictly necessary
to provide the functionality you request, so no consent banner is required under the ePrivacy rules.

**Data flows to third parties.**

- The app itself makes **no network requests with your data**. Opening a document link or loading the app from a
  web server are the only network activity.
- **Document preview** is optional and off by default for each server. Before loading a document from another
  server the app asks for confirmation, because the server learns your IP address and that you opened the link.
  Previews are loaded in a sandboxed frame, with no referrer and without credentials. Some links are converted
  to embeds of Google (Docs/Drive) or YouTube (`youtube-nocookie.com`); those providers then process your data
  under their own policies. Choosing "remember this server" stores only the server's origin in this browser.
- **Hosting.** If you use the published GitHub Pages site, GitHub as the host processes technical data such as your
  IP address in its server logs (see GitHub's privacy statement). Your workflow and instance data is never sent
  there. To avoid this, run the app locally (`node serve.js`) or from `index.html`.
- **Sync services.** If the data folder is inside OneDrive, Dropbox, git, etc., that service processes the files as
  your processor or independent controller; you need an appropriate agreement and transfer basis (Chapter V).

**Data-subject rights (Art. 15–21).** Since the data are plain text files in a folder you control, access,
portability, rectification and erasure are done by reading, copying, editing or deleting the files (or from the
app: edit, **Clear orphans**, **Move…**). Remember that:

- erasing an instance file does not erase copies in backups, sync history or **git history**; if you use git,
  rewrite history or avoid committing personal data;
- the instance history (`[[log]]`) is an append-only record by design; edit or remove entries by hand in the
  `.toml` when erasure or rectification requires it;
- document links point to files that live elsewhere; erase those separately.

**Recommendations for controllers.**

- **Minimise** (Art. 5(1)(c), 25): prefer pseudonymous ids and titles (a case number instead of a name), and do not
  record special-category data (Art. 9) or criminal-offence data (Art. 10) in titles, notes or justifications.
- **Retention** (Art. 5(1)(e)): define how long instances are kept and delete the files afterwards.
- **Security** (Art. 32): the files are **not encrypted** by the app. Use full-disk encryption, access controls on
  the folder and the sync service, and trusted devices. There is no authentication or access control inside the
  app and it does not support several simultaneous users.
- **Accountability** (Art. 30, 35): record this processing in your register of processing activities and carry out a
  data-protection impact assessment where required, e.g. for large-scale or systematic processing of staff data.
- **Automated decisions** (Art. 22): the app takes no decisions on its own; gateway choices, forcing and skipping are
  made by people and logged (see the EU AI Act section).
- **Breaches** (Art. 33–34): since the data live on your own systems, detection and notification of a breach are your
  responsibility.

**Privacy by design.** Local-first storage, no server, no telemetry, a strict Content-Security-Policy, safe-URI
filtering and explicit confirmation before contacting third-party servers (see *Security notes*).

## NIS2 (Directive (EU) 2022/2555)

This section is technical information, not legal advice.

**Applicability.** NIS2 applies to *entities* (essential or important entities in the sectors of Annexes I and II,
subject to size thresholds and national transposition), not to software as such. This project is a free, client-side
tool: it is not an operator of any service, it has no servers, accounts or infrastructure, and the maintainers
are not an entity in scope because of it. If **your organisation** is in scope and uses the app, the app is one
component of *your* risk-management and supply-chain measures (Art. 21), and the obligations below are yours.

**How the project supports your Art. 21(2) measures.**

| Art. 21(2) measure | Relevant facts about the app |
|---|---|
| (a) Risk analysis and information-system security | Attack surface is small: static files, no server-side code, no database, no network API. Data stays in a local folder. |
| (d) Supply-chain security | Only two runtime dependencies, **vendored at pinned versions** (bpmn-js 18.33.1, smol-toml 1.9.1); no package manager at runtime, no CDN, no third-party scripts. The regeneration steps are in *Development*. Source is public for review. |
| (e) Secure development and vulnerability handling | Content-Security-Policy (no inline scripts, no `eval`), safe-URI filtering, id validation, sandboxed previews with confirmation, hardened `serve.js` (loopback only, host/method/path allow-list, security headers). Tests run in CI before every publish (`.github/workflows/pages.yml`). |
| (f) Effectiveness assessment | Automated tests (`npm test`); security reviews and DAST-style checks were carried out on the code base (see the git history). |
| (g) Basic cyber hygiene | Keep the browser up to date; install the app only from a source you trust. |
| (h) Cryptography and encryption | The app does not encrypt data at rest. Use full-disk or folder encryption; use HTTPS (or `localhost`) to load the app. |
| (i) Access control and asset management | None inside the app (single user, no authentication). Control access through the operating system and the sync service. |
| (c) Business continuity and backup | The data are plain text files: back them up and version them like any other files. The app works offline after the first visit. |

**What remains your responsibility** (not covered by the software):

- **Governance and training** (Art. 20, 21(2)(g)): management approval of the measures and cybersecurity training.
- **Incident handling and reporting** (Art. 21(2)(b), Art. 23): the app has no logging or monitoring and does not detect
  incidents. The instance history (`[[log]]`) records workflow events, not security events, and is not tamper-proof.
  Early warning (24 h), notification (72 h) and final report (one month) are obligations of the entity.
- **Hosting and endpoints**: patching of the browser and operating system, protection of the machines and sync
  services that hold the data folder, and secure configuration of any server you use to publish the app.
- **Supplier assessment**: if you use the published GitHub Pages site, GitHub is a supplier in your supply chain.
  Running the app locally removes that dependency.
- **Multi-factor authentication, secure communications and network security** (Art. 21(2)(i)–(j)) for the
  systems around the app.

**Vulnerability disclosure** (Art. 12 and Art. 21(2)(e); see also the Cyber Resilience Act, Regulation (EU) 2024/2847,
for products with digital elements). Please report suspected vulnerabilities privately to the maintainer through the
repository's *Security → Report a vulnerability* (GitHub private advisories), not in public issues. Dependency
updates are manual: when a vulnerability is published for bpmn-js or smol-toml, bump the pinned version, regenerate
the vendored files as described in *Development*, and run the tests.

## Cyber Resilience Act (Regulation (EU) 2024/2847)

This section is technical information, not legal advice.

**Applicability.** The CRA covers *products with digital elements* made available on the EU market **in the course of a
commercial activity** (Art. 2, 3). Free and open-source software that is developed or supplied **outside a commercial
activity** is not in scope (Recitals 15 and 18). This project is a non-commercial, publicly available source code
project: it is offered free of charge, with no paid support, no monetisation (no ads, no data collection) and no
sale of related services. On that basis, **the maintainer is not a manufacturer under the CRA and no CE marking applies**.
The maintainer would only be an *open-source software steward* (Art. 24) if the project were supported on a
sustained basis for commercial use; light-touch duties would then apply (a cybersecurity policy, cooperation with
market surveillance authorities and handling of vulnerabilities).

**This changes if** you, or your organisation, distribute the app or a derivative **commercially** (sell it, bundle it
in a paid product or service, charge for support, or monetise it). You then become the manufacturer of that product
and must meet the CRA yourself:

- **Essential requirements** (Annex I): secure by design and by default, no known exploitable vulnerabilities on release,
  security updates, protection of data, minimal attack surface, and a software bill of materials (SBOM).
- **Due diligence on components** (Art. 13(5)): the vendored dependencies (bpmn-js 18.33.1, smol-toml 1.9.1) are
  integrated components that you must keep free of known vulnerabilities.
- **Technical documentation, risk assessment, conformity assessment, EU declaration of conformity and CE marking**
  (Art. 13, 28–32), and a support period of normally at least five years (Art. 13(8)).
- **Reporting** actively exploited vulnerabilities and severe incidents to the CSIRT and ENISA (Art. 14), which applies from
  **11 September 2026** (early warning within 24 h, notification within 72 h, final report afterwards). Most other
  obligations apply from **11 December 2027**.

**How the project already lines up with the CRA's essential requirements** (useful to downstream manufacturers):

| Annex I topic | State of the project |
|---|---|
| Attack surface and secure defaults | Static files; no server, accounts, network API or default credentials. `serve.js` listens on loopback only with a host/method/path allow-list and security headers. |
| Protection against common attacks | Content-Security-Policy (no inline scripts, no `eval`), safe-URI filtering, id validation, sandboxed previews behind a confirmation. |
| Data minimisation and confidentiality | Local-first; no telemetry; no data leaves the device (see *GDPR*). Data at rest is **not encrypted** by the app. |
| Integrity | Pinned vendored dependencies; tests run in CI before publishing; file-change detection prevents silent overwrite. |
| Vulnerability handling | Private reporting channel and manual dependency-update process (see *NIS2*). |
| Security updates | Delivered by `git pull`, or automatically by the service worker when the installed app is reopened online. |
| Transparency | Open source, with the source code, dependency versions and build steps documented in this README. |

**Known gaps** for anyone who needs to comply as a manufacturer: no formal SBOM file (the two runtime components and their
versions are listed above and in *Development*), no declared support period, no published security policy file
(`SECURITY.md`), no automated dependency or vulnerability scanning, no signed releases. The project is licensed under the
EUPL-1.2 (see *Licences and third-party components*), which defines the terms on which others may use, modify and
redistribute the code.

## Licences and third-party components

**This project.** The project's own code, documentation and sample data (`exemplo/`) are licensed under the
[European Union Public Licence v. 1.2 (EUPL-1.2)](LICENSE). In short: you may use, modify and redistribute the work,
including commercially, but if you distribute a modified version (or provide it as an online service) you must make
its source code available under the EUPL or a compatible licence (listed in the Appendix of the licence, which includes the
GPL, LGPL, MPL and others). The licence applies to this project only: the third-party components below keep their own
licences.

**Third-party components** (vendored in `vendor/`, unmodified, pinned versions):

| Component | Version | Licence | Obligations |
|---|---|---|---|
| [bpmn-js](https://github.com/bpmn-io/bpmn-js) (with diagram-js and its CSS) | 18.33.1 | bpmn.io licence (MIT-style, © Camunda Services GmbH) | Keep the licence notice; **the bpmn.io logo/link shown on the diagram canvas must not be removed or hidden** (the app does not hide it). See <https://bpmn.io/license/>. |
| bpmn-font (`bpmn-embedded.css`) | 0.13.0 (npm `bpmn-font`) | SIL Open Font License 1.1 (© Camunda Services GmbH) | Keep the notice and licence text; the font may not be sold on its own. |
| [smol-toml](https://github.com/squirrelchat/smol-toml) | 1.9.1 | BSD-3-Clause (© Squirrel Chat) | Redistributions must reproduce the copyright notice and disclaimer. |

All three are permissive licences, compatible with the EUPL-1.2 and with commercial distribution of the combined work. Their licence texts travel with the code: `vendor/bpmn-js/LICENSE`,
`vendor/bpmn-js/LICENSE-bpmn-font` and `vendor/smol-toml/LICENSE`, and the minified `smol-toml.js` carries a header with its
copyright notice (BSD-3-Clause requires the notice to be reproduced). Keep these files when redistributing, and update them
when you bump a version. The app icons in `assets/` and the
sample data in `exemplo/` were produced for this project; confirm their origin before redistributing them under a
different licence.
