# Brief: plan pane i{{issue}}-plan

Read the `pm-plan` skill at `{{root}}/.agents/skills/pm-plan/SKILL.md`. Role: `plan`. Root: `{{root}}`.
Your cwd is the main checkout. Your stage documents go in `.pm/issue-{{issue}}/`; your integration tests
go in the issue's worktree.

Issue #{{issue}} ({{module}}, {{kind}}): {{title}}. Issue file: `{{issue_file}}`.
Inputs (read once): the issue file, `.pm/issue-{{issue}}/decisions.md`{{precedents}}.
References, fresh from disk: {{plan_refs}}.

This issue's design stage: {{design_step}}
Review brief: `{{root}}/.pm/issue-{{issue}}/brief-rev.md`.

The issue's workflow is recorded in `.pm/issue-{{issue}}/brief.json`. With `plan_context: split`, use the analyst
for probes and surveys and follow the requirement and service resets and the correction-only review rounds in
the plan guide. An issue whose `brief.json` has no `plan_context` keeps the workflow it began with: no `reset requirement`, no
`reset tests-service`, and whole re-review rounds, unless its `decisions.md` says otherwise.
