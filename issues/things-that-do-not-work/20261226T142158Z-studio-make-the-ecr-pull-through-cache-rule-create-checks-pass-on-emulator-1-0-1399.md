Issue-Id: 879
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|ecr.pull-through-rule-type|check-failure
Issue-Check-Ids: studio.ecr-request-rule-create-type, studio.ecr-request-rule-create-type-role, studio.ecr-request-rule-create-type-secret, studio.ecr-request-rule-create-type-secret-role, studio.ecr-request-rule-create-type-prefix, studio.ecr-request-rule-create-type-prefix-role, studio.ecr-request-rule-create-type-prefix-secret, studio.ecr-request-rule-create-type-prefix-secret-role
Issue-Commit: a485d117abb9a174ef7c206f46c5e287d2307bd4

# Make the ECR pull through cache rule create checks pass on emulator 1.0.1399

> Identified against commit `a485d117abb9a174ef7c206f46c5e287d2307bd4`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The pm's check of `main` (`a485d117`) on aws-emulator 1.0.1399 failed eight request checks of ECR's pull through cache rules, all `studio.ecr-request-rule-create-type…`. Each sends its create through Studio, which is answered 200, and then fails comparing a value it reads back: the expected upstream registry type (`quay`, `ecr`, …) is `undefined`. The same checks passed on `main` on 1.0.1398 the same day, so the emulator's answer for a rule's upstream registry probably changed in 1.0.1399. Whether Studio's read, the check's direct read or only the check's expectation is affected is not yet known.

## Evidence

- `pm-check .` on `main` at `a485d117`, emulator 1.0.1399 (commit 1e70392e): `NOT PASSED`, integration failed; 902 request and 364 browser checks ran. The pm's copies, not tracked: `.pm/run/evidence/main-1.0.1399-check-integration-20261226.log` and `.pm/run/evidence/main-1.0.1399-studio.ecr-request-rule-create-type.log`.
- On 1.0.1398 the same commit failed only `studio.acm-request-revoke` (`.pm/run/evidence/main-1.0.1398-check-integration-20261226.log`).
- The failing assertions:

```
studio.ecr-request-rule-create-type: Expected: "quay" / Received: undefined
studio.ecr-request-rule-create-type-role: Expected: "ecr" / Received: undefined
studio.ecr-request-rule-create-type-secret: Expected: "quay" / Received: undefined
studio.ecr-request-rule-create-type-secret-role: Expected: "ecr" / Received: undefined
studio.ecr-request-rule-create-type-prefix: Expected: "quay" / Received: undefined
studio.ecr-request-rule-create-type-prefix-role: Expected: "ecr" / Received: undefined
studio.ecr-request-rule-create-type-prefix-secret: Expected: "quay" / Received: undefined
studio.ecr-request-rule-create-type-prefix-secret-role: Expected: "ecr" / Received: undefined
```

- The other two failures of that run, `studio.acm-request-revoke` and `studio.acm-list-certificates`, are issue 877's.

## Steps to Reproduce

1. With the machine's emulator image on 1.0.1399, run `pm-check --checks studio.ecr-request-rule-create-type`.
2. The create is answered 200; the comparison of the upstream registry type fails with `undefined`.

## Expected

- The cause is found by calling emulator 1.0.1399 directly: create a pull through cache rule of each type and read it back (`DescribePullThroughCacheRules`), and compare with what 1.0.1398 returned.
- The eight checks pass on the current emulator, asserting what the emulator answers; a change of a confirmed check is the pm's decision, with its reason recorded.
- If Studio's rule list, detail or form reads a member the emulator no longer returns, Studio is corrected and unit tests hold it.

## Out of scope

- Changing what the emulator answers.
- The Certificate Manager checks (issue 877).
