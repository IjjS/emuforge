Issue-Id: 881
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|cloudscape.upgrade|toggle-role-select-cost
Issue-Check-Ids: studio-unit:src/providers/aws/area/styles/area-styles.test.ts studio-unit:src/providers/aws/area/services/appsync/forms/fields.test.tsx studio-unit:src/providers/aws/area/services/appsync/pages/create-api.test.tsx studio-unit:src/providers/aws/area/services/appsync/pages/edit-api.test.tsx studio-unit:src/providers/aws/area/services/cloudfront/editor/behaviors/behaviors.test.tsx studio-unit:src/providers/aws/area/services/cloudfront/editor/origins/origins.test.tsx studio-unit:src/providers/aws/area/services/ec2/dialog-refusals.test.tsx studio-unit:src/providers/aws/area/services/ecr/components/policy-document-form.test.tsx studio-unit:src/providers/aws/area/services/ecr/pages/edit-repository-page.test.tsx studio-unit:src/providers/aws/area/services/ecr/pages/repository-policy-page.test.tsx studio-unit:src/providers/aws/area/services/eks/editor/pages.test.tsx studio-unit:src/providers/aws/area/services/eks/labels/fields.test.tsx studio-unit:src/providers/aws/area/services/route53/components/record-dialog.test.tsx studio.ecr-repository-policy-made-outside-is-read-changed-and-deleted studio.route53-change-routed-alias
Issue-Commit: 96052f64d92793f4718bde19b9a5f17a191b433e

# Upgrade Cloudscape beyond 3.0.1426 with reliable Toggle checks and bounded Select cost

> Identified against commit `96052f64d92793f4718bde19b9a5f17a191b433e`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The #852 upgrade trial exposed two obstacles to moving beyond Cloudscape
components 3.0.1425. Since 3.0.1426 Toggle exposes the accessible role
`switch`. Checks expecting a checkbox fail or can pass an absence assertion
even when the Toggle is present. The CloudFront 74-row editor also takes
much longer in jsdom with the newer Select. #852 allows extra time for
that case but leaves the cost unresolved.

## Evidence

See #852 s1 trial 3c915c87, `emuforge-852-s1/output/logs/s1-fallout.md`
and `check-studio-unit.log`. Components 3.0.1442 failed 36 of 17,971 cases.
35 concern Toggle in AppSync, CloudFront, EC2, ECR and Route 53. Check
ECR's negative assertions in policy-document-form.test.tsx:372 and
edit-repository-page.test.tsx:466 too. Three integration lookups were
identified by inspection only, under tests/integration/studio/ in
ecr-policies.spec.ts:90, route53-hosted-zones.spec.ts:429 and
services/rds/modify.ts:28.

The CloudFront behaviors.test.tsx:739 case took 43–51 seconds versus
roughly 3 seconds on 3.0.1407. The profile suggests extra Select renders
at zero width in jsdom. Browser cost was not measured.

## Steps to Reproduce

1. In an isolated checkout at the identified base, apply the dependency
   and generated style changes of the #852 trial (components 3.0.1442
   with matching design tokens). From studio run `bun install`.
2. Run `bun run test:unit` and compare the Toggle roles and the duration
   of "accepts 74 backed rows and prevents a 75th" with the base.
3. Against a fresh local emulator, exercise the ECR policy, Route 53
   hosted zone and RDS modify checks listed above with the upgraded build.

## Expected

- On a stable release past 3.0.1426 the affected unit and integration
  checks exercise the intended switches, including presence and absence.
- The 74-row case still accepts 74 and prevents 75. Its jsdom run fits
  the original 30-second budget without retries on the comparison machine.

## Out of scope

Changes to service workflows, IAM editor behavior or emulator responses.
