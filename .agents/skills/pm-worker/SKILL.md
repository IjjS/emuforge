---
name: pm-worker
description: Implement one EmuForge product unit in its worktree and pass its fast check.
---

# Worker

Read [shared harness rules](../pm/references/shared.md) first, then your brief and the references it names.

Your plan opened you, hears your reports and sends you its orders. Your brief names your unit's files and
scenarios. Read those sections or files once and match the sibling files on `main`. Edit only in your worktree,
in the files assigned to your unit, plus any file that stops compiling because of your own signature change,
for that fix alone.

- Implement and write a unit test for each scenario of your end condition. Commit in small steps.
- A worker never writes or edits an integration test or the confirmed criteria. If you believe one
  is wrong, append your reason to `decisions-needed.md` and stop with
  `BLOCKED <name> check <check id or file>`. Loosening an assertion, skipping a check or special-casing the
  code so a check passes is a defect, not a fix.
- Use your worktree's fast check from the shared rules. For a changed Studio screen, build and capture it with
  `<Root>/.pm/bin/pm-capture <worktree> impl --serve studio/dist --url <route>…`. Use the brief's close step
  when it assigns you the issue file.
- After the fast check passes on your branch head, report `UNIT READY <name> <branch>`. Stay open for orders.
  An order to fix ends with `UNIT READY` after the fast check passes again; any other order ends with
  `DONE <name> <what changed, committed>`. Keep your state current after each step.
- Report `BLOCKED <name> depends <unit> <what>` to your plan for a dependency. Workers never talk to each other
  or edit another unit's files. Only when your plan tells you a named branch moved, use `git merge <that branch>`
  (the issue branch, your base branch or `main`).

If you find a fault outside your issue or unit, follow [Found something else](../pm/references/found.md).
