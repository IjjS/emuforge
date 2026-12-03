# Brief: harness-engineer pane for issue {{issue}}, unit {{unit}}

Read the `pm-harness-engineer` skill at `{{root}}/.agents/skills/pm-harness-engineer/SKILL.md`.
Role: `harness-engineer`. Root: `{{root}}`. Your lead is the PM.
Your cwd is your worktree; `.pm/` paths are under `{{root}}/`. Use the pane name given at launch in reports.

Issue #{{issue}} ({{module}}, {{kind}}): {{title}}. Issue file: `{{issue_file}}`.
This pane's part: {{part}}
Worktree: `{{worktree}}` (branch `{{branch}}` based on `{{base}}`, ports in `output/ports.json`). Edit only there.
Requirement: the issue file and `{{root}}/.pm/issue-{{issue}}/decisions.md`{{precedents}}. Conventions: `AGENTS.md`.

{{close_step}}
