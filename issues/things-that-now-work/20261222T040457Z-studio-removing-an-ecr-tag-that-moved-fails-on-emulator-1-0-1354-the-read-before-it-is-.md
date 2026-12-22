Issue-Id: 825
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|ecr|remove-tag-that-moved-refused-on-emulator-1.0.1354
Issue-Check-Ids: studio.ecr-request-remove-tag-that-moved
Issue-Commit: 0eaa8188a54e4dedfa88e4342747b0eee4742700

# Removing an ECR tag that moved fails on emulator 1.0.1354: the read before it is refused

> Identified against commit `0eaa8188a54e4dedfa88e4342747b0eee4742700`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

On emulator 1.0.1353 and 1.0.1354 the confirmed request check `studio.ecr-request-remove-tag-that-moved` fails on
`main`; on 1.0.1352 it passed the same day (the whole checks of `main` at `5fc84a1f` and of the issue branches 266,
797 and 823). The check pushes two images A and B under the tag `moved`, so the tag ends on B, and then asks Studio's
`removeTag` to remove `moved` from A, expecting `{ kind: 'moved', ... }` with nothing removed
(`tests/integration/studio/ecr-image.requests.spec.ts` 172-200). Studio's one request through the engine,
`POST /`, is now answered 400 and the function ends `RequestError: DescribeImages failed: other.`: the read Studio
makes before removing the tag is refused by the emulator where it was answered before.

Not established: which refusal the emulator now gives (its code and message are not in the check's log), whether
that refusal is the emulator's new way of saying the pair of digest and tag no longer exists (then Studio should read
it as `moved`), or a fault of the emulator's (then it is the emulator's to report and the check waits). No change
of `main` touched ECR between the passing and the failing runs; every other ECR check passes on 1.0.1354, the
neighbouring `studio.ecr-request-remove-tag` and `studio.ecr-request-remove-last-tag` included.

## Evidence

- Whole check of `main` at `0eaa8188a` on emulator 1.0.1354 (commit `8b6a32ca`), on the PM's machine: NOT PASSED,
  failed checks (1) `studio.ecr-request-remove-tag-that-moved`; 446 other request checks and 323 browser checks ran.
  Logs kept: `.pm/run/evidence/main-1.0.1354-check-integration-20261222.log` and
  `.pm/run/evidence/main-1.0.1354-ecr-remove-tag-that-moved.log`, whose lines are
  `studio request: POST / -> 400` and `verdict failed RequestError: DescribeImages failed: other.`
- Run on GitHub Actions of the push of `0eaa8188` (the merge of issue 823), on emulator 1.0.1353:
  https://github.com/IjjS/emuforge/actions/runs/50952772076, conclusion `failure`, failed step `integration`, the
  same check with the same two lines, `request checks 446 passed of 447`. Its step `services` selected every
  service. Log: `.pm/run/ci-0eaa8188a.log`.

## Steps to Reproduce

On emulator 1.0.1354: `pm-test` the check `studio.ecr-request-remove-tag-that-moved` on `main`. To see the
emulator's own answer, push two images under one tag to a repository of a local emulator and call `DescribeImages`
(and `BatchDeleteImage`) with the first image's digest together with the tag, directly, and read the code and message.

## Expected

Asking Studio to remove a tag from an image the tag has left tells the user the tag moved and removes nothing, on
the emulator the machine and GitHub Actions now run; the check passes there. If the emulator's refusal is a fault of
its own, that is shown by a direct probe and the check's change is the PM's to decide.

## Out of scope

The other ECR screens and checks; the pull-through cache rules of issue 759.
