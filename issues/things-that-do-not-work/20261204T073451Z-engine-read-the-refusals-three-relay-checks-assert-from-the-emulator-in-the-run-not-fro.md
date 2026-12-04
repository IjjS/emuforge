Issue-Id: 754
Issue-Severity: MEDIUM
Issue-Module: engine
Issue-Kind: bug
Issue-Source: plan
Issue-Key: engine|relay-checks|emulator-status-and-code-literals
Issue-Check-Ids:
Issue-Commit: c4c245af312c511fdf0f3efbd93d518bcaed3f87

# Read the refusals three relay checks assert from the emulator in the run, not from a status and code fixed in the test

> Identified against commit `c4c245af312c511fdf0f3efbd93d518bcaed3f87`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Three relay checks of the engine hold a status, an error code or a message of the emulator's word for word, where
`tests/integration/AGENTS.md` ("A check") says a check holds none of the emulator's own limits, messages, codes or
formats and reads an expected value of the emulator's from the emulator in the run. All three pass on emulator
1.0.1046. Each already compares the engine's answer with the direct one, so the literal adds nothing the pair
comparison does not hold, and it fails the day the emulator picks another refusal.

That is what happened to a fourth check of the same shape, `engine.relay-s3-put-object-streams-body` (issue 753):
the emulator's refusal of a `PutObject` with another body's hash went from 403 `SignatureDoesNotMatch` (1.0.1036)
to 400 `XAmzContentSHA256Mismatch` (1.0.1046), the engine relayed it faithfully, and the run of `main` went red on
the literal alone.

The reference is the same request sent straight to the run's emulator.

## Evidence

At `c4c245af`:

- `engine.relay-s3-signed-chunk-malformed-matches-direct`, `tests/integration/engine/tests/relay_signed_chunks.rs`,
  the table of malformed uploads in `relay_s3_signed_chunk_malformed_matches_direct` (from line 343): each case
  names a `status` and a `code` (for example `403` and `SignatureDoesNotMatch` at lines 378 and 379, `400` and
  `InvalidRequest` at lines 368 and 369), and two cases an exact message (`Message::Exact`, lines 360 and 370,
  asserted at line 421).
- `engine.relay-s3-presigned-get-object-matches-direct`, `tests/integration/engine/tests/relay.rs` lines 319 to
  330: `403`, `<Code>AccessDenied</Code>` and the text `Request has expired`.
- `engine.relay-unsigned-request-matches-direct`, `tests/integration/engine/tests/relay.rs` lines 645 to 649: `403`
  and `<Code>AccessDenied</Code>` for the unsigned `GetObject`.
- The earlier failure of the same kind: `.pm/run/ci-c3aecca33.log` lines 174 to 179 (run 47280878761), and
  `.pm/issue-753/requirement.md` ("What the emulator answers today", "Out of scope").

## Steps to Reproduce

1. `grep -n '403\|AccessDenied\|SignatureDoesNotMatch\|Request has expired' tests/integration/engine/tests/relay.rs tests/integration/engine/tests/relay_signed_chunks.rs`
2. Read the lines named under Evidence: the values are compared with literals of the test, not with the direct
   answer of the run.

## Expected

- For each of the three checks the requirement says, value by value, whether it is the emulator's (then the check
  reads it from the direct answer of the run, or asserts only what is the check's subject, as the class of the
  status) or the engine's own (then it may stay fixed, with the reason).
- No status, error code or message of the emulator's is left word for word in the three checks.
- The three checks pass on the machine's emulator, and the relay fidelity score is not lower than `main`'s.

## Out of scope

- Any change under `engine/crates/`.
- `engine.relay-s3-put-object-streams-body`, changed in issue 753.
- `HeadObject` or `GetObject` answering 404 for a key that is not there, which every S3 check of the suite reads so.
- The literals of checks outside these three files' relay checks (Studio's, IAM's), which this issue did not read.
