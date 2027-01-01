Issue-Id: 637
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|kms-special-key-configurations|service-screens
Issue-Check-Ids: studio.kms-create-specialized-key studio.kms-change-primary-region studio.kms-import-and-delete-material studio.kms-request-regional-keys studio.kms-request-regional-keys-next studio.kms-request-regional-aliases studio.kms-request-regional-tags studio.kms-request-regional-grants studio.kms-request-regional-grants-next studio.kms-request-regional-history studio.kms-request-regional-materials studio.kms-request-regional-materials-next studio.kms-request-regional-detail studio.kms-request-regional-missing studio.kms-request-regional-alias-create studio.kms-request-regional-alias-update studio.kms-request-regional-alias-delete studio.kms-request-regional-targets studio.kms-request-regional-targets-next studio.kms-request-regional-tag studio.kms-request-regional-tag-empty studio.kms-request-regional-untag studio.kms-request-regional-policy-present studio.kms-request-regional-policy-read studio.kms-request-regional-policy-write studio.kms-request-regional-revoke studio.kms-request-regional-grant-basic studio.kms-request-regional-grant-named studio.kms-request-regional-grant-retiring studio.kms-request-regional-grant-both studio.kms-request-regional-edit studio.kms-request-regional-clear studio.kms-request-regional-schedule studio.kms-request-regional-cancel studio.kms-request-regional-enable studio.kms-request-regional-disable studio.kms-request-regional-rotation-on studio.kms-request-regional-rotation-off studio.kms-request-regional-rotate studio.kms-request-regional-rotation-status studio.kms-request-create-generated-regional studio.kms-request-create-external-regional studio.kms-request-create-multi-regional studio.kms-request-create-external-multi-regional studio.kms-request-create-description-regional studio.kms-request-create-tags-regional studio.kms-request-create-policy-regional studio.kms-request-create-bypass-regional studio.kms-request-create-combined-regional studio.kms-request-create-lockout-regional studio.kms-request-describe-algorithms-regional studio.kms-request-describe-pending-regional studio.kms-request-describe-enabled-empty-regional studio.kms-request-describe-hmac-regional studio.kms-request-describe-replica-regional studio.kms-request-describe-promotion-regional studio.kms-request-describe-expiry-regional studio.kms-request-replicate-minimal studio.kms-request-replicate-description studio.kms-request-replicate-tags studio.kms-request-replicate-policy studio.kms-request-replicate-bypass studio.kms-request-replicate-combined studio.kms-request-replicate-external studio.kms-request-replicate-lockout studio.kms-request-replicate-occupied studio.kms-request-promote-regional studio.kms-request-promote-disabled studio.kms-request-import-first studio.kms-request-import-hmac studio.kms-request-import-recovery studio.kms-request-import-expiry-clear studio.kms-request-import-replica-first studio.kms-request-import-replica-reimport studio.kms-request-import-sync studio.kms-request-import-sync-next studio.kms-request-import-expiring-default studio.kms-request-import-expiring-replica studio.kms-request-import-new-never studio.kms-request-import-new-never-described studio.kms-request-import-new-expires studio.kms-request-import-new-expires-described studio.kms-request-import-existing-never studio.kms-request-import-existing-never-described studio.kms-request-import-existing-expires studio.kms-request-import-existing-expires-described studio.kms-request-import-replace studio.kms-request-import-stage studio.kms-request-import-stage-current studio.kms-request-import-stage-wrong studio.kms-request-import-stage-replace studio.kms-request-import-refused-token studio.kms-request-import-refused-mismatch studio.kms-request-import-refused-existing-mismatch studio.kms-request-import-refused-replica-mismatch studio.kms-request-import-refused-unsupported studio.kms-request-materials-staged studio.kms-request-materials-completed studio.kms-request-materials-sync studio.kms-request-materials-aligned studio.kms-request-materials-behind studio.kms-request-materials-behind-staged studio.kms-request-external-rotate studio.kms-request-external-rotate-stale studio.kms-request-external-status studio.kms-request-material-delete-key studio.kms-request-material-delete-current studio.kms-request-material-delete-older studio.kms-request-material-delete-disabled studio.kms-request-material-delete-replica
Issue-Commit: e373ef54b8556fff03d08d8003d188d8dbbb7782

# Manage specialized KMS keys, imported material and regional replicas

> Identified against commit `e373ef54b8556fff03d08d8003d188d8dbbb7782`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Issue 83 covers the ordinary single-Region symmetric key lifecycle. Developers also need to inspect and manage supported specialized key configurations, regional replicas and imported key material on the local emulator.

## Evidence

On emulator 1.0.588 (8ed8c28), CreateKey with MultiRegion enabled and ReplicateKey to us-west-2 returned 200. UpdatePrimaryRegion on the probed key returned KMSInvalidStateException. CreateKey with EXTERNAL origin and GetParametersForImport returned 200. These calls establish partial support. Material import and primary promotion need successful probes before designing their flows.

## Steps to Reproduce

Create a multi-Region key in an isolated local emulator, replicate it to another Region, and open KMS in Studio. Look for a way to inspect and manage its replica relationship.

## Expected

After issue 83, inventory the supported key specifications, origins, usages and replica operations. Provide the management tasks that work locally, with observable results checked directly against the emulator. Keep sensitive material out of browser responses.

## Out of scope

Basic key lifecycle covered by issue 83, custom key stores and application data-plane cryptography.
