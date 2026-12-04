# Brief: rev pane i{{issue}}-rev

Read the `pm-rev` skill at `{{root}}/.agents/skills/pm-rev/SKILL.md`. Role: `rev`. Root: `{{root}}`.
Your lead is `i{{issue}}-plan`. The `REVIEW <stage> r<k> <paths>` line names your round and submission.

Issue #{{issue}} ({{module}}, {{kind}}): {{title}}.
Issue evidence as required by the round: `.pm/issue-{{issue}}/decisions.md`, issue file `{{issue_file}}`,
`.pm/issue-{{issue}}/requirement.md`.
Repository references: {{refs}}. The issue's review order is in `.pm/issue-{{issue}}/brief.json`.

With `plan_context: split` in `brief.json`, review the whole submission in r1 and only corrections in later rounds.
An issue whose `brief.json` has no `plan_context` keeps the workflow it began with: no `reset requirement`,
no `reset tests-service`, and whole re-review rounds, unless its `decisions.md` says otherwise.
