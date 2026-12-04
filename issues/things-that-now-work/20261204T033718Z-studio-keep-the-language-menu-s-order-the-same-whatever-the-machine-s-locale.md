Issue-Id: 750
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|frame.language-menu|order-follows-the-machine-locale
Issue-Check-Ids: studio-unit:src/app/frame.test.tsx studio-unit:src/i18n/language-provider.test.tsx
Issue-Commit: 57e353a721746b167c3ead13dd9cf181cbd5eb08

# Keep the language menu's order the same whatever the machine's locale

> Identified against commit `57e353a721746b167c3ead13dd9cf181cbd5eb08`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Two unit tests of the frame fail in a whole check on this machine, and so every whole check that runs the Studio
suite here fails: `src/app/frame.test.tsx`, "the language control (R3)": "opened: a menu named "Language", "Browser
language" first, then the twelve own names in order, each with its lang" and "in the menu: ArrowDown on the last →
first, ArrowUp on the first → last, Home → first, End → last". The menu lists `日本語` and `한국어` before `Deutsch`,
where the test expects the own names in the order of its `OWN_NAMES_IN_ORDER`, `Deutsch` first.

The process the check runs in has `LANG=ko_KR.UTF-8` (the `hc` terminals of this machine do; `hc exec 'echo $LANG'`).
The same suite passed on GitHub Actions on Ubuntu (run 47012744390: the step `integration` failed, the unit step did
not). So the order the menu is built in follows the locale of the machine that runs it, where the requirement of
the control (R3) names one order. Whether the same holds in a browser set to Korean, so that a user sees another
order than the one written, is the first thing to find out: if it does, the fault is the product's and is fixed
there; if only the test's process differs, the test is made independent of the machine's locale. A check is not
made to pass by setting the locale in the harness.

## Evidence

- `.pm/run/main-check-20261204-1036-studio-unit.log`: `Test Files 1 failed | 733 passed (734)`, `Tests 2 failed |
  11360 passed (11362)`; `AssertionError: expected [ '日本語', '한국어', 'Deutsch', …(9) ] to deeply equal [ 'Deutsch',
  'English', …(10) ]` at `src/app/frame.test.tsx:794:55`, and `:859:36`.
- `hc exec 'echo "LANG=$LANG"'`: `LANG=ko_KR.UTF-8`.

## Steps to Reproduce

1. With `LANG=ko_KR.UTF-8`, in `studio/`: `pm-test run vitest -- bun run test:unit src/app/frame.test.tsx`.

## Expected

- The language menu lists the own names in the one order its requirement names, whatever the locale of the machine
  or the browser's language.
- The two tests pass with `LANG=ko_KR.UTF-8` and with `LANG=C`.

## Out of scope

- The open language menu's look above 480 wide (the issue of 2026-11-16 on that). The harness's environment.
