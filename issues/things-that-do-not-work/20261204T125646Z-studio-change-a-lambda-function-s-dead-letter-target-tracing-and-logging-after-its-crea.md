Issue-Id: 782
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|lambda.function-settings|dead-letter-tracing-logging
Issue-Check-Ids:
Issue-Commit: 71ff08488e1630722fe2dd46b3718ccf28b30c2b

# Change a Lambda function's dead-letter target, tracing and logging after its creation

> Identified against commit `71ff08488e1630722fe2dd46b3718ccf28b30c2b`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
A function's dead-letter target, tracing mode and logging settings can be seen to be held by the emulator, and no form of the function's page sets them after the function is made. Issue 680 left them out of "Create function" and of the function's configuration forms (X3 of `studio/references/create-forms.md`: a form of its own on the resource's page sets them, and that form does not exist yet). The reference is `UpdateFunctionConfiguration` sent straight to aws-emulator with `DeadLetterConfig`, `TracingConfig` and `LoggingConfig`.

A function's tags after its creation are issue 530's, not this one's.

## Evidence
Probed for issue 680 on 2026-12-04 against aws-emulator 1.0.1036 (release 2026.12.03) with the AWS CLI, signed with the emulator's own files; the logs are in the main checkout's ignored `.pm/issue-680/probe/` and are not kept after the issue is archived, so the requirement calls the emulator again:

```
$ aws lambda update-function-configuration --function-name p2b-main --dead-letter-config TargetArn=arn:aws:sqs:us-east-1:000000000000:p2-dlq --query DeadLetterConfig
{"TargetArn":"arn:aws:sqs:us-east-1:000000000000:p2-dlq"}
$ aws lambda update-function-configuration --function-name p2b-main --dead-letter-config TargetArn= --query DeadLetterConfig
{"TargetArn":""}
$ aws lambda update-function-configuration --function-name p2b-main --tracing-config Mode=Active --query TracingConfig
{"Mode":"Active"}
$ aws lambda update-function-configuration --function-name p2b-main --logging-config LogFormat=JSON,LogGroup=/probe/changed --query LoggingConfig
{"LogFormat":"JSON","ApplicationLogLevel":"INFO","SystemLogLevel":"INFO","LogGroup":"/probe/changed"}
```

(`probe-2b.log` lines 157-171 and 209-211; `probe-2.log` lines 247-264 show which dead-letter targets `CreateFunction` accepts and refuses.)

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a function, an SQS queue and a log group.
2. Open the function's page and its configuration.
3. No form sets the dead-letter target, the tracing mode or the logging settings.

## Expected
- A developer sets and clears a function's dead-letter target, chosen from the queues and topics the emulator holds.
- A developer changes the tracing mode, chosen from the values the emulator's model lists.
- A developer changes the log format, the log levels and the log group, the group chosen from the ones the emulator holds.
- The function's page shows what the emulator holds for each; a refusal is shown as the area shows a refused action.
- Each proven by a scenario against the real emulator.

## Out of scope
A function's tags, reserved concurrency and asynchronous invocation settings (issue 530). Whether the emulator delivers to the dead-letter target or records traces.
