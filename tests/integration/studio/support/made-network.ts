// A VPC of a check's own with its subnets and one security group (issue 680: Lambda's and ECS's forms choose a
// function's and a service's network from what the emulator holds). Nothing here takes a `page`.
//
// A `MadeNetwork` is made BEFORE what the check places in it (its service's seed), so it is disposed of after it:
// the functions and services in its subnets are gone by then.

import { directEc2 } from './aws-clients-general';
import { EnvError, type Ctx } from './check';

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
export class MadeNetwork {
  vpcId = '';
  subnetIds: string[] = [];
  groupId = '';

  private constructor(
    private readonly ctx: Ctx,
    private readonly port: number,
  ) {
    ctx.own(this);
  }

  static async make(ctx: Ctx, port: number, name: string, second: number, subnets: number): Promise<MadeNetwork> {
    const net = new MadeNetwork(ctx, port);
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
