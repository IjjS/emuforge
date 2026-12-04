# Analyst requests

Use an analyst for code surveys and emulator probes that establish facts for your issue when `brief.json` has
`plan_context: split`. An already-briefed issue keeps the workflow it began with. You keep the decisions and
write the stage documents yourself.

1. Use the issue's own worktree. If it does not exist yet, run `pm-worktree new <id>`. Reuse it at the build stage.
2. Write one request in `.pm/issue-<id>/analyst-request.md`. Specify each of the following.
   - The exact facts you need and the form of the answer, such as one row per operation with its status and error code.
   - The scope and sources to inspect, including the revision and paths for a code survey. For an emulator probe,
     name the existing plan probe script and how to invoke it on the worktree's emulator port from `output/ports.json`.
     Include the operations and inputs you need observed. Use the script's existing start and stop procedure.
   - The answer path in `.pm/issue-<id>/` and the raw evidence paths in the worktree's `output/logs/`. Use paths
     specific to this request so later requests keep the evidence intact.
3. Run `pm-brief analyst <id>` and `pm-pane new <id> analyst` from the main checkout. The pane starts in the
   registered issue worktree and reports to you. Keep the request file in place while the pane is open. When
   waiting for the answer, report `WAITING i<id>-plan analysis <request>` with a short name for the request.
4. On `ANALYSIS READY`, read the answer file. Open only the cited lines you need to verify, and carry relevant
   findings and their sources into your stage documents. Run `pm-pane close i<id>-analyst` before the next request.
   If the pane is lost, close its terminal record if present and reopen it with the same request. For a reset,
   keep the request in place and follow the shared state instructions before `pm-pane reset i<id>-analyst`.
