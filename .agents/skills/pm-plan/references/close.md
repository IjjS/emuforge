# Close the issue

## What becomes its own issue

You decide first, by a finding's size and whether it is the issue's own. A P3 of the critique, a P2 or P3 of the
review, and a fault outside the issue, may become an issue of its own: file it with
`pm-issue new --source plan --severity <S> … --in emuforge-<id>` and `pm-issue commit --in emuforge-<id>`, with the
severity you give it; it reaches `main` with the issue. Such a P2 or P3 you neither fix nor file is recorded under
`## Review decisions` with one reason. A small fault inside the issue is fixed in it. A P0, P1 or P2 of the critique
is always fixed in the issue, never filed, but for a P2 the `pm` let stand ([Critique](critique.md)). The `pm` reviews the severity of each issue you filed at the close and may
change it.

## Close

The issue file must already be closed on `feat/<id>` before the [whole check](whole-check.md), including
when the issue has no units. `pm-merge` checks the issue branch's committed file.

Write `.pm/issue-<id>/report.md`:

- the tasks built;
- the scenarios, which became integration tests, which were left out and why;
- the record `feat/<id>` passed on, with its path;
- the review rounds and the reason for any omitted stage, including the absence of product changes when
  only the tests review was required;
- the critique's findings: the P0, P1 and P2 fixed, each P2 the `pm` let stand with its decision, and the P3 with
  what became of each;
- every issue you filed, with the severity you gave it and one line of reason;
- what was not done.

The `pm` reviews those severities and may change them. Close your workers and `crit` (`pm-pane close <name>`);
no rev is open by then, each was closed after its round. Then
`pm-report "ISSUE READY i<id>-plan feat/<id> report=.pm/issue-<id>/report.md [filed #<n> …]"`, print the same
line and stop. The `pm` merges `feat/<id>` into `main` and then closes you.

`pm-merge` takes `feat/<id>` into `main` on the whole check's record when git merges it with no conflict, however
far `main` moved since. On a conflict, use `pm-merge <id> --take-main` to identify the paths. For a unit's paths,
have the owner merge `main` into its branch, resolve the conflict, pass its fast check and merge into the issue
branch. For conflicting integration paths you own, save the issue's changes to those paths, commit their
versions from `main`, take main with `--take-main` and reapply the changes on the updated base. Clear any affected
screen critique and renew each review whose submitted changes moved. For a changed integration submission, run
its affected IDs before the new review round. Run the whole check on the new head and send `ISSUE READY` again.
