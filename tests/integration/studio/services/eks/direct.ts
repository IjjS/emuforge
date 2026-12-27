import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Agent } from 'node:https';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import { CloudFormation, StackStatus } from '@aws-sdk/client-cloudformation';
import { CloudWatchLogs } from '@aws-sdk/client-cloudwatch-logs';
import { EC2 } from '@aws-sdk/client-ec2';
import {
  EKS,
  ClusterStatus,
  UpdateStatus,
  VersionStatus,
  ResourceNotFoundException,
  type CreateClusterRequest,
} from '@aws-sdk/client-eks';
import { IAM } from '@aws-sdk/client-iam';
import { KMS } from '@aws-sdk/client-kms';
import { Outposts } from '@aws-sdk/client-outposts';
import { type Ctx, EnvError, expect } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';
import { waitFor } from '../../support/wait';

export async function until<T>(what: string, read: () => Promise<T | undefined>) {
  const result = await waitFor(60000, read);
  if (result === undefined) throw new Error('Did not observe ' + what);
  return result;
}

// Allocate distinct /64s within the IPv6 range assigned to this VPC.
function subnetBlock(block: string, index: number) {
  const [address, bits] = block.split('/');
  const [head, tail] = address.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const words = [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
  if (Number(bits) > 64 || index >= 2 ** (64 - Number(bits))) throw new EnvError('Insufficient VPC address space');
  words[3] = (parseInt(words[3], 16) + index).toString(16);
  return words.slice(0, 4).join(':') + '::/64';
}
export type World = ReturnType<typeof world>;
export function world(ctx: Ctx, port = ctx.emulatorPort) {
  const dir = emulatorDir(ctx.home, port);
  const files = readEmulatorFiles(dir);
  if (!files) throw new EnvError('Missing emulator files');
  const ca = readFileSync(dir + '/ca.pem');
  const options = () => ({
    region: 'us-east-1',
    endpoint: 'https://127.0.0.1:' + port,
    maxAttempts: 1,
    credentials: { accessKeyId: files.accessKeyId, secretAccessKey: files.secretAccessKey },
    requestHandler: new NodeHttpHandler({ httpsAgent: new Agent({ ca }) }),
  });
  const eks = new EKS(options()),
    ec2 = new EC2(options()),
    iam = new IAM(options()),
    logs = new CloudWatchLogs(options());
  const kms = new KMS(options()),
    outposts = new Outposts(options());
  ctx.own({
    dispose: async () => {
      for (const client of [eks, ec2, iam, logs, kms, outposts]) client.destroy();
    },
  });
  function own(remove: () => Promise<unknown>) {
    ctx.own({
      dispose: async () => {
        await remove();
      },
    });
  }
  const name = 'efit-' + randomUUID().slice(0, 16);
  async function role(suffix = 'cluster', principal = 'eks') {
    const RoleName = name + '-' + suffix;
    const { Role } = await iam.createRole({
      RoleName,
      Description: RoleName,
      Path: '/local/',
      AssumeRolePolicyDocument: JSON.stringify({
        Version: '2012-10-17',
        Statement: [
          { Effect: 'Allow', Principal: { Service: principal + '.amazonaws.com' }, Action: 'sts:AssumeRole' },
        ],
      }),
    });
    let removed = false;
    async function remove() {
      if (!removed) {
        await iam.deleteRole({ RoleName });
        removed = true;
      }
    }
    own(remove);
    return { ...Role!, remove };
  }
  async function group(VpcId: string, suffix = 'app') {
    const GroupName = name + '-' + suffix;
    const { GroupId } = await ec2.createSecurityGroup({ VpcId, GroupName, Description: GroupName });
    own(() => ec2.deleteSecurityGroup({ GroupId }));
    return GroupId!;
  }
  async function network(suffix = 'net', dual = false) {
    const label = name + '-' + suffix;
    const { Vpc } = await ec2.createVpc({ CidrBlock: '10.40.0.0/16', AmazonProvidedIpv6CidrBlock: dual || undefined });
    const VpcId = Vpc!.VpcId!;
    own(() => ec2.deleteVpc({ VpcId }));
    const block = dual
      ? await until(
          'VPC IPv6 block',
          async () =>
            (await ec2.describeVpcs({ VpcIds: [VpcId] })).Vpcs?.[0].Ipv6CidrBlockAssociationSet?.[0]?.Ipv6CidrBlock,
        )
      : undefined;
    const subnetIds: string[] = [];
    for (const [i, zone] of ['a', 'b', 'a'].entries()) {
      const { Subnet } = await ec2.createSubnet({
        VpcId,
        CidrBlock: '10.40.' + i + '.0/24',
        AvailabilityZone: 'us-east-1' + zone,
        Ipv6CidrBlock: block ? subnetBlock(block, i) : undefined,
      });
      const SubnetId = Subnet!.SubnetId!;
      own(() => ec2.deleteSubnet({ SubnetId }));
      subnetIds.push(SubnetId);
    }
    await ec2.createTags({ Resources: [VpcId, ...subnetIds], Tags: [{ Key: 'Name', Value: label }] });
    return { VpcId, subnetIds, label };
  }
  async function base(dual = false) {
    const { Arn: roleArn } = await role();
    const { VpcId, subnetIds } = await network('net', dual);
    const input = { name, roleArn: roleArn!, resourcesVpcConfig: { subnetIds: subnetIds.slice(0, 2) } };
    return { input, VpcId, subnetIds };
  }
  async function read(target = name) {
    try {
      return (await eks.describeCluster({ name: target })).cluster;
    } catch (e) {
      if (e instanceof ResourceNotFoundException) return undefined;
      throw e;
    }
  }
  const active = (target = name) =>
    until('active ' + target, async () => {
      const c = await read(target);
      return c?.status === ClusterStatus.ACTIVE ? c : undefined;
    });
  const gone = (target = name) => until('absence of ' + target, async () => ((await read(target)) ? undefined : true));
  async function settled(id: string, target = name) {
    expect(id).toBeTruthy();
    return until('settled update ' + id, async () => {
      const { update } = await eks.describeUpdate({ name: target, updateId: id });
      return update?.status === UpdateStatus.IN_PROGRESS ? undefined : update;
    });
  }
  async function success(id: string, target = name) {
    const u = await settled(id, target);
    expect(u.id).toBe(id);
    expect(u.status).toBe(UpdateStatus.SUCCESSFUL);
    return u;
  }
  function track(target = name) {
    own(async () => {
      const logGroupName = '/aws/eks/' + target + '/cluster';
      const { logGroups } = await logs.describeLogGroups({ logGroupNamePrefix: logGroupName });
      if (logGroups?.some((g) => g.logGroupName === logGroupName)) await logs.deleteLogGroup({ logGroupName });
    });
    own(async () => {
      const c = await read(target);
      if (!c) return;
      if (c.status !== ClusterStatus.DELETING) {
        if (c.connectorConfig) await eks.deregisterCluster({ name: target });
        else {
          if ((await active(target)).deletionProtection) {
            const { update } = await eks.updateClusterConfig({ name: target, deletionProtection: false });
            await success(update!.id!, target);
            await active(target);
          }
          await eks.deleteCluster({ name: target });
        }
      }
      await gone(target);
    });
  }
  async function seed(input: CreateClusterRequest) {
    track(input.name);
    await eks.createCluster(input);
    return active(input.name);
  }
  async function registration(target = name) {
    const { Arn, remove } = await role('ssm', 'ssm');
    track(target);
    return { input: { name: target, connectorConfig: { roleArn: Arn!, provider: 'OTHER' as const } }, remove };
  }
  async function register(tags: Record<string, string>, target = name) {
    const { input } = await registration(target);
    await eks.registerCluster({ ...input, tags });
    return (await read(target))!;
  }
  async function versions() {
    const all = [];
    let nextToken: string | undefined;
    do {
      const page = await eks.describeClusterVersions({ nextToken });
      all.push(...page.clusterVersions!);
      nextToken = page.nextToken;
    } while (nextToken);
    const supported = all.filter((v) => v.versionStatus !== VersionStatus.UNSUPPORTED);
    const neighbor = (v: string, step: number) =>
      supported.find((x) => x.clusterVersion === v.split('.')[0] + '.' + (Number(v.split('.')[1]) + step));
    const current = supported.find(
      (v) =>
        v.versionStatus === VersionStatus.STANDARD_SUPPORT &&
        neighbor(v.clusterVersion!, 1) &&
        neighbor(v.clusterVersion!, -1)?.versionStatus === VersionStatus.STANDARD_SUPPORT &&
        v.controlPlaneScalingTiers?.length,
    );
    if (!current) throw new EnvError('No standard version with adjacent standard minors and tiers');
    const version = current.clusterVersion!;
    return {
      all,
      version,
      previous: neighbor(version, -1)!.clusterVersion!,
      next: neighbor(version, 1)!.clusterVersion!,
      tier: current.controlPlaneScalingTiers![0].tierName!,
    };
  }
  // KMS deletion is scheduled. The owning emulator is the lifetime of these fixtures.
  async function key() {
    const { KeyMetadata } = await kms.createKey({ Description: name });
    return KeyMetadata!;
  }
  async function outpost() {
    const { Site } = await outposts.createSite({ Name: name });
    const { Outpost } = await outposts.createOutpost({
      Name: name,
      SiteId: Site!.SiteId!,
      AvailabilityZone: 'us-east-1a',
      SupportedHardwareType: 'RACK',
    });
    return Outpost!;
  }
  // CloudFormation adds system tags which cannot be created by an end user through EKS.
  async function stacked() {
    const { input } = await base();
    const cf = new CloudFormation(options());
    own(async () => cf.destroy());
    const StackName = name + '-stack';
    const Properties = {
      RoleArn: input.roleArn,
      ResourcesVpcConfig: { SubnetIds: input.resourcesVpcConfig.subnetIds },
      Tags: [{ Key: 'origin', Value: name }],
    };
    await cf.createStack({
      StackName,
      TemplateBody: JSON.stringify({ Resources: { Cluster: { Type: 'AWS::EKS::Cluster', Properties } } }),
    });
    let target: string | undefined;
    own(async () => {
      await cf.deleteStack({ StackName });
      if (target) await gone(target);
    });
    await until('stack creation', async () => {
      const status = (await cf.describeStacks({ StackName })).Stacks?.[0].StackStatus;
      if (status === StackStatus.CREATE_IN_PROGRESS) return undefined;
      expect(status).toBe(StackStatus.CREATE_COMPLETE);
      return true;
    });
    target = (await cf.describeStackResources({ StackName })).StackResources?.[0].PhysicalResourceId;
    if (!target) throw new EnvError('Missing stack cluster');
    const cluster = await active(target);
    await eks.tagResource({ resourceArn: cluster.arn!, tags: { blank: '' } });
    return active(target);
  }
  async function placement() {
    await ec2.createPlacementGroup({ GroupName: name, Strategy: 'spread' });
    own(() => ec2.deletePlacementGroup({ GroupName: name }));
    return name;
  }
  return {
    name,
    eks,
    ec2,
    iam,
    kms,
    outposts,
    own,
    role,
    group,
    network,
    base,
    read,
    active,
    gone,
    settled,
    success,
    track,
    seed,
    registration,
    register,
    versions,
    key,
    outpost,
    placement,
    stacked,
  };
}
