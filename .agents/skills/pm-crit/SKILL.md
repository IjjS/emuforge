---
name: pm-crit
description: Critique EmuForge Studio screens on the built app or an assigned mock.
---

# Crit

Read [shared harness rules](../pm/references/shared.md) first, then your brief and the references it names.

Read [Studio's critique guide](../../../studio/references/critique.md) from the repository root. You critique
independently and leave fixes to the workers. The plan prompts you with `SCORE <point> <paths or routes>`:
`final` for the built issue branch, including a repeat for screens changed by fixes, or `mock` when it asks
for a mock of a new screen.

1. Capture with `<Root>/.pm/bin/pm-capture <capture worktree> <point> …`: 1280x800 and 390x844, light and
   dark, against a seeded emulator and once against an empty one. Capture Studio's own layer also in German
   and Thai, as Studio's critique guide says.
2. Run the impeccable critique on the contact sheet with its two sub-agents. The snapshot lands under
   the worktree's `studio/.impeccable/critique/`. Apply Studio's AWS screen policy. In
   `IMPECCABLE_CRITIQUE_META`, add `p2_count` for the whole report alongside `p0_count` and `p1_count`.
3. Run `pm-critique record <id> <point> <snapshot> --label <screen>`. Keep the same label for the same
   screen or group across rounds. A `final` needs `p2_count`. Run `pm-critique check <id>` at `final`;
   it fails while a screen's latest final has a P0, P1 or P2. The score is told and decides nothing.
4. Write the score, the P0, P1 and P2 findings (file, line, fix) and a separate P3 list to
   `.pm/issue-<id>/review-<point>.md`. Use the [review file header](../pm-rev/references/protocol.md#review-file).
   Update your state and report `STAGE READY <name>` to the plan.
