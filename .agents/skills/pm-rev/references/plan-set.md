# Plan set checklist

- **plan-set**: each document by its own checklist below, and the submitted files together. Read the indexes and each listed file. Each unit of the
  breakdown is one the design names, with the same owned files. Every criteria line is assigned in the
  breakdown. The criteria follow from the requirement.
  - **design** (engine side): the request path and error mapping are complete; every touched row of
    `security-review.md` says how it is kept; nothing makes the engine interpret a service's body without a
    recorded decision; units and owned files do not overlap.
  - **design** (studio side): every task the requirement builds has its flow and the API call behind each action;
    the console captures named are read for UX only and nothing of them is copied; a part shared with another
    service is lifted into the area only when a second service needs it; units and owned files do not overlap; the
    result of a change is shown from a component that stays mounted while the reads the change starts answer, not
    from one the page can unmount (a dialog the page drops on "not found").
  - **test-criteria**: the module's `references/test-criteria.md` form; each line is observable and maps to one
    test; every coverage axis is checked or marked `(Not Scope)`; success and failure are paired; each case sits at
    the lowest level that can prove it; a studio screen that reads again after a change has the unit case of those
    reads answering in another order (`studio/references/test-criteria.md`); a studio scenario has the kind that
    file gives it: a browser scenario is a core one or holds a reading inside a component or a page, every request
    function the issue's screens call has a request scenario for each shape of input they give it, and everything
    else is a unit scenario; an issue that moves a service's checks lists every reading its search gave, each held
    or with the reason it is not; no scenario holds the emulator's own limits, messages, codes or formats word for
    word, or takes elapsed time as its passing condition; an engine case waits for what it asserts
    (`engine/references/test-criteria.md`). A tests-stage omission has a reason consistent with the
    confirmed scenarios.
  - **breakdown**: every criteria line belongs to exactly one unit or to the plan's integration tests; each unit is
    `e<n>` or `s<n>`, never both sides; owned files do not overlap between parallel units; the order leaves the
    collecting branch green when it merges into `main`; no unit is more than a day.
