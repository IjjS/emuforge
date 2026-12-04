// What the checks of issue 680 make outside for Lambda's create and modify forms (test-criteria/lambda.md): a KMS
// key, a role that trusts another service, a role's inline policy, and the direct reads of a function's tags. Used
// by `lambda-function-create.spec.ts` and the `lambda-*.requests.spec.ts` files; nothing here takes a `page`. The
// VPC of such a check is `support/made-network.ts`'s.

import { directKms } from '../../support/aws-clients-general';
import { EnvError, expect, type Ctx } from '../../support/check';
import { makeKey as makeSharedKey } from '../../support/form-choices';
import { iamDirect, lambdaTagsDirect, shownDirect } from './lambda';

/**
 * An enabled symmetric KMS key made directly (`support/form-choices.ts`); its ARN. The API deletes no key at once:
 * the key is scheduled for deletion when the check ends.
 */
export async function makeKey(ctx: Ctx, port: number): Promise<string> {
  const key = await makeSharedKey(ctx, port, { description: `EmuForge check ${ctx.id}` });
  ctx.own({
    dispose: async () => {
      const scheduled = await directKms(ctx, port, 'ScheduleKeyDeletion', { KeyId: key.id, PendingWindowInDays: 7 });
      ctx.log(`direct kms ScheduleKeyDeletion: ${'error' in scheduled ? scheduled.error : String(scheduled.status)}`);
    },
  });
  return key.arn;
}

/**
 * A direct IAM `CreateRole name` whose trust policy names the service principal `principal` and no other; its ARN.
 * The role is under the check's prefix, so the check's `LambdaSeeded` removes it.
 */
export async function roleTrusting(ctx: Ctx, port: number, name: string, principal: string): Promise<string> {
  const trust = {
    Version: '2012-10-17',
    Statement: [{ Effect: 'Allow', Principal: { Service: principal }, Action: 'sts:AssumeRole' }],
  };
  const answer = await iamDirect(ctx, port, 'CreateRole', {
    RoleName: name,
    AssumeRolePolicyDocument: JSON.stringify(trust),
  });
  ctx.log(`direct CreateRole ${name} trusting ${principal}: ${shownDirect(answer)}`);
  if ('error' in answer || answer.status !== 200) throw new EnvError(`direct CreateRole ${name}: ${shownDirect(answer)}`);
  const arn = /<Arn>([^<]+)<\/Arn>/.exec(answer.body)?.[1];
  if (arn === undefined) throw new EnvError(`direct CreateRole ${name} gave no ARN`);
  return arn;
}

/**
 * Lets the role `name` do everything, by an inline policy: what a function placed in a VPC needs of its role
 * (requirement, F1). Call it after the check's `LambdaSeeded` is made: the policy goes before the role does.
 */
export async function allowEverything(ctx: Ctx, port: number, name: string): Promise<void> {
  const policy = { RoleName: name, PolicyName: 'everything' };
  const document = { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: '*', Resource: '*' }] };
  const answer = await iamDirect(ctx, port, 'PutRolePolicy', { ...policy, PolicyDocument: JSON.stringify(document) });
  ctx.log(`direct PutRolePolicy ${name}: ${shownDirect(answer)}`);
  if ('error' in answer || answer.status !== 200) throw new EnvError(`direct PutRolePolicy ${name}: ${shownDirect(answer)}`);
  ctx.own({
    async dispose() {
      ctx.log(`cleanup DeleteRolePolicy ${name}: ${shownDirect(await iamDirect(ctx, port, 'DeleteRolePolicy', policy))}`);
    },
  });
}

/** The tags a direct `ListTags` reports for the function `arn`. */
export async function functionTagsDirect(ctx: Ctx, port: number, arn: string): Promise<Record<string, string>> {
  const answer = await lambdaTagsDirect(ctx, port, 'GET', arn);
  expect('error' in answer ? answer.error : answer.status, `direct ListTags ${arn}: ${shownDirect(answer)}`).toBe(200);
  return 'error' in answer ? {} : ((JSON.parse(answer.body) as { Tags?: Record<string, string> }).Tags ?? {});
}

/** A direct `TagResource` of the function `arn`; an `EnvError` when it is refused. */
export async function tagFunctionDirect(ctx: Ctx, port: number, arn: string, tags: Record<string, string>) {
  const answer = await lambdaTagsDirect(ctx, port, 'POST', arn, { Tags: tags });
  ctx.log(`direct TagResource ${arn}: ${shownDirect(answer)}`);
  if ('error' in answer || answer.status >= 300) throw new EnvError(`direct TagResource ${arn}: ${shownDirect(answer)}`);
}
