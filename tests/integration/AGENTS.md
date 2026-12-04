# tests/integration

What holds for every integration check. The root `AGENTS.md` applies first. Which checks belong to a service, and
the manifest's two files and fields, are in `references/services-and-manifest.md`.

These checks are the project's ground truth. They run against a real aws-emulator and decide whether an issue
is closed. The issue's `plan` writes them after the implementation review, from the scenarios of
the files listed by the `test-criteria.md` index confirmed before the build. The worker whose code they test never writes or changes them.

```
tests/integration/
  engine/          Rust: engine, CLI, IAM and Verify checks
  studio/          Playwright: browser checks (flows through the built Studio) and request checks
                   (`*.requests.spec.ts`: Studio's request functions, no browser)
    support/               shared support of the Studio checks
    services/<service>/    one service's support, seed script and manifest.jsonl
  manifest.jsonl   one row per check of no service
  references/      services-and-manifest.md: a service's checks, the manifest's files and fields
```

## Who edits

- The `plan` writes an issue's checks, their helper code and their manifest rows, in the issue's worktree on its
  issue branch. After the plan runs the affected checks, `rev` reviews the integration changes against the
  scenarios. An omitted scenario has a reason in the criteria or in the plan's `report.md`.
  See [the plan’s integration tests reference](../../.agents/skills/pm-plan/references/integration-tests.md) for the stage order and omissions.
- A check that does not do what its scenario says is fixed by the plan, with the reason under `## Plan decisions`.
  A scenario that is wrong, and any check once its issue is merged, is changed only on the `pm`'s decision, with the
  reason in the issue's `decisions.md`. A check is never fixed by loosening an assertion until it passes.
- A worker writes no integration check and edits no helper code here: shared helper code under `support/`, one
  service's helpers under `studio/services/<service>/`, are the plan's (`references/services-and-manifest.md`).

## A check

- Has an id `<module>.<slug>`: `engine.relay-s3-put-object-streams-body`, `studio.s3-create-bucket-appears-in-list`.
- Tests one behavior and says in its name what that is.
- Asserts what a caller observes and, where state changed, what the emulator reports afterwards.
- Leaves nothing behind: it registers cleanup for everything it creates.
- Never depends on another check having run, or on run order.
- Has no sleep. It waits on a condition with a bound. No check takes elapsed time as its passing condition: it waits
  for the outcome of a request or a state the emulator reports, and a bound only keeps it from waiting for ever.
- Holds none of the emulator's own limits, messages, codes or formats word for word: where an expected value is the
  emulator's, the check reads it from the emulator in the run and compares.
- Is of one kind, read from its manifest row: an **engine** check (module `engine`); a **request** check (module
  `studio`, labelled `request`, Request checks below); a **browser** check (every other row). A Studio scenario
  becomes a browser check only when it is a core scenario of its service (listing, creating, changing and deleting
  reflected in the emulator; the safety checks) or holds a reading of the emulator's answer made inside a component
  or a page; which scenario is of which kind is `studio/references/test-criteria.md`'s to say. The safety, keyboard
  and frame checks of no service stay browser checks.
- A test does not assert how many entries a list has when the list grows with the product (services, manifest rows);
  it asserts the property the number stood in for (each entry well formed, two lists equal, no entry twice by its
  key, the list not empty). A number that is the behaviour under test stays (a page of `MaxItems` 10).

## Studio checks and language

- The Studio flow checks run with an English browser: `locale: 'en-US'` in `studio/playwright.config.ts` and in
  every browser context the support code opens for a check that is not about a language, so no check depends on
  the machine's language. `studio.checks-browser-language-is-english` guards it.
- A check reads Studio's English text unless it is about a language. A check about a language sets it itself, with
  its context's `locale` or a storage state that holds `emuforge.studio.language` for Studio's origin, never with a
  change of Studio's code or catalogues.
- A check that reads another language's text reads it from Studio's catalogue files (`studio/src/i18n/messages/`)
  at run time and matches by value; it holds no copy of a translation and names no message key.

## Studio checks: what they find and when they assert

A check passes or fails by what the product does, on a fast and on a slow machine. What a Cloudscape component
draws inside itself, and when, is Cloudscape's: a `Header` writes its counter into the `h1` once the list is read,
a highlighted option holds its label twice (issue 551). A check that matches those strings fails by timing.

- **Inside a Cloudscape component** (a select's, multiselect's or autosuggest's options, a table's rows, cells and
  loading text, a header's heading text and counter, a flash, a modal, a form field's error) an element is found
  with Cloudscape's test selectors, `@cloudscape-design/components/test-utils/selectors`
  (`createWrapper().findTable().findRows()`, `findHeader().findHeadingText()`, `findFlashbar().findItemsByType()`,
  `findFormField().findError()`, `findModal()`), made a locator with `toSelector()`. A check adds no string
  condition of its own to find it.
- **An option** is chosen by its value, `findDropdown().findOptionByValue(<value>)`, never by its text. When the
  scenario's line asserts the label, the check asserts it on the option it found by value.
- **Elsewhere** an element is found by role and accessible name, `getByRole(<role>, { name })`. `exact: true` and a
  whole-text pattern (`^…$`) are used only when that string is what the scenario's line asserts.
- **The settled screen.** An assertion is made on the screen once it has settled: the loading text gone, the list
  or value the line is about shown. A state in between (loading, a transition, a spinner, a button disabled while a
  request is out) is asserted only when the scenario's line is about it.
- **Going on.** What lets the next action go ahead is something shown on the screen (a row, a value, the dialog
  closed, the button enabled), never a time. A bound is how long the check waits for that, never a wait itself.
- Selectors shared by a service's checks live in its support file, those of every check in `support/`
  (`references/services-and-manifest.md`); a check does not build its own copy.

## Request checks

A request check calls Studio's own request functions, loaded from the checkout's `studio/src` as they are on disk,
through an engine of its own, against the run's emulator, with no browser and no Studio server. It shows whether the
request Studio sends holds against the emulator and whether Studio reads the answer as its screens need it. It shows
nothing of what a browser does with a request (CORS, the cache, the headers a browser adds or forbids), of the
hooks and pages above the request functions, or of the built bundle: those stay with the browser checks and
Studio's unit tests.

- It is one `test()` titled with its id, `studio.<service>-request-<slug>` (`studio.request-<slug>` for a check of
  no service), in a `<name>.requests.spec.ts` file directly under `studio/`, and its row is labelled `request`.
  `run` refuses a manifest in which the label and the file's name disagree.
- It takes `test` from `studio/support/request-check.ts`, whose `studio` fixture gives the check's engine
  (`endpoint`), `load(<path under studio/src>)`, a `signal` and the `requests` Studio's code sent. Each check has an
  engine on a port of its own, that no earlier engine of the process had: Studio keeps its session and clients per
  endpoint for the life of the process. It never imports a module of `studio/src` statically.
- It calls a request function with an input of a shape the service's screens give it, asserts the result as the
  screens read it, or the failure, and asks the emulator directly what it holds after a change. One check is one
  request scenario in the criteria files; every shape of input a screen gives a request function is covered by a
  check, and a shape no screen gives by none.
- Every rule of A check and of Isolation holds for it: a prefix of its own, cleanup of all it made, no value of the
  emulator's written in it, no wait but for an outcome.
- The request checks run in a stage of their own, between the engine checks and the browser checks (`README.md`,
  Request stage). `pm-check --checks <id>` runs one alone.

A service whose checks no issue has moved to these kinds yet keeps its browser checks until its own issue moves
it: that issue writes the service's request checks and removes the browser checks outside the core scenarios, each
with its reason.

## Isolation

The emulator has no reset and keeps everything in memory, so isolation is the check's job.

- Every resource name carries a prefix unique to the check run.
- A check that changes something an account has only one of (account settings, a default resource) gets its
  own emulator on its own port and is labelled `own-emulator`.
- The emulator version is pinned for a run and recorded in the report. Releases arrive many times a day; a
  result without the version cannot be compared with another.

## On request

A check labelled `on-request` in the manifest is not part of a default run: `run` leaves it out and reports it
`not-run` with the reason `on request: not part of a default run; run it with --on-request`. `run --on-request` and
`pm-check --on-request` run it with the others, and `pm-check --checks <id>` runs it alone. The label is given and
removed only by the `pm`, with the owner's word and the reason in the issue's `decisions.md`; a plan or a worker
never labels a check to shorten a run. A check an open issue lists in `Issue-Check-Ids` is not on request: the
plan of the issue that comes to list one takes the label off with its integration tests, and runs it with
`pm-check --checks` until then.

## Safety

- The only endpoints are the engine and the emulator on a loopback IP address. A check that would reach any
  other host is refused before it runs.
- Checks run without the AWS credentials, profiles and proxy settings of the environment.
- Signing uses the keys the emulator wrote for this run and nothing else.
- A request check runs Studio's code with the SDK's Node configuration, which would read the shared AWS files. `run`
  starts the request stage with `AWS_CONFIG_FILE` and `AWS_SHARED_CREDENTIALS_FILE` naming paths that do not exist,
  and the `studio` fixture refuses a process without them, with `AWS_PROFILE` set, or with either naming a file
  that exists or a path under a home directory. `studio.request-reads-no-shared-aws-file` guards it.

## Full tier

A check labelled `full` in the manifest is an auxiliary check, slow and not critical: a language's layout and
words, the brand's layout, a screen's keyboard and layout, a screen's stop, restart and engine away. It runs only in
`.github/workflows/full.yml`, which the owner starts, and in a local run the owner asks for: `run --full`,
`pm-check --full`, or `pm-check --checks` naming it. Every other run leaves it out and reports it `not-run` with the
reason `full: runs only in the full run; run it with --full`; no service, check file or changed path calls it, so
neither a push run of `main.yml` nor the whole check of an issue holds it. No agent runs the tier on its own: a
plan, a worker or the `pm` runs `--full` or `--checks` of a check of the tier only on the owner's word, and the
report of an issue need not name it. `report.json` holds `full_tier` `{of, left_out}`, and `run` and `pm-check`
print the count left out (`full tier <n> of <m> left out`). Apart from an environment case (below), the label is
given and removed only by the `pm`, with the owner's word and the reason in the issue's `decisions.md`; a plan or a
worker never labels a check to shorten a run. A row is never labelled both `full` and `on-request`: `run` refuses such a manifest before anything starts.

An environment case is of the tier full, always (owner, 2026-11-20, issue 569): a check whose scenario is the
emulator or the engine stopped, killed, restarted, not there, not reachable, or coming up late. The plan writes its
row labelled `full` from the start; such a case is never written for the push run of `main.yml` or the whole check
of an issue, and a new service's plan does not bring one back. A check whose task is the developer's own (testing a
connection, stopping the product) or whose property is safety stays out of the tier though it stops something.

## Verdicts

| Verdict | Meaning |
|---|---|
| `passed` | every assertion held |
| `failed` | an assertion did not hold, or the check timed out |
| `error` | anything else: the emulator would not start, a tool is missing |
| `not-run` | not executed: listed in the file given to `run --not-run` (`.github/not-run.json`), labelled `on-request` in a run without `--on-request`, labelled `full` in a run without `--full`, or a check of a service the run's changes do not touch (`run --services`, `references/services-and-manifest.md`); never counted as `passed` or `failed`. The list and the label are changed only on the `pm`'s decision, with the reason in the issue's `decisions.md` |

`error` is never counted as `failed` or `passed`; it is reported and the run is not used as evidence. A `not-run`
check says nothing about the behavior it covers.

A failing check that no open issue lists in `Issue-Check-Ids` becomes a new issue file. That is how gaps are
found; nobody decides by reading code that something is probably broken.
