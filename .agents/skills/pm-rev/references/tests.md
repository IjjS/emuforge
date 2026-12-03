# Tests checklist

- **tests**: read only the integration changes under `tests/integration/` against the merge base with main.
  Read the `test-criteria.md` index and every file it lists, the focused run record and any referenced omission reasons as evidence. A runnable
  affected ID has a passing result for the submitted tests. Each test maps to a confirmed scenario and each
  scenario is covered, by a check of its kind (a browser check or a request check), or has a reason recorded for
  its omission. No check holds the emulator's own limits, messages, codes or formats word for word; none takes
  elapsed time as its passing condition. Check the tests, support and manifest rows
  against `tests/integration/AGENTS.md`, including isolation, cleanup, condition waits, loopback and Studio
  selectors and settled assertions. Keep product code, unit tests and implementation review files outside this
  round.
