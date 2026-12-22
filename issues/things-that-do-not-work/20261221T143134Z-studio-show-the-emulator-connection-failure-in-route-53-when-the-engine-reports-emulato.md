Issue-Id: 810
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws.request|route53-emulator-unavailable
Issue-Check-Ids:
Issue-Commit: 40e878b26d9f5a52c362f23b805506a59432e209

# Show the emulator connection failure in Route 53 when the engine reports EmulatorUnavailable

> Identified against commit `40e878b26d9f5a52c362f23b805506a59432e209`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

When the emulator stops while Studio's Route 53 record editor or Test DNS answer dialog is open, both
dialogs show only HTTP 503 Service Unavailable. The engine remains reachable and explicitly reports
EmulatorUnavailable. Studio's Errors and states rule requires distinct recovery for an unreachable
emulator and an unreachable engine. Engine issue #460 tracks the wire format. Recheck Studio after
that issue lands, since its fix may already restore the signal.

## Evidence

Issue #797, review-final-r2.md P2 3 and analysis-unavailable.md sections 1–4 in .pm/issue-797/.
With emulator 1.0.1347 stopped, the issue worktree's output/logs/797-unavailable-stopped.log lines
10–12 and 47–49 show HTTP 503 with x-amzn-errortype EmulatorUnavailable and a JSON body with that
code and a recovery message. The Route 53 XML decoder rejected it as a plain Error. Lines 24 and 61
show the mapped failures for ChangeResourceRecordSets and TestDNSAnswer respectively, both kind
other, code HTTP 503 Service Unavailable, with neither service code nor message. In
studio/src/lib/aws/request.ts lines 115–132 a plain Error without Code or $fault misses the header.
The dialogs receive only the mapped result. The same calls succeeded before the stop
(output/logs/797-unavailable-setup.log lines 12–24).

## Steps to Reproduce

1. Start a local emulator and engine, create a public hosted zone in Studio and open its Records page in two tabs.
2. Prepare a new A record with value 192.0.2.1 in one tab and open Test DNS answer in the other.
3. Stop only that emulator. Keep the engine running. Submit both dialogs.

## Expected

- Both dialogs identify the emulator as unavailable and show recovery guidance when the engine reports EmulatorUnavailable.
- An unreachable engine retains its own recovery state. A generic 503 alone does not identify an emulator outage.
- Both dialogs retain the inputs for another submission.

## Out of scope

Engine protocol selection (#460), changes to emulator responses and parsing human-readable error text.
