// What the checks of issue 680 make outside for ECS's create-service form (test-criteria/ecs.md): a VPC of the
// check's own with its subnets and one security group. Nothing here takes a `page`.
//
// An `EcsNetwork` is made BEFORE the check's `EcsSeeded`, so it is disposed of after it: the services placed in its
// subnets are gone by then.

import { directEc2 } from '../../support/aws-clients-general';
import { EnvError, type Ctx } from '../../support/check';

async function made(ctx: Ctx, port: number, action: string, params: Record<string, string>, id: string) {
  const answer = await directEc2(ctx, port, action, params);
  if ('error' in answer) throw new EnvError(`direct ${action}: ${answer.error}`);
  ctx.log(`direct ec2 ${action}: status ${String(answer.status)}`);
  const found = new RegExp(`<${id}>([^<]+)</${id}>`).exec(answer.body)?.[1];
  if (answer.status !== 200 || found === undefined) {
    throw new EnvError(`direct ${action} answered ${String(answer.status)} with no ${id}`);
  }
  return found;
}

/**
 * A VPC `10.<second>.0.0/16` with `subnets` subnets and one security group `<name>`, removed when the check ends.
 */
export class EcsNetwork {
  vpcId = '';
  subnetIds: string[] = [];
  groupId = '';

  private constructor(
    private readonly ctx: Ctx,
    private readonly port: number,
  ) {
    ctx.own(this);
  }

  static async make(ctx: Ctx, port: number, name: string, second: number, subnets: number): Promise<EcsNetwork> {
    const net = new EcsNetwork(ctx, port);
    net.vpcId = await made(ctx, port, 'CreateVpc', { CidrBlock: `10.${String(second)}.0.0/16` }, 'vpcId');
    for (let index = 1; index <= subnets; index++) {
      net.subnetIds.push(
        await made(
          ctx,
          port,
          'CreateSubnet',
          { VpcId: net.vpcId, CidrBlock: `10.${String(second)}.${String(index)}.0/24` },
          'subnetId',
        ),
      );
    }
    net.groupId = await made(
      ctx,
      port,
      'CreateSecurityGroup',
      { GroupName: name, GroupDescription: `Check ${name}`, VpcId: net.vpcId },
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
    for (const subnet of this.subnetIds) await quiet(`the subnet ${subnet}`, 'DeleteSubnet', { SubnetId: subnet });
    if (this.vpcId !== '') await quiet(`the VPC ${this.vpcId}`, 'DeleteVpc', { VpcId: this.vpcId });
  }
}
