Issue-Id: 731
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: owner
Issue-Key: studio|integration-tests|prune-browser-checks-per-service
Issue-Check-Ids: studio.kms-request-alias-targets studio.kms-request-alias-targets-past-a-page-of-aliases studio.kms-request-aliases studio.kms-request-change-a-key studio.kms-request-create-key studio.kms-request-create-key-of-kind studio.kms-request-default-policy studio.kms-request-describe-key studio.kms-request-grants studio.kms-request-grants-pages studio.kms-request-list-customer-keys-pages studio.kms-request-principal-choices studio.kms-request-rotation studio.kms-request-rotation-refused studio.kms-request-tags studio.s3-request-bucket-properties-of-a-plain-bucket studio.s3-request-bucket-properties-set studio.s3-request-bucket-versioning studio.s3-request-copy-object studio.s3-request-create-folder studio.s3-request-delete-bucket studio.s3-request-delete-keys studio.s3-request-delete-keys-in-a-versioned-bucket studio.s3-request-empty-bucket studio.s3-request-empty-bucket-reports-what-was-refused studio.s3-request-find-bucket studio.s3-request-head-object studio.s3-request-keys-that-differ-by-spaces studio.s3-request-list-buckets-pages studio.s3-request-list-keys-pages studio.s3-request-list-objects-pages studio.s3-request-load-preview studio.s3-request-notification-destinations studio.s3-request-notification-rules studio.s3-request-object-history-pages studio.s3-request-object-versions studio.s3-request-put-file studio.s3-request-reads-of-a-bucket-not-held studio.s3-request-submit-bucket-form-as-it-starts studio.s3-request-submit-bucket-form-name-held studio.s3-request-submit-bucket-form-with-every-setting studio.s3-request-upload-in-parts-started-and-abandoned studio.s3-request-version-of-a-suspended-bucket studio.secretsmanager-request-create-secret studio.secretsmanager-request-delete-and-restore studio.secretsmanager-request-list-secrets-pages studio.secretsmanager-request-public-policy studio.secretsmanager-request-put-secret-value studio.secretsmanager-request-random-password studio.secretsmanager-request-region-choices studio.secretsmanager-request-replicas studio.secretsmanager-request-resource-policy studio.secretsmanager-request-rotation studio.secretsmanager-request-tags studio.secretsmanager-request-update-secret studio.secretsmanager-request-version-stages studio.secretsmanager-request-versions studio.ssm-request-delete-parameter studio.ssm-request-delete-parameters studio.ssm-request-describe-parameters-pages studio.ssm-request-find-parameter studio.ssm-request-image-choices studio.ssm-request-parameter-history studio.ssm-request-parameter-history-pages studio.ssm-request-parameter-tags studio.ssm-request-put-parameter-as-the-create-form-sends studio.ssm-request-put-parameter-as-the-edit-form-sends studio.ssm-request-resource-policy studio.ssm-request-version-labels
Issue-Commit: 353c7d6aaea6d2ae22034a5190b1f74a82c8fa59

# Reduce each service's browser checks to its core scenarios, moving request checks to the browserless layer

> Identified against commit `353c7d6aaea6d2ae22034a5190b1f74a82c8fa59`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Follows issue 730 and waits for it. Each service's browser checks are reduced to its core scenarios (owner,
2026-11-30: listing, creating, changing and deleting reflected in the emulator, and the safety checks). A check of
whether a request holds against the emulator moves to the browserless layer of issue 730; a check that a unit test
already covers, or that asserts the emulator's own limits, messages or formats word for word, is removed.

The owner decided on 2026-11-30 that a confirmed check outside the core scenarios is removed under this rule, with
no decision asked check by check; each removal is listed with its reason (moved, covered by which unit test, or the
emulator's own behaviour).

The services are too many for one review and one whole check: when issue 730 has set the pattern, the pm splits this
issue by groups of services (three or four issues), the services with the most checks first (S3 71, Lambda 54 if
not done in issue 730, Secrets Manager 33, IAM 32, Cognito 30, the 185 checks of no service).

## Evidence

`tests/integration/manifest.jsonl` and `tests/integration/studio/services/*/manifest.jsonl`: 572 browser checks at
`353c7d6a`. Issue 730.

## Steps to Reproduce

1. Count a service's manifest rows and time its checks with `pm-check <worktree> --checks <ids>`.

## Expected

Each service keeps its core scenarios as browser checks, its request checks run in the browserless layer, and
nothing a removed check covered is left uncovered without a recorded reason. The integration step of a whole check
takes about a third of its time today (the pm's estimate: 33 minutes to about 10).

## Out of scope

The layer itself and the rules (issue 730). The engine's integration checks.
