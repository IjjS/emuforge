Issue-Id: 763
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws-area.list-tests|cloudscape-internal-class
Issue-Check-Ids:
Issue-Commit: 76c0d6b1ac1d2c6fb755461d9564969f9899e9a0

# Stop asserting Cloudscape's internal sticky class names in the list tests

> Identified against commit `76c0d6b1ac1d2c6fb755461d9564969f9899e9a0`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
Two unit tests of the AWS area's lists assert that a column header's `className` matches `sticky-cell`, a class name of Cloudscape's internals. The name is no part of Cloudscape's public API or of its test utilities, so an upgrade of the library can rename it and fail both tests with no change in what the user sees; and each test replaces `getBoundingClientRect` for every element to make jsdom lay the table out, so it tests the library's sticky column, not the page. Found by the implementation review of issue 74 (`review-impl-r1.md`, P2); not fixed there because the SQS test on `main` asserts the same names and the two are corrected together.

## Evidence
At `76c0d6b1`:

- `studio/src/providers/aws/area/services/ecr/pages/repositories-page.test.tsx` 135 to 157: `expect(required(nameHeader).getElement().className).toMatch(/sticky-cell-last-inline-start/)`
- `studio/src/providers/aws/area/services/sqs/pages/queue-list-page.test.tsx` 679, 680: `expect(headers[0]).toMatch(/sticky-cell/)`

`grep -rn 'sticky-cell' studio/src` lists both and nothing else.

## Steps to Reproduce
1. `grep -rn 'sticky-cell' studio/src`
2. Two test files answer.

## Expected
- No unit test of Studio asserts a class name of Cloudscape's internals: `grep -rn 'sticky-cell' studio/src` finds nothing.
- What the two lists ask of their first column is still held by a test, on what the page itself passes to the table or on what the built screen shows.

## Out of scope
The lists themselves. Any other test.
