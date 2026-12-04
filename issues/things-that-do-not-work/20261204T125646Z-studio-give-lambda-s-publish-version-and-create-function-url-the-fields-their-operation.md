Issue-Id: 781
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|lambda.publish-version-and-function-url|missing-fields
Issue-Check-Ids:
Issue-Commit: 71ff08488e1630722fe2dd46b3718ccf28b30c2b

# Give Lambda's Publish version and Create function URL the fields their operations take

> Identified against commit `71ff08488e1630722fe2dd46b3718ccf28b30c2b`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
On a function's page, "Publish version" and "Create function URL" are actions without a field: Studio sends `PublishVersion` with no description (`version-api.ts:114`) and `CreateFunctionUrlConfig` with `AuthType: 'AWS_IAM'` alone (`api.ts:535`). The emulator takes and keeps more: a version's description, and a function URL's authorization type, invoke mode and CORS settings. A developer who needs a described version, or a URL that streams or answers a browser of another origin, makes it with the AWS CLI.

Issue 680 made the forms of Lambda choose from what the emulator holds; these two were not among its 29 forms because they have no form (`.pm/archive/680.md`, requirement section 9). The reference is the same request sent straight to aws-emulator; the fields follow `studio/references/create-forms.md`.

## Evidence
Probed for issue 680 on 2026-12-04 against aws-emulator 1.0.1036 (release 2026.12.03) with the AWS CLI, signed with the emulator's own files; the logs are in the main checkout's ignored `.pm/issue-680/probe/` and are not kept after the issue is archived, so the requirement calls the emulator again:

```
$ aws lambda publish-version --function-name p2-min --description "first cut" --query [Version,Description]
["1","first cut"]
$ aws lambda create-function-url-config --function-name p2-desc --auth-type AWS_IAM --invoke-mode RESPONSE_STREAM --cors AllowOrigins=*,AllowMethods=GET,MaxAge=60
{"FunctionUrl":"https://127.0.0.1:45021/_aws/lambda-url/<id>/","AuthType":"AWS_IAM","Cors":{"AllowMethods":["GET"],"AllowOrigins":["*"],"MaxAge":60},"InvokeMode":"RESPONSE_STREAM", ...}
```

(`probe-2.log` lines 418-420 and 523-525.) The actions on `main`: `studio/src/providers/aws/area/services/lambda/components/function-url-actions.tsx` and `versions-tab.tsx`.

## Steps to Reproduce
1. Start EmuForge with a fresh emulator and make a function.
2. On the function's page choose "Publish version": no description can be given.
3. Choose "Create function URL": the authorization type, the invoke mode and CORS cannot be given.

## Expected
- "Publish version" takes a description, and the versions list shows the one the emulator holds.
- "Create function URL" takes the authorization type, the invoke mode and the CORS settings, each a choice or a field as `studio/references/create-forms.md` asks, and the function's page shows what the emulator holds.
- The emulator's refusal is shown as the area shows a refused action.
- Each proven by a scenario against the real emulator.

## Out of scope
Changing a function URL after its creation unless the requirement takes it up. A URL of an alias. Whether the emulator enforces the authorization type.
