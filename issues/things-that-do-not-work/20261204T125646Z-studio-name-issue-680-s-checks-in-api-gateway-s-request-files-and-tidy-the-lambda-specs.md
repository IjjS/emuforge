Issue-Id: 787
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|integration-tests|apigateway-request-headers-and-lambda-made-network-tidy
Issue-Check-Ids:
Issue-Commit: 71ff08488e1630722fe2dd46b3718ccf28b30c2b

# Name issue 680's checks in API Gateway's request files and tidy the Lambda specs' use of MadeNetwork

> Identified against commit `71ff08488e1630722fe2dd46b3718ccf28b30c2b`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
Two tidy findings of the tests review of issue 680, which change no check's behaviour and were left out of the reviewed submission:

1. `tests/integration/studio/apigateway-rest.requests.spec.ts` (lines 1-11) and `apigateway-v2.requests.spec.ts` (lines 1-7): the file headers name issue 741 alone, and their "Ids:" lists do not hold the two checks issue 680 added at the end of the files, `studio.apigateway-request-create-apis-copied-and-tagged` and `studio.apigateway-request-create-a-v2-stage-described-and-tagged`. A reader of the header does not find them.
2. `tests/integration/studio/lambda-function-create.spec.ts` (line 18) and `lambda-functions.requests.spec.ts` (line 6): `import { MadeNetwork } from './support/made-network'` stands above the package import, apart from the files' other support imports, and `(network.subnetIds[0] as string)` is written four times (lines 269 and 294 of the first, 638 and 812 of the second).

## Evidence
`.pm/archive/680.md` names the tests review's second round (`review-tests-r2.md`, pass, P3 1 and 2) on `feat/680` at 71ff0848; the lines above are of the files on this commit.

## Steps to Reproduce
1. Read the first lines of the two API Gateway request files: the two ids are not in "Ids:".
2. Read the imports and the four uses in the two Lambda specs.

## Expected
- Each API Gateway request file's "Ids:" list holds every check id of the file, and its first line names issue 680's scenarios beside issue 741's.
- The `MadeNetwork` import stands with the other `./support/*` imports, and the one subnet is taken once after `MadeNetwork.make` and used.
- No check's scenario, id or assertion changes; the checks of the four files pass as before.

## Out of scope
Any change of what a check asserts. The other request files' headers.
