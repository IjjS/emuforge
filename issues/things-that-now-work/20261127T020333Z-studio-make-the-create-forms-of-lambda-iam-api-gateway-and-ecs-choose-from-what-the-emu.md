Issue-Id: 680
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|create-forms.compute-and-access|choices-from-emulator
Issue-Check-Ids: studio.apigateway-create-rest-api-copied-and-tagged,studio.apigateway-request-create-apis-copied-and-tagged,studio.apigateway-request-create-a-v2-stage-described-and-tagged,studio.ecs-create-service-with-what-was-chosen,studio.ecs-request-create-a-cluster-with-tags,studio.ecs-request-revision-choices-described,studio.ecs-request-run-a-task-with-tags,studio.ecs-request-create-a-service-with-tags,studio.ecs-request-update-a-service-network,studio.iam-request-create-a-role-with-a-path,studio.iam-request-create-a-policy-with-path-and-tags,studio.lambda-function-create-with-what-was-chosen,studio.lambda-event-source-role-refused,studio.lambda-request-role-choices-trusting-lambda,studio.lambda-request-create-function-with-optional-members,studio.lambda-request-update-function-role-network-and-key,studio.lambda-request-update-function-code-architecture,studio.lambda-request-function-tags,studio.lambda-request-alias-description,studio.lambda-request-publish-layer-with-compatibility,studio.lambda-request-event-source-choices
Issue-Commit: fab7ba7217133ac83b9d3844d380d1db51565c41

# Make the create forms of Lambda, IAM, API Gateway and ECS choose from what the emulator holds

> Identified against commit `fab7ba7217133ac83b9d3844d380d1db51565c41`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The owner's words for issue 651 (2026-11-26) are this issue's ground: create forms are thin; a field with a known
set of values is chosen, not typed; a dependent choice follows its parent; the forms connect one service to
another; each option has at least a short description; and it is checked that a form takes the parameters the
resource needs. Issue 651 was cut by service family (`pm`, 2026-11-27): it holds the rule
(`studio/references/create-forms.md`), the shared parts (the choice fields that read again on every opening, lock on
a parent and describe each option; the tags part; the KMS key source) and the forms of RDS, EC2 and VPC. This issue
brings the same rule to Lambda, IAM, API Gateway and ECS: 29 forms (Lambda 9, IAM 7, API Gateway 8, ECS 5, counted on `main` at `3ca5e3bf`). The reference for each form is the same request sent straight to
aws-emulator: what its operation accepts, and what the emulator's lists hold to choose from.

This issue waits for issue 651's base on `main`: it builds on the rule and the shared parts, and does not make its
own.

## Evidence

Form counts measured on `main` at `3ca5e3bf` (`.pm/issue-651/decisions-needed.md`, first entry). Seen at `fab7ba72`:

- `studio/src/providers/aws/area/services/lambda/components/event-sources-tab.tsx:152`: "Event source ARN", the ARN of a queue, stream or table of
  another service, typed
- `studio/src/providers/aws/area/services/ecs/pages/run-task-page.tsx:381`: "Security groups - optional", a field of the network family that issue 651
  narrows by VPC in EC2 and RDS
- the create pages: `lambda/pages/create-function-page.tsx`, `iam/pages/create-role-page.tsx`,
  `create-policy-page.tsx`, `apigateway/pages/create-api-page.tsx`, `create-method-page.tsx`,
  `create-route-page.tsx`, `ecs/pages/create-cluster-page.tsx`, `create-service-page.tsx`, `register-page.tsx`,
  `run-task-page.tsx`

API Gateway has a choice field of its own (`apigateway/components/paged-choice.tsx`) that issue 651 leaves as it
is. No parameter table of these forms' operations has been made from calls to the emulator; that is this issue's
requirement stage.

## Steps to Reproduce

1. Start a fresh emulator and open Studio on it.
2. Open each create and modify form of Lambda, IAM, API Gateway and ECS.
3. For each field, compare it with the rule of `studio/references/create-forms.md` (on `main` once issue 651 is
   merged) and with the members the form's operation accepts on the emulator: a value the emulator holds or lists
   that is typed, a dependent field that does not follow its parent, an option with no description, a parameter the
   resource needs that the form does not take.

## Expected

- Every field of these forms whose values the emulator holds or lists is a choice read from the emulator, read
  again on each opening, and a resource made outside Studio while the form is open is offered at the next opening.
- A dependent choice is locked until its parent is chosen, narrowed by it, and cleared only when it no longer
  belongs.
- Every option shows at least a short description.
- Each form offers the parameters its resource needs by the offering rule of `studio/references/create-forms.md`,
  each shown from a call to the emulator; a parameter left out has its reason.
- A read answering 501 is shown as "Not implemented by the emulator" with the operation's name, never hidden.
- The owner's issue 651 is finished only when this issue and its two siblings are.

## Out of scope

- The rule itself and the area's shared parts: issue 651's. A change one of these forms needs in a shared part is
  made additively, in this issue.
- The forms of RDS, EC2 and VPC (issue 651) and of the other two families (the sibling issues).
- Forms of services built after 2026-11-27 (CloudWatch, issue 70, and EventBridge, issue 75, keep their own forms
  to the rule).
- Matching the AWS console's screens.
