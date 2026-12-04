Issue-Id: 784
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ecs.register-task-definition|form-of-fields
Issue-Check-Ids:
Issue-Commit: 71ff08488e1630722fe2dd46b3718ccf28b30c2b

# Give ECS's Register task definition a form of fields that chooses from what the emulator holds

> Identified against commit `71ff08488e1630722fe2dd46b3718ccf28b30c2b`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
ECS's "Register task definition" is one JSON document with a starter (`studio/src/providers/aws/area/services/ecs/register-form.ts`). Its execution role, task role, log group and images are text inside the document, so none is chosen from what the emulator holds, and the emulator accepts a role that does not exist. Issue 680 left the form unchanged (requirement E3): every member is text in the document, so no member is a field. A form of fields, with the roles chosen from the area's role source, follows `studio/references/create-forms.md` as the other ECS forms do since issue 680. The reference is `RegisterTaskDefinition` sent straight to aws-emulator.

## Evidence
Probed for issue 680 on 2026-12-04 against aws-emulator 1.0.1036 (release 2026.12.03) with the AWS CLI, signed with the emulator's own files; the logs are in the main checkout's ignored `.pm/issue-680/probe/` and are not kept after the issue is archived, so the requirement calls the emulator again:

```
$ aws ecs register-task-definition --family p4-role-none ... --execution-role-arn arn:aws:iam::000000000000:role/does-not-exist --task-role-arn arn:aws:iam::000000000000:role/does-not-exist --query taskDefinition.[executionRoleArn,taskRoleArn]
["arn:aws:iam::000000000000:role/does-not-exist","arn:aws:iam::000000000000:role/does-not-exist"]
$ aws ecs register-task-definition --family p4-role-text ... --execution-role-arn not-an-arn --query taskDefinition.executionRoleArn
"arn:aws:iam::000000000000:role/not-an-arn"
$ aws ecs register-task-definition --family p4-bridge-fargate --network-mode bridge --requires-compatibilities FARGATE ...
An error occurred (ClientException) when calling the RegisterTaskDefinition operation: Fargate only supports network mode 'awsvpc'.
```

(`probe-4.log` lines 94-112.)

## Steps to Reproduce
1. Start EmuForge with a fresh emulator and make an IAM role that trusts `ecs-tasks.amazonaws.com`.
2. Open ECS, "Register task definition".
3. The roles are typed into the JSON document; the made role is not offered, and a role that does not exist is registered.

## Expected
- The form's members the emulator's model lists are fields: the family, the launch type and network mode, the CPU and memory, the roles, the containers with their image, ports, environment and log settings, and the tags.
- The execution role and the task role are chosen from the roles the emulator holds that trust ECS tasks; the log group from the groups it holds.
- A developer who brings a whole document can still register it as JSON.
- The emulator's refusal is shown as the area shows a refused action.
- Each proven by a scenario against the real emulator.

## Out of scope
Deregistering and deleting a revision (issue 610). A task definition's tags after registration (issue 611). A code editor for the JSON document (issue 618).
