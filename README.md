# BPMN Workflows

**Draw a process once. Track every case that follows it. Keep all of it in plain text files that you own.**

BPMN Workflows is a browser application to **design workflows in BPMN** and **follow each case (instance)**
step by step: what has been delivered, who decided what, what is due next and what is already late.
It has no server, no database and no account. Everything is stored as readable text files (`.toml` and `.bpmn`)
in a folder on your computer, so you can back it up, sync it or put it under git like any other folder.

```
git clone https://github.com/istabs/WABS.git WABS && cd WABS
npm start                # opens http://localhost:8000 — then add ?demo to explore the sample data
```

## Why you might like it

- **Nothing to install or administer.** It is a static page: double-click `index.html`, or serve the folder. No back end, no sign-up, no telemetry.
- **Your data stay yours.** Workflows and cases are text files in a folder you choose. Read them, edit them by hand, diff them, version them.
- **Change the process without breaking the cases.** An instance stores only facts (done, ticked, decided). Its state is recalculated from the
  current diagram, so editing a workflow updates every instance immediately, with no migrations. Before you save, the app tells you which instances will change.
- **Deadlines you can see.** Give each activity a deadline relative to another activity; cases turn yellow when a deadline is at risk and red when it is missed.
- **Standard BPMN 2.0.** The diagram is an ordinary `.bpmn` file that also opens in Camunda Modeler or bpmn.io.
- **Works offline**, installs as an app (Chrome, Edge), and speaks English, Portuguese, French and German.

## What you can do

| | |
|---|---|
| **Design** | Draw the process with a full BPMN editor: tasks, sub-processes, exclusive and parallel gateways, events, Data Objects, pools and lanes. Import and download `.bpmn`. |
| **Describe each activity** | List its **deliverables** (documents, dates, amounts, choices), mark which are required, add reference links, limits and formulas, and set a **deadline**. |
| **Run cases** | Create an instance per case, tick deliverables, attach the link to each real document, decide at gateways, complete, force, skip or reopen activities. |
| **Know who does what** | Assign people to activities, in the workflow or just in one case. The **Tasks** page shows each person what they have to do now, soonest deadline first. |
| **Watch the clock** | See at a glance which activities and cases are at risk or late, in the diagram, on the activity cards and in the lists. Boundary timers show when they are due. |
| **Keep a journal** | Write what happened in each activity. If you use ContractMgr, see which entries have reached the journal of the linked tender. |
| **Keep a record** | Every action is written to the instance history. A timeline (Gantt) shows how long each activity took, and a summary lists everything delivered. |
| **Stay organised** | Arrange workflows (`path = "Sales/Customers"`) and instances in folders of any depth, group and filter the lists, and sort by several columns at once. |
| **Call other processes** | A call activity can start an instance of another workflow, and completes when that instance finishes. |

## Try it in two minutes

1. Get the code and start it (Node ≥ 18; or `python3 -m http.server 8000` if you prefer):
   ```
   git clone https://github.com/istabs/WABS.git WABS && cd WABS
   npm start
   ```
2. Open `http://localhost:8000/?demo`. The demo loads sample workflows (among them *employee onboarding*, a *procurement procedure* with boundary timers and a
   *holiday request* with a followed sub-process) into the browser's private storage, without touching any folder. `?demo=reset` restores it.
3. Open an instance. Tick a deliverable, complete an activity, take a decision at a gateway and watch the diagram follow.
4. Click **Design** on a workflow, select an activity and look at its **Deadline** and **Deliverables**.
5. When you are ready for real data, leave the demo and choose a **data folder** (new and empty is fine).

To read and write a folder you need **Chrome or Edge** (File System Access API). See [How to open](#how-to-open) for the other modes.

## A short tour

### 1. Design the workflow

**New workflow** creates a diagram with a start event and opens the editor. Draw the process, then select an activity to describe what it needs.
To tidy the diagram, select several elements (Shift+click, or the lasso tool in the palette) and use the buttons at its top right:
**align** them (left, centre, right, top, middle or bottom) or **distribute** three or more evenly across. Undo with Ctrl/Cmd+Z.
**Hide panel** gives the diagram the whole width, and **Show panel** brings it back.
Save with the button or Ctrl/Cmd+S. When saving, the app lists the instances whose state would change and asks for confirmation.

**Deliverables.** Each activity has a list of deliverables. Each one has a type, an optional reference link (e.g. a template) and a **Required** checkbox:
the activity can only be completed when all required deliverables are ticked.

| Type | In the instance |
|---|---|
| Text | a tick box and a free-text field |
| Date, Date (today) | a date; *Date (today)* is pre-filled with the instance's creation date |
| Integer, Real number | a number, with optional **Minimum** and **Maximum** (`min`/`max`); values outside the limits are rejected |
| Money | an amount, with optional **Minimum** and **Maximum**; **Limits** says whether they are **Mandatory** (the default: values outside are rejected) or **Warning only** (`limits = "warn"`: values are accepted and a warning is shown) |
| List, Checklist | one option, or several, from a list you define |
| Label | just the tick box |

A **Data Object** linked to an activity in the diagram (arrow from the Data Object to the activity) is added automatically to that activity's deliverables.

**Variables and formulas** (Date, Integer, Real number and Money). Give a deliverable a variable name (e.g. `proposal-deadline`) and, in another deliverable,
write a formula that refers to it with `$`, such as `$start-date + ($proposal-deadline - $start-date) / 3`. Operators `+ - * /` and parentheses are supported;
a hyphen between letters is part of the name, so **subtract with spaces** (`$a - $b`). Dates count in days: date − date = days, date + days = date.

**Working days.** `diautil(date)` returns the date itself if it is a working day, and otherwise the next one, skipping Saturdays, Sundays
and the holidays listed under **Settings** (e.g. `diautil($notified + 10)`). To give an activity a deadline on a working day, put such a
formula in a date deliverable with a variable and count the deadline from it, with an amount of 0.
The calculated value pre-fills the field in the instance; if you change it by hand, your value prevails and a "↺ calculated" button restores it.
Formulas can be chained; if a variable is missing, there is no calculated value. In the `.toml`: `var = "…"`, `formula = "…"`.

**Sub-processes.** By default a sub-process counts as **one activity**, and what is drawn inside it is only documentation. Select it and tick
**Follow the inside in instances** (`follow = true` in the `.toml`) to track its inner steps: each inner activity then has its own status,
deliverables, deadline and assignees. This applies to plain sub-processes and transactions, not to ad hoc or event sub-processes,
nor to call activities (see below). Nested sub-processes have their own tick.

- The inside starts at its start events (or, without one, at the elements with no incoming flow). The sub-process **completes by itself** when
  nothing inside is active or waiting and an element with no outgoing flow has been reached; only then does the outer flow continue.
- It has no deliverables or **Complete** button of its own (deliverables already listed on it are kept, but unused). Its deadline and boundary events still apply.
- **Force…**, **Skip…** or an interrupting boundary event close it as a whole: the inside becomes read-only until you reopen the sub-process.
  Once it has completed by itself, reopen an inner activity instead.

### 2. Run a case

**New instance** (on the workflow page) creates a case to track. The instance page shows the diagram on the left, coloured by state,
and the work to do on the right:

- tick the deliverables, record the link to the actual document, fill in values and add notes;
- **Complete** is enabled only when the required deliverables are ticked; **Force…** and **Skip…** bypass the condition, with a mandatory
  justification that is kept in the history;
- at exclusive gateways, choose the outgoing flow (**Edit date** corrects when it was decided); choosing a flow that goes back reopens the activities in the loop (rework), and
  **Change decision** erases a decision already made;
- **Reopen** reopens a completed activity (the ticks and the start date are kept, and completing it again keeps the
  previous completion date unless a deliverable changed); **Edit start** and **Edit date** correct when an activity started or ended;
- boundary events (e.g. a timer) are triggered by hand on the activity card, and **Edit date** there corrects when one was triggered
  (for an interrupting event, the activity's completion date moves with it);
- **Change…**, next to the assignees, gives the activity to other people in this instance only;
- **Cancel instance** stops a case without deleting it, and it can be reactivated later.

A followed sub-process appears as a card with its progress (e.g. 2/3) and the cards of its inner activities below it. Choosing an inner activity
opens the sub-process in the diagram; the breadcrumb at the top of the diagram goes back. In the lists and in **Tasks**, inner activities show as *sub-process › activity*.

**Replay**, at the top of the page, sends a token through the diagram from the start to the current activity, along the path this case took, and scrolls the
view to follow it. Parallel branches are shown one after the other. Dragging the diagram stops the view from following. The selector next to it sets the speed (0.5× to 4×), also while it runs, and **Stop** ends the replay.
A timeline across the bottom of the diagram shows the date the token is at, with a bar for each activity; the longer an activity took, the longer the token
stays on it. It stays after the replay ends, until you close it (×).
With loops, the token walks each pass with its own dates and goes back along the loop flow (see **Loops**).

Above the cards, **Start** shows when the case began and **End** when each reached end event was reached; **Edit date** changes them
(`created`, `end_dates` in the `.toml`). Changing the start moves the activities that began with the instance and the deadlines counted from it;
it cannot be later than what has already happened. An end date cannot be earlier than the arrival of the flow.

Below the cards you find the list of all activities, the **Completed deliverables**, the **Timeline**, free **Notes** and the full **History**.

### 3. Keep an eye on deadlines

Deadlines are set in the workflow and shown in the instances.

**In the workflow.** Select an activity and set its **Deadline**: *N* days, weeks or months **after** or **before**

- the **instance start**, or
- another activity's **planned completion** (that activity's own deadline), or
- another activity's **actual completion** (until it is completed, its planned date is used and the deadline is marked *estimated*), or
- a **date deliverable** that has a variable, on this or another activity (e.g. `$proposals-deadline`): the value typed in the instance
  or, failing that, the result of its formula. With an amount of 0 that date is the deadline itself. While it is empty, there is no deadline.
  Choose **before** to count backwards from it.

Add a **Risk warning** lead time (e.g. 3 days) to be alerted before the deadline. The editor warns about deadlines that cannot be calculated
(a reference to a deleted activity, a planned date of an activity without a deadline, or a cycle).

**In the instance.** An unfinished activity is shown with a coloured background in the diagram, on its card and in the lists:

| Colour | Meaning |
|---|---|
| **Yellow — at risk** | today is within the warning lead time before the deadline, or a non-interrupting boundary timer is due |
| **Red — late** | today is after the deadline (the day of the deadline itself is still on time), or an interrupting boundary timer is due |

The card says how many days are left or overdue, and a completed activity shows "Completed *N* day(s) late" when it missed a firm deadline.
Only work that is certain to happen is flagged: the active activities and those that follow them. Activities behind an exclusive gateway
that is still undecided, or on a branch that a decision ruled out, are not flagged. Cancelled instances raise no alerts.

**In the lists.** Each row shows the active activities as coloured tags with the days left or overdue ("Review · 3 days left", "Review · 2 days late"):
red = late, yellow = at risk, green = on track, grey = no deadline; `*` marks an estimated deadline and ⏱ a boundary timer that is due.
A sortable **Deadline** column gives the instance's next deadline with the same countdown, plus the number of late, at-risk and
completed-late activities; a coloured stripe marks rows that need attention, and a filter narrows the list to *late*, *at risk* or *on track* instances.

**Boundary timers.** Select a boundary timer event in the diagram to say when it is **due**: *N* days, weeks or months after its activity starts,
or a fraction of the activity's deadline (`1/3`, `2/3`…). A `<timeDuration>` of `P5D`, `P2W` or `P1M` in the diagram is used when nothing is set.
A fraction is measured from the day the activity starts to its deadline, rounded to whole days: started on 1 March with a deadline
of 31 March, `1/3` is due 10 days later, on 11 March. The activity card shows this calculation.
Once due, the timer is highlighted and its **Trigger** button stands out. Timers never fire on their own: you trigger them.

Nothing about deadlines is stored in the instance. It is all calculated from the workflow, the instance's facts and today's date,
so changing a deadline in the workflow updates every case at once. Deadlines have day granularity (local date); months are calendar months
(31 January + 1 month = 28 or 29 February).

### 4. Assign people and see your tasks

**Settings.** The **Settings** tab has the list of users (collapsed until you open it), the departments and the holidays
(`settings.toml`). A holiday has a date and a name, and may repeat every year; enter movable ones (e.g. Good Friday) year by year.

**Users.** The list of users keeps the people of the data folder (`users.toml`). Each person has a name and a fixed identifier.
Removing someone does not change existing assignments: they show "*id* (removed)" until you change them.

**Departments.** The same tab groups users into departments: the list of users shows each person's departments, with a button
to change them, and the list of departments shows their members. In the editor, an activity can have one or several departments:
then only their members are offered as assignees, both in the workflow and in each instance. People already assigned who are
not members stay assigned, marked "outside the departments". An activity without departments offers everyone.

**Assignees.** In the editor, select an activity and tick its usual **Assignees** (one or several). Every instance follows the workflow,
so changing an assignee there updates all the cases at once. On the instance page, **Change…** assigns other people, or nobody, in that case only;
**Restore from workflow** undoes it. These changes are kept in the history. Any assignee, or anyone else, can complete the activity.

**Tasks.** Choose who you are in the header ("Who am I?"). The **Tasks** tab then opens with your tasks: the active activities assigned to you in all the
instances, sorted by deadline. The filter shows another person's tasks, everyone's, or the unassigned ones. Pending decisions at gateways have no
assignee, so they appear under *Everyone* and *Unassigned*. The instance lists have the same filter by person.

Who you are is only a filter preference stored in this browser. It is **not a login** and does not restrict what anyone can see or change.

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
| Deadline added or changed | Recalculated in every instance; colours follow at once |
| Assignees changed | They change in every instance, except where they were changed for that instance |
| Rename, move, change the task type | No effect (the ids are kept) |
| Sub-process set to be followed | Where it is active, its first inner activities become active; where it was already completed, it stays completed. Ticks made on it become orphans |
| Sub-process no longer followed | It is a single activity again; facts of the inner activities become orphans |
| Delete and recreate an element | New id: the old one's state becomes orphaned |

Orphans are **never deleted automatically**: if you undo the change to the workflow, the state comes back.
The instance page lists them and lets you clear them.

## How to open

You need **Chrome or Edge** to read and write to a folder (File System Access API).

- **Double-clicking `index.html`** works.
- Alternatively, serve the project folder with any static server and open it in the browser:
  `node serve.js` (or `npm start`), or `python3 -m http.server 8000` and `http://localhost:8000/`. Your data still stay in your folder.

The first time, choose the **data folder** (it can be new and empty, or inside OneDrive, Dropbox or git).
On later visits, the "Reopen folder" button asks for permission again with one click.

Other modes:

- **Demo**: `?demo` (e.g. `index.html?demo`) opens sample data in the browser's private storage,
  without touching any folder. `?demo=reset` restores the data. When opened via `file://`, the browser
  blocks that storage and the demo is kept in memory only (the header warns that it is not saved).
- **Read-only**: in Safari or Firefox (no folder access), the app opens the folder through file
  selection, in read-only mode. All editing actions are disabled.

**Install as an app** (Chrome/Edge: "Install" icon in the address bar): works from
`http://localhost:8000` or from a published site. To publish it, enable *Settings → Pages → Source: GitHub Actions*
in the repository; the `.github/workflows/pages.yml` workflow runs the tests and publishes on every push to `main`.
The site lives at `https://<user>.github.io/<repository>/`. After the first visit it works offline
(`sw.js`), and the data stay in the folder you choose, never on the server.

**Start-up and updates.** The page asks for all its scripts at once, and after the first visit it starts from the
service worker's own copy of the app, without waiting for the network (about 0.2 s, online or offline). The app still
checks for a new version each time it is opened, when its window becomes visible again and every hour. When one is
published, the first opening still runs the version before; a moment later the page says *A new version of the app is ready*
with a **Reload** button (on the start screen, with no folder open, it simply reloads by itself).

The app is static and ships all its dependencies in the `vendor/` folder, so it behaves the same on macOS, Windows and Linux.
Updating on another machine: `git pull` (or, in the installed app, just reopen it while online and press **Reload** when it offers to).

## Files

```
<data folder>/
  users.toml                 people who can be assigned to activities (optional)
  settings.toml              holidays used to work out working days (optional)
  workflows/<id>.toml        deliverables and deadline of each activity, timers, name, notes, optional `path` (folder in the list)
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
deadline = { amount = 5, unit = "days", warn = 2 }   # 5 days after the instance starts; at risk 2 days before
assignees = ["ana-costa"]           # usual assignees: ids from users.toml
inputs = [
  { id = "in_cc0001", label = "ID card", required = false, uri = "https://example.com/templates/id.pdf" },
  { id = "DataObjectReference_Form", dataObject = true },   # comes from a Data Object in the diagram
]

[activities.Activity_Account]
name = "Create user account"
# 3 days after Activity_Docs is actually completed
deadline = { amount = 3, unit = "days", after = "Activity_Docs", basis = "actual", warn = 1 }

[activities.SubProcess_Setup]
name = "Set up workstation"
follow = true                       # sub-process: track the activities inside it

[activities.Activity_Ticket]        # a call activity
name = "Open the ticket"
calls = "itsm-ticket"               # id of the called workflow

[timers.Event_Reminder]             # id of a boundary timer event in the diagram
amount = 5
unit = "days"                       # due 5 days after its activity starts
[timers.Event_TwoThirds]
fraction = "2/3"                    # due at two thirds of its activity's deadline
```

`deadline` keys: `amount` (whole number), `unit` and `warn_unit` (`days`, `weeks` or `months`; `days` by default), `after` (an activity id;
or `$` followed by the variable of a date deliverable; omitted = instance start), `before` (`true` = the deadline is that long before the reference; omitted = after), `basis` (`planned` by default, or `actual`) and `warn` (lead time; omitted = no warning).
(Old files with a `rule` per activity are still read: `all` → all deliverables required; `none`/`any`/`min` → none.)

**Instance** (`instances/admissao/2026-12-01-joao-silva.toml`):

```toml
schema = 1
id = "2026-12-01-joao-silva"
workflow = "admissao"
title = "João Silva"
description = "Programador, equipa de Produto"  # optional short description
cancelled = false
# in an instance created or linked by a call activity:
# called_by = { workflow = "onboarding", instance = "…", activity = "Activity_Ticket" }

[gateways]
Gateway_Valid = "Flow_Sim"                      # chosen flow

[activities.Activity_Docs]
done = 2026-12-02T10:00:00Z                     # absent = not completed
assignees = ["rui-dias"]                        # only if changed here; absent = as in the workflow, [] = nobody
[activities.Activity_Docs.checks.in_cc0001]
checked = true
uri = "https://drive.example.com/joao/id.pdf"   # this instance's document
[[activities.Activity_Docs.journal]]            # the activity's journal, oldest first
id = "jmbx2k4w1z"                               # unique in the instance
at = 2026-12-01T17:20:00Z
by = "sofia-matos"                              # "Who am I?" at that moment; absent if nobody was chosen
by_name = "Sofia Matos"
text = "Asked for the signed form"              # one line, at most 300 characters
body = "By e-mail, answer due on Friday."       # optional notes, plain text

[activities.Activity_Ticket]                    # a call activity
called = { workflow = "itsm-ticket", instance = "2026-12-02-new-account" }
called_past = [{ workflow = "itsm-ticket", instance = "2026-12-01-new-account" }]   # earlier passes of a loop

[[passes]]                                      # one per loop taken: what it reopened, as it was
at = 2026-12-05T10:00:00Z                       # when the loop was taken
gateway = "Gateway_Valid"
flow = "Flow_Nao"
[passes.activities.Activity_Docs]
started = 2026-12-01T09:00:00Z
done = 2026-12-04T17:00:00Z
[passes.gateways.Gateway_Other]                 # decisions inside the loop; [passes.boundaries] has the fired events
flow = "Flow_Sim"
at = 2026-12-04T18:00:00Z

[[log]]                                         # history, always at the end
at = 2026-12-02T10:00:00Z
event = "complete"
element = "Activity_Docs"
```

**Users** (`users.toml`):

```toml
schema = 1

[[users]]
id = "ana-costa"                                # used in `assignees`; never changes
name = "Ana Costa"

[[departments]]
id = "financeira"                               # used in `departments` of a workflow activity
name = "Financeira"
members = ["ana-costa"]
```

## Links to documents

A document link accepts `http(s)://` addresses, `mailto:` and relative paths. Clicking a link opens a **preview** inside the app
(images, PDF, video, audio, Markdown, CSV, JSON and text, plus Google Docs/Drive and YouTube embeds), with a button to open it in a new tab.

For a file on your own computer, enter a
`file:///` address, for example `file:///home/user/Documents/Project/report.pdf` (on Windows, `file:///C:/Documents/report.pdf`;
spaces may be written as `%20` or left as they are). Browsers do not open `file:` links from a web page, so the app shows the
path as text with a **Copy path** button, to paste into your file manager or a viewer. Paths are specific to each computer: for
a document that others must open too, use a shared `https://` link.

**Documents folder (Chrome, Edge).** To open a local file with one click, choose a **Documents folder…** in the header (read-only
access, asked once; the browser may ask again after a restart) and write the link relative to it, for example
`docs:reports/2026/summary.pdf`. The file opens in a new tab. Only files inside that folder can be reached (`..` is refused), and
HTML, SVG and script files open as plain text. The same `docs:` link works for anyone who chooses a folder with the same
structure. The folder choice is stored in this browser only.

## Activity journal and ContractMgr

Each activity card has its **journal**: what happened, when, who wrote it and optional notes. **Add journal entry…** records a new one: date (now, unless you change it; the time is optional),
who did it (you by default; any name can be typed), what happened and the notes. **Edit** on an entry changes any of these.
The entries are listed in a section of the card, collapsed until you open it, newest first. They are
kept in the instance file and never change its state. They survive reopening and rework, and clearing orphans keeps them.

In an activity that a loop reopened, the entries are separated **by pass**, and **Earlier passes** shows those of each saved pass next to its dates.
The pass is not stored: it is the one that was running on the date of the entry, so changing the date can move the entry to another pass (the
dialog says to which), and so can correcting the date of the rework. An entry without a time, on the day of the rework, belongs to the pass that the rework closed.
Passes are not part of what is agreed with ContractMgr: in the journal of a tender the entries are simply in order of date.

**ContractMgr (Chrome, Edge).** ContractMgr keeps tenders in a data folder of its own, and a tender can name
the instance that runs its procedure (its *Sync with WABS*). Choose that folder with **ContractMgr folder…** in the header, or in the journal section itself.
Each entry then says where it stands: *not synced yet*, *in the journal of* a tender (shown as it reads there), or *imported; no longer in the journal*.
An imported entry can no longer be edited or deleted here.

Each application writes only in its own folder: this one only **reads** the ContractMgr folder, and the entries reach the tender when ContractMgr
imports them in its sync (this needs a version of ContractMgr that imports them; until then they stay *not synced yet*). What the two agree on:

| Where | What | Written by |
|---|---|---|
| `instances/…/<instance>.toml` | `[[activities.<element>.journal]]`: `id` (lower-case letters, digits and hyphens, at most 40), `at`, `at_day_only` (no time was given), `by`, `by_name`, `text`, `body` | this application |
| `tenders/<id>.toml` | `sync = true`, `sync_workflow` and `sync_instance`: the instance the tender is linked to | ContractMgr |
| `tenders/<id>.toml` | `source = "wabs:<workflow>/<instance>/<element>/<entry id>"` in a `[[journal]]` entry: where it came from | ContractMgr |
| `tenders/<id>.toml` | `"journal.<entry id>" = "<element>"` in `[synced]`: already imported, even if deleted from the journal since | ContractMgr |

An imported entry has the day of `at` as `date`, `text` as `description`, `by_name` as `author_name`, and `body` as paragraphs of escaped text.

## Organising instances in folders

Instances can be arranged in a hierarchy of **any structure and depth**, such as `2026/Subject`, `Subject/2026` or
`Client/2026/Subject`. The hierarchy is simply the sub-folders under `instances/<workflow>/`: choose the folder when creating
an instance (levels separated by `/`; existing folders are suggested), move it later with **Move…** on the instance page, or move
the `.toml` file by hand. Instance ids stay unique within a workflow, regardless of folder.

In the instance tables, a **Folder** column and the "Group by folders" option show the hierarchy, and the list can be sorted by
**several criteria** at once: click a header to sort by it, Shift+click to add a further criterion (click again to reverse it, a
third time to remove it), or use the "Sort by" bar to add, reverse and remove criteria. Empty values always come last.

Two files with the same id in different folders cannot coexist: the first one found is used and the other is listed as an error until you rename or delete it.

## Supported BPMN

Tasks of any type, sub-processes and transactions, start/end and intermediate events, exclusive gateways (manual decision),
parallel gateways (fork and join), call activities (linked to another workflow) and Data Objects as deliverables. Pools and lanes are visual only.

A sub-process counts as a single activity unless you choose to follow the activities inside it (see *A short tour*). Ad hoc
sub-processes and event sub-processes are always a single activity.

**Call activities.** In the editor, select a call activity and choose the **Called workflow** (`calls = "…"` in the `.toml`). Each call is
a real instance of that workflow, with its own deliverables, dates, assignees and history, listed under it.

- On the card of the active call activity, **Create called instance** (same folder as the caller) or **Link existing…**.
- The call activity **completes by itself** when the called instance finishes, with that date (never before its own start). It has no
  deliverables or **Complete** button of its own; its deadline, assignees and boundary events still apply, and so do **Force…** and **Skip…**.
- To reopen it, reopen something in the called instance, or **Unlink** it. A cancelled or missing called instance leaves the activity active.
- When a loop reopens the call activity, the earlier instance is kept as a previous pass and a new one is needed.
- **Tasks** shows the tasks of the running called instance, not the call activity.
- **Open the called instance** on the card takes you there, and the button at the top of the called instance takes you back.
- The caller's **Activities**, **Delivered items**, **Timeline**, **Notes** and **History** also show those of the linked instance (and of the
  ones it calls), marked with ↳ and read-only. Earlier passes of a loop are not included.
- Not available: passing values between the two instances (e.g. into formulas), several instances per call. The `calledElement`
  of the diagram is not used, and saving the called workflow does not report its effect on the callers.
- A call activity with no called workflow is an ordinary task.

**Loops.** Draw a loop with a flow that goes back from an exclusive gateway. Choosing it reopens the activities in the loop:
their ticks, values and links are kept, the decisions inside the loop are erased and each activity has to be completed again.
There is no limit of passes. Deadlines are recalculated, not restarted.

Each time a loop is taken, the pass is **saved as it was** (`[[passes]]` in the `.toml`): the dates of the activities, decisions and boundary
events that the loop reopens, with the corrections made until then. **Replay** and the **Timeline** read these records, not the history, so
**Reopen**, **Change decision** and date edits are corrections that add nothing to the path. Under **Earlier passes** every date of a saved
pass can be edited, including that of the decision that closed it (a warning shows if it is later than the next pass, which would make the replay jump forward and back); a start cannot be after its completion, nor anything in a pass after the rework that closed it. Deliverable ticks and
values are not saved per pass; journal entries are shown in the pass of their date.
The activity card, the **Activities** list and the **Timeline** write the dates of each saved pass of an activity. Loops taken before passes were saved have no record: the timeline still shows their periods, the replay does not repeat them.

**Dates out of order.** When dates are rewritten afterwards, one that was left behind makes the replay jump forward and back. The instance then
lists each pair under **Dates out of order**: an element whose date is later than that of one that follows it in the flow, with **Edit date** on both.
Parallel branches are not compared with each other.

**Not supported** (the app warns you):

- inclusive, event-based and complex gateways (treated as exclusive);
- loop and multi-instance markers on an activity (it counts as a single execution);
- timers that fire on their own: a boundary timer (e.g. "1/3 deadline") has a due date and highlights the activity once it
  passes, but you trigger it by hand on the activity card;
- timer durations other than whole days, weeks or months (e.g. `PT48H`).

Data outputs are ignored.

## Limitations

- Comments written by hand in the `.toml` files do not survive a rewrite by the app.
- A `notes` value written as a plain string loses a trailing line break when rewritten.
- Dates are normalised to UTC without milliseconds.
- If a file was changed outside the app, saving asks you to choose between reloading and overwriting.
- Deliverables belonging only to one instance (outside the workflow) and several simultaneous users are not supported.
- There is no login or access control: "Who am I?" only filters, and the history does not record who did each action.
- Deadlines count calendar days: there are working days and holidays only apply through `diautil` in formulas, and no notifications. Colours update when a page is drawn.
- A deadline or timer value that cannot be read from a hand-edited `.toml` (e.g. a negative amount) is ignored, and disappears when the workflow is next saved.

## Security notes

The page has a Content-Security-Policy (no inline scripts, no `eval`). Document links accept only `http(s)`, `mailto` and relative
URIs. Previewing a document from another server asks for confirmation first (it reveals your IP to that server), loads it in a
sandboxed frame, and can remember the server in this browser.

## Versioning

The app follows [Semantic Versioning](https://semver.org/) (`MAJOR.MINOR.PATCH`):

- **MAJOR**: a change that breaks existing data folders (e.g. a new `schema` that older files cannot be read with) or removes a feature;
- **MINOR**: new backwards-compatible features;
- **PATCH**: bug fixes, security fixes and documentation.

The version is shown in the header, next to the icon. It lives in `app/js/version.js` and must equal `version` in `package.json`
(a test enforces this). To release: bump both (`npm run bump -- patch|minor|major`, which also writes the new fingerprint, below), run `npm test`, commit, and tag it (`git tag vX.Y.Z && git push --tags`).

## Development

No build: HTML, CSS and JavaScript in classic scripts (works on `file://`). The logic (formats,
graph, engine) lives in pure modules that run in the browser and in Node.

```
app/js/      util, toml-io, formula, model, bpmn-graph, engine, storage, repo, main, i18n, ui/*
app/css/     app.css
vendor/      bpmn-js 18.33.1 and smol-toml 1.9.1 (pinned versions, copied into the project)
exemplo/     sample data; app/js/exemplo.js is generated from it
tests/       tests
tools/       gen-exemplo.js, bump.js, stamp.js
```

**Fingerprint.** `sw.js` lists every file of the page (`FILES`) and carries a fingerprint of their content (`BUILD`, also in
`app/js/build.js`); that fingerprint names the service worker's cache and is how an installed app learns of a new version.
So, after changing any file of the app (`index.html`, `app/`, `vendor/`, `assets/`, the manifest), run

```
npm run stamp                    # writes the new fingerprint into sw.js and app/js/build.js
```

A test fails while the fingerprint is stale, so a stale one is never published. A new script, stylesheet or image of the page
is added to `index.html` **and** to `FILES` in `sw.js` (a test checks both). While developing on `http://localhost:8000` the
page runs the worker's copy: after an edit, either `npm run stamp` and reload (then **Reload** in the notice), or reload
bypassing the worker (Shift-reload; in DevTools, *Application → Service workers → Bypass for network*). Opened by double click
(`file://`) there is no worker and the page always runs the files on disk.

**Tests**

```
npm test                         # formats, model, engine, repository and translations (no dependencies)
```

and open `http://localhost:8000/tests/graph.html` (static server) for the BPMN reading test,
which needs `DOMParser`.

**Translations.** The source language is Portuguese: each text is written as `t('…')` and translated to English, French and German in
`app/js/i18n/*.js`. A test fails if a text has no translation or a translation is no longer used.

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

**Contributing.** Issues and pull requests are welcome. Please run `npm test` before submitting, and report suspected
vulnerabilities privately (see *NIS2 → Vulnerability disclosure*).

---

The remaining sections describe how the software relates to EU regulation (AI Act, GDPR, NIS2, Cyber Resilience Act) and which licences apply.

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

**Where personal data may appear.** The list of users (`users.toml`) and the activities assigned to them, instance titles and ids (e.g. a person's name, as in the example
`2026-12-01-joao-silva`), notes, journal entries and the names of their authors, links to documents, justifications for forcing/skipping an activity, the
history (`[[log]]`) and folder names. The example data in `exemplo/` is fictitious.

**Where it is stored.**

| Data | Location | Purpose / retention |
|---|---|---|
| Workflows, instances and users (`.toml`, `.bpmn`) | The data folder you choose, on your device or sync service (OneDrive, Dropbox, git…) | Kept until you delete the files |
| Reference to the chosen folder (IndexedDB `wf-app`) | This browser only | Lets the app reopen the folder; removed by clearing site data |
| Language preference (`wf.lang`) and trusted preview servers (`localStorage`) | This browser only | Strictly functional, no identifier; removed by clearing site data |
| Who you are, for the task filter (`wabs.user`, `localStorage`) | This browser only | Identifier of the person chosen in the header; removed by choosing "Who am I?" or clearing site data |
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
| Security updates | Delivered by `git pull`, or by the service worker: an installed app reopened online is told that a new version is ready and offers to reload. |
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
