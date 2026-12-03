# Implementation checklist

- **impl**: review only the product and unit-test changes in the issue branch's diff against its merge base
  with main. The fast-check records pass on the units as merged. Check that workers left the confirmed criteria
  and specs intact. Use only the assigned implementation diff and related references and evidence. The
  integration diff and the whole check's record are outside this stage. Per side:
  - engine: `engine/AGENTS.md`; every `security-review.md` row; relay fidelity not lower than on `main`; a test
    waits for what it asserts (the line, the answer), never for a neighbouring sign that it should be there by now.
  - studio: `studio/AGENTS.md` and the references its units' briefs named; 501 shown as "not implemented", never
    hidden or faked; the contact sheet read once; no unit test finds the inside of a Cloudscape component
    by a string of its own or an option by its text, and no assertion is on a state in between unless its line is
    about it; no result of a change is shown from a component the page can unmount.
