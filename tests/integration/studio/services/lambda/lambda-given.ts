// What the checks of issue 680 make outside for Lambda's create and modify forms (test-criteria/lambda.md): a VPC
// with a subnet and a security group, a KMS key, a role that trusts another service, a role's inline policy, and the
// direct reads of a function's tags. Used by `lambda-function-create.spec.ts` and the `lambda-*.requests.spec.ts`
// files; nothing here takes a `page`.
//
// `LambdaNetwork` is made BEFORE the check's `LambdaSeeded`, so it is disposed of after it: the functions placed in
// its subnet are gone by then.

import { directEc2, directKms } from '../../support/aws-clients-general';
import { EnvError, expect, type Ctx } from '../../support/check';
import { iamDirect, lambdaDirect, shownDirect } from './lambda';

async function ec2(ctx: Ctx, port: number, action: string, params: Record<string, string>) {
  const answer = await directEc2(ctx, port, action, params);
  if ('error' in answer) throw new EnvError(`direct ${action}: ${answer.error}`);
  ctx.log(`direct ec2 ${action}: status ${String(answer.status)}`);
  return answer;
}

async function made(ctx: Ctx, port: number, action: string, params: Record<string, string>, id: string) {
  const answer = await ec2(ctx, port, action, params);
  const found = new RegExp(`<${id}>([^<]+)</${id}>`).exec(answer.body)?.[1];
  if (answer.status !== 200 || found === undefined) {
    throw new EnvError(`direct ${action} answered ${String(answer.status)} with no ${id}`);
  }
  return found;
}

/** A VPC `10.<second>.0.0/16` with one subnet and one security group `<p>-group`, removed when the check ends. */
export class LambdaNetwork {
  vpcId = '';
  subnetId = '';
  groupId = '';

  private constructor(
    private readonly ctx: Ctx,
    private readonly port: number,
  ) {
    ctx.own(this);
  }

  static async make(ctx: Ctx, port: number, prefix: string, second: number): Promise<LambdaNetwork> {
    const net = new LambdaNetwork(ctx, port);
    net.vpcId = await made(ctx, port, 'CreateVpc', { CidrBlock: `10.${String(second)}.0.0/16` }, 'vpcId');
    net.subnetId = await made(
      ctx,
      port,
      'CreateSubnet',
      { VpcId: net.vpcId, CidrBlock: `10.${String(second)}.1.0/24` },
      'subnetId',
    );
    net.groupId = await made(
      ctx,
      port,
      'CreateSecurityGroup',
      { GroupName: `${prefix}-group`, GroupDescription: `Check ${prefix}`, VpcId: net.vpcId },
      'groupId',
    );
    return net;
  }

  async dispose(): Promise<void> {
    const { ctx, port } = this;
    const quiet = async (what: string, action: string, params: Record<string, string>) => {
      try {
        const answer = await directEc2(ctx, port, action, params);
        ctx.log(`cleanup ${action} of ${what}: ${'error' in answer ? answer.error : String(answer.status)}`);
      } catch (e) {
        ctx.log(`cleanup of ${what} failed: ${(e as Error).message}`);
      }
    };
    if (this.groupId !== '') await quiet(`the group ${this.groupId}`, 'DeleteSecurityGroup', { GroupId: this.groupId });
    if (this.subnetId !== '') await quiet(`the subnet ${this.subnetId}`, 'DeleteSubnet', { SubnetId: this.subnetId });
    if (this.vpcId !== '') await quiet(`the VPC ${this.vpcId}`, 'DeleteVpc', { VpcId: this.vpcId });
  }
}

/**
 * An enabled symmetric KMS key made directly; its ARN. The API deletes no key at once: the key is scheduled for
 * deletion when the check ends, as the other services' checks leave theirs.
 */
export async function makeKey(ctx: Ctx, port: number): Promise<string> {
  const answer = await directKms(ctx, port, 'CreateKey', { Description: `EmuForge check ${ctx.id}` });
  if ('error' in answer) throw new EnvError(`direct CreateKey: ${answer.error}`);
  if (answer.status !== 200) throw new EnvError(`direct CreateKey answered ${String(answer.status)}`);
  const key = (JSON.parse(answer.body) as { KeyMetadata?: { KeyId?: string; Arn?: string } }).KeyMetadata;
  if (key?.KeyId === undefined || key.Arn === undefined) throw new EnvError('the emulator gave the key no id or ARN');
  const id = key.KeyId;
  ctx.own({
    dispose: async () => {
      const scheduled = await directKms(ctx, port, 'ScheduleKeyDeletion', { KeyId: id, PendingWindowInDays: 7 });
      ctx.log(`direct kms ScheduleKeyDeletion: ${'error' in scheduled ? scheduled.error : String(scheduled.status)}`);
    },
  });
  return key.Arn;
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
  const answer = await lambdaDirect(ctx, port, 'GET', ['2017-03-31', 'tags', arn]);
  expect('error' in answer ? answer.error : answer.status, `direct ListTags ${arn}: ${shownDirect(answer)}`).toBe(200);
  return 'error' in answer ? {} : ((JSON.parse(answer.body) as { Tags?: Record<string, string> }).Tags ?? {});
}

/** A direct `TagResource` of the function `arn`; an `EnvError` when it is refused. */
export async function tagFunctionDirect(ctx: Ctx, port: number, arn: string, tags: Record<string, string>) {
  const answer = await lambdaDirect(ctx, port, 'POST', ['2017-03-31', 'tags', arn], {}, { Tags: tags });
  ctx.log(`direct TagResource ${arn}: ${shownDirect(answer)}`);
  if ('error' in answer || answer.status >= 300) throw new EnvError(`direct TagResource ${arn}: ${shownDirect(answer)}`);
}
