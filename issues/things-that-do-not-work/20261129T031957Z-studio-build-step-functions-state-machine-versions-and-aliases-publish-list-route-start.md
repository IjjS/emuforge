Issue-Id: 700
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|states.versions-aliases|missing-screens
Issue-Check-Ids:
Issue-Commit: 60cd3a9fcf8f49319ef707dfb7a739e45f1892d2

# Build Step Functions' state machine versions and aliases: publish, list, route, start through either

> Identified against commit `60cd3a9fcf8f49319ef707dfb7a739e45f1892d2`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Issue 86 builds Step Functions' state machines, executions, edits, deletes and tags (tasks 1 to 6 of its
requirement) and leaves task 7 out: a state machine's versions and aliases. Studio cannot publish a version, list a
machine's versions or aliases, make, change or delete an alias and its routing, or start an execution through a
version or an alias. The navigation's entries "State machine versions" and "State machine aliases" lead to the
area's page for an entry without a screen. The reference is the same requests sent straight to aws-emulator 1.0.757 (probes of issue 86, `.pm/issue-86/probe/`, kept in the main checkout; `requirement.md` of issue 86, section 1): each of those operations answers 200.

## Evidence

- `publish-state-machine-version` → 200 with `stateMachineVersionArn` `…:stateMachine:p86-std:2`; again with no
  change → the same version (`probe-1.log`).
- `list-state-machine-versions` → 200, the versions; `create-state-machine-alias --name live --routing-configuration
  stateMachineVersionArn=…:1,weight=100` → 200 with `…:stateMachine:p86-std:live`; `list-state-machine-aliases` →
  200 (`probe-1.log`).
- `start-execution` by a version's or an alias's ARN starts that version; `list-executions` by either lists the
  executions started through it, each row with `stateMachineVersionArn` / `stateMachineAliasArn` (`probe-4.log`).

## Steps to Reproduce

1. Start an emulator; create a state machine with the AWS CLI and publish a version of it.
2. Open Studio's Step Functions, the machine's page, and "State machine versions" in the navigation.
3. No version, no alias and no way to publish or route is shown.

## Expected

- A machine's versions and aliases are listed with what the emulator reports of each, and a version can be published
  and an alias made, changed (its routing) and deleted from Studio; the emulator then reports the change.
- An execution can be started through a version or an alias, and its page names them.
- An operation the emulator answers 501 is shown as "Not implemented by the emulator".

## Out of scope

Activities, TestState, map runs, logging and tracing (their own issues).
