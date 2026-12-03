# Critique

An issue that changes a Studio screen is critiqued before the implementation review. When every unit is
merged into `feat/<id>`, each on its fast check, run `pm-brief crit <id> --targets "<routes>" --capture-wt
emuforge-<id>`, then `pm-pane new <id> crit --brief .pm/issue-<id>/brief-crit.md --text "SCORE final <routes>"`: the impeccable critique on the built app of `feat/<id>` (`studio/references/critique.md`).
Every P0, P1 and P2 finding goes to the worker that owns the screen; it is fixed, passes its fast check and is
merged, and the screen is critiqued again (owner, 2026-11-20). A P2 whose fix would change the requirement or a
confirmed check, or go against a rule of the area or a decision already made, you do not send to the worker: append
it to `decisions-needed.md` and stop with `BLOCKED i<id>-plan decision-needed critique-p2 <screen> <finding>`. The
`pm` either has it fixed or lets it stand, records why under `## PM decisions` and runs `pm-critique leave`; never
run that yourself. A P3 is yours to adopt or not ([Close](close.md#what-becomes-its-own-issue)). The score goes in `report.md` and
decides nothing. Ask `crit` for a mock before the build (`SCORE mock <file>`) only when a screen is new and large
and the build would otherwise be a guess.
