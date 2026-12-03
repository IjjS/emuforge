# Studio test criteria

The scenarios that show a studio issue works, written by the plan from the requirement and the design, before any
code. Read this at the `Test Criteria` stage of `references/workflow.md`. Every line becomes an automated test of
its kind (below), or is left out with its reason; nobody walks this list by hand.

## Three kinds of scenario

- **Integration**, a browser check (Playwright with a browser, in `/tests/integration/studio`, written by the plan
  after the build): a core scenario of one task, through the built app, against the real engine and a real
  emulator. The core scenarios are, per service, that listing, creating, changing and deleting are reflected in the
  emulator; and the safety checks. A service issue writes at most those of its service, and beyond them only a
  browser check that holds a reading inside a component or a page (Readings, below); the safety, keyboard and frame
  checks of no service stay as they are.
- **Request**, a request check (a `*.requests.spec.ts` in `/tests/integration/studio`, written by the plan after
  the build): one request function of a service, with one shape of input its screens give it, called from
  `studio/src` outside a browser, through a real engine, against a real emulator. It shows whether Studio's
  request holds against the emulator and whether Studio reads the answer as the screens need it. Every request
  function of a service has its request scenarios, one for each shape of input its screens give it; a shape no
  screen gives is none.
- **Unit** (Vitest, in `studio/`, written by the unit's worker): everything else. Logic and single components, such
  as mapping an SDK result, formatting, validation, building a query key, a component in each of its states; and
  refusals shown as they came, empty states, states in between, edge values, routing, keyboard handling, what a
  form says and checks. A unit test of a page holds the inputs the page gives each request function, so that a
  request check's inputs are the screen's. Grouped per unit: they are the end condition its brief carries.

Put a scenario at the lowest level that can prove it. A service whose checks no issue has moved to these kinds yet
keeps its browser checks until its own issue moves it: that issue sorts them into the three kinds by this rule and
removes the browser checks outside it, each with its reason.

## Form

Use `test-criteria.md` as the index for shared material and links to the criteria files. Put unit scenarios
in `test-criteria/<unit>.md` and integration scenarios in `test-criteria/<service>.md`, or
`test-criteria/integration.md` for scenarios of no service. Rev reads the index and each file it lists.
A worker's brief names only its unit's scenario file.

```
### Integration — <check id>            one browser check; the id is studio.<slug>
- Given <what the emulator holds, and where it came from>
  - [ ] <the developer does the task> → <what the screen shows> and <what the emulator holds afterwards>

### Request — <check id>                one request check; the id is studio.<service>-request-<slug> (`studio.request-<slug>` for a check of no service)
- Given <what the emulator holds, made directly>
  - [ ] <the request function>, with <the input a screen gives it> → <its result as the screens read it> and <what the emulator reports afterwards>

### Unit <unit> — <path under src>       one test file of that unit
- [ ] <input or action> → <observable result>
```

- A browser scenario is a developer doing a core task: "a bucket made with the AWS CLI is listed, and an object put
  into it from Studio is in the emulator", not "the table renders rows".
- Write what is visible on screen or what the emulator reports. No function names, no state names, no HTTP status
  codes; the one exception is the "not implemented" state, which the user does see. A request scenario names its
  request function, which is its subject, and the result as the screens read it; it names no HTTP status and no
  code of the emulator's.
- No scenario holds the emulator's own limits, messages, codes or formats word for word: where an expected value is
  the emulator's, the check reads it from the emulator in the run and compares. No scenario takes elapsed time as
  its passing condition: it waits for the outcome of a request or for a state the emulator reports, and a time
  bound only keeps it from waiting for ever.
- A scenario that creates, changes or deletes something ends by asking the emulator directly, not only by reading
  the screen back.
- Pair a task's success with the failure the emulator can give it: a request scenario where Studio's code reads
  the failure (Readings, below), a unit scenario where the screen shows it as it came.
- A scenario reads Studio's English text and runs with an English browser unless it is about a language; one that is
  sets the language as a user's browser does and reads that language's text from its catalogue.
- For a `bug`, append `(regression)` to the scenario that reproduces the reported defect.

Good: `- [ ] Create a bucket with a name the emulator refuses → the form says why and no bucket exists in the emulator`
Bad: `- [ ] validateBucketName rejects an empty string` — implementation, not observable.
Bad: `- [ ] Bucket creation works` — not a checkable condition.

## What to consider

For each task the issue builds, account for these; each is a scenario or a line saying why it is not one:

- the task done end to end, from the state a developer would have;
- data made outside Studio (the AWS CLI, an IaC tool) shown, and what Studio did seen from outside;
- the failure the emulator can give: a name it refuses, a resource that is gone, an operation it answers 501;
- every request function the task calls, with each shape of input its screens give it, and every reading of the
  answer (Readings, below);
- the emulator restarted while a page is open: Studio reconnects and shows the empty account, not stale data. This
  and every other environment case (the emulator or the engine stopped, restarted, not there, not reachable, or
  late) is written for the tier `full` and never for the push run or a whole check (`tests/integration/AGENTS.md`,
  Full tier);
- a screen that reads again after a change (a delete, a create or a save that starts reads of the page or its
  lists): a unit case in which those reads answer in another order than the one the mock gives by default, for
  whatever the change shows afterwards (a result, a hand-over to another page). Mocked reads answer in one order,
  and the order of the real ones is the machine's: a result shown from a dialog the page unmounts when one read
  answers "not found" first is lost (issue 551, IAM).

Good: `- [ ] Delete a policy and the read of the policy answers before the read of its document → the policy list says "Policy {name} deleted."`

A unit test finds what is inside a Cloudscape component (an option, a table's rows and cells, a header's heading
text and counter, a flash, a modal, a form field's error) with Cloudscape's test utils,
`@cloudscape-design/components/test-utils/dom`, and chooses an option by its value, as an integration check does
(`/tests/integration/AGENTS.md`, Studio checks: what they find and when they assert).

Keyboard and safety are not scenarios of a screen. They are checked once, for the app and for the area, by checks of
no service (keyboard reaches every action of the frame and the area's frame; no request leaves for anything but the
engine and Studio's own origin; nothing but the language choice is stored); a service issue adds none of its own.
How a screen looks at a width, in a theme or in a language is the critique's (`critique.md`), not a scenario.

## Readings

A place where a service's code reads an answer of the emulator's to decide what a screen shows is held against a
real answer. A reading is a line, in the service's folder, that compares a value of an answer or of a failure with
a constant or a pattern of Studio's, looks one up in a table or a list of Studio's, or compares one with what a
developer typed; a test of whether a value is there is none. The requirement of an issue that moves a service's
checks lists every reading, found by searching the service's folder (test files left out) for every comparison,
test of text and lookup in a table or a list, and comes with every line the search gave and what it is. Each
reading is held:

- by a request check, when it is in a request function or is an exported predicate of a request module the check
  can apply to a real answer; the check asserts Studio's result and holds no value of the emulator's;
- by a browser check, beyond the core scenarios, only while the reading is inside a component or a page;
- or by nothing, with the reason the requirement gives.

## Left out

The plan may leave a browser or request scenario out when the issue is too slight or the test would cost more than
it shows. It says so here, with the reason, when it can tell before the build, and in its `report.md` at the end.
When it cannot tell, it asks the `pm` ([Integration tests](../../.agents/skills/pm-plan/references/integration-tests.md)).
When the issue will make no integration changes, use the [omission line](../../.agents/skills/pm-plan/references/integration-tests.md#omit-the-stage)
in the `test-criteria.md` index before the plan-set review.

## Scope

- Derive scenarios only from the confirmed requirement and design. A scenario that cannot be decided from them is a
  question for the `pm`, not a rule to invent.
- An operation the emulator answers with 501 is asserted as the "not implemented" state, never as working.
- No performance number unless the requirement set one.
- A test does not assert how many entries a list has when the list grows with the product (services, screens,
  catalogue messages); it asserts the property the number stood in for (each entry well formed, two lists equal, no
  entry twice by its key, the list not empty). A number that is the behaviour under test stays (a page of 25 items,
  the 50-tag limit).
