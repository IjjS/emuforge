Issue-Id: 798
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|route53|health-checks
Issue-Check-Ids:
Issue-Commit: 678dbf4e3b262d181abc440e02cd78f37334a00c

# Build the Route 53 health check screens: list, create, read with its status, update, delete and tags

> Identified against commit `678dbf4e3b262d181abc440e02cd78f37334a00c`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
Route 53's entry "Health checks" (issue 77, `services/route53/entries.ts`) has no screen: its path `/aws/route53/health-checks` shows the area's entry page, which says "Studio has no screen for this yet." The emulator holds health checks of every type and answers their reads, status, update, delete and tags.

Reference: the AWS console's Route 53 screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the screens of issue 77 are: screens of the AWS area in `services/route53/`, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.1046 (release 2026.12.04) on a probe emulator of its own, signed with that emulator's files, while planning issue 77 (the analyst's answer `.pm/issue-77/analysis-route53-probe-1.md` with its parts, logs under `.pm/issue-77/probe/logs/` in the main checkout, outside git):

- `CreateHealthCheck` answers 201 for each `Type`: HTTP, HTTPS, HTTP_STR_MATCH, HTTPS_STR_MATCH, TCP, CALCULATED, CLOUDWATCH_METRIC, RECOVERY_CONTROL; an HTTP check with neither an address nor a domain name is 400 `InvalidInput` (Part C, `route53-probe-1c.log:39` to `:120`).
- `GetHealthCheck` answers 200, and 404 `NoSuchHealthCheck` for an id that does not exist; `ListHealthChecks` answers 200 in the order of `Id`, with `Marker`, `IsTruncated` and `NextMarker` (`:131`, `:147`, `:156`, `:164`).
- `GetHealthCheckStatus` and `GetHealthCheckLastFailureReason` answer 200 with eight observations, each "Failure: Connection timed out"; for a CALCULATED check the status is 400 `InvalidInput` (`:180`, `:188`, `:197`).
- `UpdateHealthCheck` answers 200 and raises `HealthCheckVersion`; a stale version is 409 `HealthCheckVersionMismatch` (`:214`, `:223`).
- `ChangeTagsForResource` and `ListTagsForResource` with `ResourceType` healthcheck answer 200 (`:242`, `:251`).
- `DeleteHealthCheck` answers 200, also while a record or a calculated check uses the check; 404 `NoSuchHealthCheck` for one that does not exist (`:287`, `:295`, `:303`).

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a health check outside Studio.
2. Open `/aws/route53/health-checks` in Studio.
3. The page says "Studio has no screen for this yet."; no screen lists, makes, reads, changes or deletes one.

## Expected
- The list shows the health checks the emulator holds, page by page, and opens one.
- A health check of each type the emulator answers can be created, with the members that type takes; a refusal is shown with its reason.
- A check's page shows its configuration and what the emulator reports as its status, in words that do not say an endpoint was reached.
- A check can be changed, deleted and tagged.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
A record's health check field (the follow-up on alias and routed records). Any engine change. Anything sent to real AWS. What the other Route 53 follow-ups of issue 77 hold.
