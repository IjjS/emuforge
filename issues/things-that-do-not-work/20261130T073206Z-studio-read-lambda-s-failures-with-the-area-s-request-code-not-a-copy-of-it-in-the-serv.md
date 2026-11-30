Issue-Id: 738
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|lambda-api-failure-mapping|duplicate-of-shared-code
Issue-Check-Ids:
Issue-Commit: bf4e57f46766eaf2832f69f7228b2ac0cc856dc9

# Read Lambda's failures with the area's request code, not a copy of it in the service's api.ts

> Identified against commit `bf4e57f46766eaf2832f69f7228b2ac0cc856dc9`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Lambda's `api.ts` maps a failed request to the kinds the screens show states from with code of its own:
`failureOf`, `answerCode`, its own sets `ACCESS_DENIED` and `EMULATOR_SILENT`, its pattern `NO_CODE`, and its own
error class `LambdaRequestError`. `listFunctions`, `readFunction`, `createFunction` and `deleteFunctions` use it.
`studio/AGENTS.md` (Talking to AWS) says a service's `api.ts` sends every command through `sendRequest` of
`src/lib/aws/request.ts`, which maps a failure, and that no service folder maps a failure itself. The copy can
drift from the shared mapping, and issue 730 found that only one of its branches (a code as it came) can be held
against a real answer of the emulator's; the others are held by unit tests alone.

## Evidence

On `bf4e57f4`, `studio/src/providers/aws/area/services/lambda/api.ts`: `failureOf` at lines 247-278,
`answerCode` at 242, `LambdaRequestError` at 153.

```
$ grep -n "sendRequest\|class LambdaRequestError\|ACCESS_DENIED =\|EMULATOR_SILENT =\|NO_CODE =" studio/src/providers/aws/area/services/lambda/api.ts
26:  sendRequest,
153:export class LambdaRequestError extends Error {
222:const NO_CODE = /^(\d+|Unknown|UnknownError)$/;
536:  await sendRequest(CREATE_FUNCTION_URL_CONFIG, (abortSignal) => client.send(command, { abortSignal }), signal);
543:  await sendRequest(DELETE_FUNCTION_URL_CONFIG, (abortSignal) => client.send(command, { abortSignal }), signal);
862:// Each goes through the area's `sendRequest` with its operation's name: a failure rejects with its `RequestError`,
917:  const output = await sendRequest(INVOKE, (abortSignal) => client.send(command, { abortSignal }), signal);
938:  await sendRequest(UPDATE_FUNCTION_CODE, (abortSignal) => client.send(command, { abortSignal }), signal);
945:  const answer = await sendRequest(
1000:  await sendRequest(UPDATE_FUNCTION_CONFIGURATION, (abortSignal) => client.send(command, { abortSignal }), signal);
```

The rule: `studio/AGENTS.md`, "Talking to AWS", the item that ends "No service folder maps a failure or awaits a
signal itself." The reading is listed in issue 730's requirement, table 2 (the row of `api.ts:247-278`).

## Steps to Reproduce

1. Open `studio/src/providers/aws/area/services/lambda/api.ts`.
2. Read `failureOf` and the four request functions that catch with it, beside `sendRequest` of
   `studio/src/lib/aws/request.ts`.

## Expected

The four request functions send their commands through `sendRequest` and reject with the shared `RequestError`;
Lambda's folder holds no mapping of a failure and no error class of its own for it. The screens show the same
states as today. The request checks of issue 730 that hold the reading (`studio.lambda-request-delete-functions`,
`studio.lambda-request-create-function-name-held`) still pass.

## Out of scope

The shared mapping of `src/lib/aws/request.ts` itself, and the failure handling of other services.
