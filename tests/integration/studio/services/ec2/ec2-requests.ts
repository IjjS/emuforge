// What EC2's request checks share (issue 740, design "The request checks"): the loader of Studio's own EC2 modules
// and of the three modules of the area that EC2's, ECS's, RDS's and VPC's fields read, typed by what the checks call
// of them, and what the `ec2-*.requests.spec.ts` files arrange their Given with and compare with that `ec2.ts` does
// not have. Nothing here takes a `page`: a request check has no browser.
//
// A value of the emulator's that a check compares (a state, a zone, a type, a fingerprint) is read through the direct
// calls in the run; this file holds none. An instance is waited for by asking the emulator directly until Studio's own
// `stateKind` gives the kind of a thing at rest for the state it reports, and a volume until Studio's own
// `attachmentChangeConfirmed` is true. It never imports a module of `studio/src` statically
// (`support/request-check.ts`).

import { directIam, directKms } from '../../support/aws-clients-general';
import { EnvError, expect, type Ctx } from '../../support/check';
import type { StudioCode } from '../../support/request-check';
import { checkPrefix } from '../../support/service-screens';
import { waitFor } from '../../support/wait';
import {
  ec2,
  Ec2Seeded,
  instanceDirect,
  instancesDirect,
  items,
  STATE_BOUND_MS,
  textAt,
  world,
  type Answer,
  type DirectInstance,
  type World,
  type Xml,
} from './ec2';

const AREA = 'providers/aws/area';

// ---------------------------------------------------------------------------------------------------------------
// Studio's modules, as the checks call them.
// ---------------------------------------------------------------------------------------------------------------

export interface StudioTag {
  key: string;
  value: string;
}

export interface StudioInstance {
  id: string;
  state: string;
  type?: string;
  imageId?: string;
  keyName?: string;
  zone?: string;
  subnetId?: string;
  vpcId?: string;
  privateIp?: string;
  publicIp?: string;
  groups: { id: string; name?: string }[];
  volumes: { device?: string; volumeId?: string }[];
  tags: StudioTag[];
}

export type InstanceAction = 'start' | 'stop' | 'reboot' | 'terminate';
export type StudioAvailability = { available: true } | { available: false; reason: string };
type StateKind = 'success' | 'stopped' | 'in-progress';

export interface StudioGroup {
  id: string;
  name: string;
  description?: string;
  vpcId?: string;
}

export interface StudioPeer {
  kind: 'ipv4' | 'ipv6' | 'group';
  value: string;
}

export interface StudioRule {
  id: string;
  egress: boolean;
  protocol: string;
  fromPort?: number;
  toPort?: number;
  peer?: StudioPeer;
  description?: string;
}

export interface NewRule {
  egress: boolean;
  protocol: 'tcp' | 'udp' | 'icmp' | 'all';
  fromPort?: number;
  toPort?: number;
  peer: StudioPeer;
  description?: string;
  tags?: readonly StudioTag[];
}

export interface StudioKeyPair {
  name: string;
  id?: string;
  type?: string;
  fingerprint?: string;
}

export interface StudioVolume {
  id: string;
  size?: number;
  type?: string;
  zone?: string;
  state?: string;
  attachments: { instanceId?: string; device?: string; state?: string }[];
}

export interface AttachmentTarget {
  instanceId: string;
  device: string;
}

export interface VolumeSettings {
  type: string;
  size: string;
  iops: string;
  throughput: string;
}

/** A page of the volume lists (`TokenPage`). */
export interface ItemPage<T> {
  items: T[];
  next?: string;
}

/** A page of the choices (`ChoicePage`). */
export interface ChoicePage<T> {
  choices: T[];
  nextToken?: string;
}

export interface VpcChoice {
  id: string;
  name?: string;
  cidr?: string;
  isDefault: boolean;
}

export interface SubnetChoice {
  id: string;
  name?: string;
  zone?: string;
  cidr?: string;
  vpcId?: string;
}

export interface GroupChoice {
  id: string;
  name?: string;
  vpcId?: string;
  description?: string;
}

export interface TypeChoice {
  type: string;
  vcpus?: number;
  memoryMiB?: number;
  architectures: string[];
}

export interface ProfileChoice {
  name: string;
  arn: string;
  roleCount: number;
}

export type InstanceAttributeChange =
  { kind: 'type'; type: string } | { kind: 'groups'; groupIds: string[] } | { kind: 'protection'; enabled: boolean };

export type InstanceContentChange =
  { kind: 'put-tag'; tag: StudioTag } | { kind: 'delete-tag'; key: string } | { kind: 'user-data'; text: string };

/** The request modules of EC2's screens, the functions of theirs that read an answer, and the area's three. */
export interface Api {
  INSTANCES_PAGE_SIZE: number;
  GROUPS_PAGE_SIZE: number;
  VOLUMES_PAGE_SIZE: number;
  CHOICES_PAGE_SIZE: number;
  SECURITY_GROUPS_PAGE_SIZE: number;
  DEFAULT_VOLUME_SETTINGS: VolumeSettings;

  listInstances(
    e: string,
    filters: { state?: string; name?: string },
    token: string | undefined,
    s: AbortSignal,
  ): Promise<{ instances: StudioInstance[]; nextToken?: string }>;
  getInstance(
    e: string,
    id: string,
    s: AbortSignal,
  ): Promise<{ found: true; instance: StudioInstance } | { found: false }>;
  getTerminationProtection(e: string, id: string, s: AbortSignal): Promise<boolean>;
  actOnInstance(e: string, action: InstanceAction, id: string, s: AbortSignal): Promise<void>;
  stateKind(state: string): StateKind | undefined;
  availability(action: InstanceAction, state: string): StudioAvailability;
  launchInstance(
    e: string,
    launch: {
      imageId: string;
      instanceType: string;
      name?: string;
      keyName?: string;
      subnetId?: string;
      securityGroupIds?: readonly string[];
      instanceProfileName?: string;
      userData?: string;
      tags?: readonly StudioTag[];
    },
    s: AbortSignal,
  ): Promise<string>;
  modifyInstanceAttribute(e: string, id: string, change: InstanceAttributeChange, s: AbortSignal): Promise<void>;
  getInstanceUserData(
    e: string,
    id: string,
    s: AbortSignal,
  ): Promise<{ kind: 'text'; text: string } | { kind: 'binary' }>;
  changeInstanceContent(e: string, id: string, change: InstanceContentChange, s: AbortSignal): Promise<void>;

  listImageChoices(
    e: string,
    typed: string | undefined,
    token: string | undefined,
    s: AbortSignal,
  ): Promise<ChoicePage<{ id: string; name?: string; architecture?: string }>>;
  listInstanceTypeChoices(
    e: string,
    typed: string | undefined,
    token: string | undefined,
    s: AbortSignal,
  ): Promise<ChoicePage<TypeChoice>>;
  listInstanceTypeOfferings(e: string, zone: string, s: AbortSignal): Promise<ReadonlySet<string>>;
  getDefaultVpc(e: string, s: AbortSignal): Promise<VpcChoice | undefined>;
  listKeyPairChoices(e: string, s: AbortSignal): Promise<{ name: string; type?: string }[]>;
  instanceProfileChoices(e: string): {
    read(
      at: string,
      typed: string | undefined,
      marker: string | undefined,
      s: AbortSignal,
    ): Promise<{ items: ProfileChoice[]; next?: string }>;
  };

  listKeyPairs(e: string, s: AbortSignal): Promise<StudioKeyPair[]>;
  createKeyPair(
    e: string,
    keyPair: { name: string; type: 'rsa' | 'ed25519'; format: 'pem' | 'ppk'; tags?: readonly StudioTag[] },
    s: AbortSignal,
  ): Promise<{ name: string; privateKey?: string; fingerprint?: string; id?: string }>;
  importKeyPair(e: string, name: string, publicKey: string, s: AbortSignal, tags?: readonly StudioTag[]): Promise<void>;
  deleteKeyPair(e: string, name: string, s: AbortSignal): Promise<void>;

  listSecurityGroups(
    e: string,
    name: string,
    token: string | undefined,
    s: AbortSignal,
  ): Promise<{ groups: StudioGroup[]; nextToken?: string }>;
  getSecurityGroup(
    e: string,
    id: string,
    s: AbortSignal,
  ): Promise<{ found: true; group: StudioGroup } | { found: false }>;
  listSecurityGroupRules(
    e: string,
    groupId: string,
    token: string | undefined,
    s: AbortSignal,
  ): Promise<{ rules: StudioRule[]; nextToken?: string }>;
  deleteSecurityGroup(e: string, id: string, s: AbortSignal): Promise<void>;
  deleteSecurityGroupRule(
    e: string,
    groupId: string,
    rule: { id: string; egress: boolean },
    s: AbortSignal,
  ): Promise<void>;
  createSecurityGroup(
    e: string,
    group: { name: string; description: string; vpcId?: string; tags?: readonly StudioTag[] },
    s: AbortSignal,
  ): Promise<string>;
  addSecurityGroupRule(e: string, groupId: string, rule: NewRule, s: AbortSignal): Promise<void>;
  protocolText(protocol: string): string;
  portRangeText(rule: { protocol: string; fromPort?: number; toPort?: number }): string;

  listVolumes(e: string, token: string | undefined, s: AbortSignal): Promise<ItemPage<StudioVolume>>;
  getVolume(e: string, id: string, s: AbortSignal): Promise<{ found: true; volume: StudioVolume } | { found: false }>;
  listVolumeSnapshots(
    e: string,
    token: string | undefined,
    s: AbortSignal,
  ): Promise<ItemPage<{ id: string; size?: number; volumeId?: string }>>;
  listVolumeInstances(
    e: string,
    zone: string,
    token: string | undefined,
    s: AbortSignal,
  ): Promise<ItemPage<{ id: string; name?: string; state?: string }>>;
  createVolume(
    e: string,
    volume: {
      zone: string;
      size?: number;
      type?: string;
      iops?: number;
      snapshotId?: string;
      encrypted?: boolean;
      kmsKeyId?: string;
      tags?: readonly StudioTag[];
    },
    s: AbortSignal,
  ): Promise<string>;
  attachVolume(e: string, id: string, target: AttachmentTarget, s: AbortSignal): Promise<void>;
  detachVolume(e: string, id: string, target: AttachmentTarget, s: AbortSignal): Promise<void>;
  deleteVolume(e: string, id: string, s: AbortSignal): Promise<void>;
  checkVolumeSettings(
    settings: VolumeSettings,
    snapshotSize: number | undefined,
  ): { errors: Partial<Record<keyof VolumeSettings, string>> };
  attachmentChangeConfirmed(
    volume: StudioVolume,
    change: { action: 'attach' | 'detach'; target: AttachmentTarget },
  ): boolean;

  listVpcChoices(e: string, token: string | undefined, s: AbortSignal): Promise<ChoicePage<VpcChoice>>;
  listSubnetChoices(
    e: string,
    token: string | undefined,
    s: AbortSignal,
    vpcId?: string,
  ): Promise<ChoicePage<SubnetChoice>>;
  listAvailabilityZones(e: string, s: AbortSignal): Promise<string[]>;
  listAvailabilityZoneDetails(e: string, s: AbortSignal): Promise<{ name: string; id?: string }[]>;
  listSecurityGroupChoices(
    e: string,
    filters: { vpcId?: string; name?: string; ids?: readonly string[] },
    token: string | undefined,
    s: AbortSignal,
  ): Promise<ChoicePage<GroupChoice>>;
  readSecurityGroupsById(e: string, ids: readonly string[], s: AbortSignal): Promise<GroupChoice[]>;
}

const MODULES = [
  'services/ec2/api',
  'services/ec2/instance-state',
  'services/ec2/launch-api',
  'services/ec2/choices-api',
  'services/ec2/instance-attribute-api',
  'services/ec2/instance-content-api',
  'services/ec2/instance-profile-choices',
  'services/ec2/key-pair-api',
  'services/ec2/group-api',
  'services/ec2/group-form-api',
  'services/ec2/group-format',
  'services/ec2/volume-api',
  'services/ec2/volume-form',
  'services/ec2/volume-queries',
  'lib/ec2-network-choices',
  'lib/ec2-availability-zones',
  'components/security-group-choices',
];

/** Studio's EC2 modules and the area's three, loaded and read as one. */
export async function ec2Api(studio: StudioCode): Promise<Api> {
  const modules = await Promise.all(MODULES.map((name) => studio.load<object>(`${AREA}/${name}.ts`)));
  return Object.assign({}, ...modules) as Api;
}

/** A list of Studio's tags as a record, to compare with a direct answer's. */
export function record(tags: readonly StudioTag[]): Record<string, string> {
  return Object.fromEntries(tags.map(({ key, value }) => [key, value]));
}

/** Every page of a list of Studio's, by the token each page gave; fails the check when it does not end. */
export async function everyPage<T>(
  read: (token: string | undefined) => Promise<{ items: T[]; next: string | undefined }>,
): Promise<T[]> {
  const found: T[] = [];
  let token: string | undefined;
  for (let pages = 0; pages < 400; pages++) {
    const page = await read(token);
    found.push(...page.items);
    token = page.next;
    if (token === undefined) return found;
  }
  throw new Error('the list gave a next token for 400 pages');
}

/** The two pages a list gives for a Given of more than its page and no more than two: asserts the split, returns both. */
export async function twoPages<T extends { id: string }>(
  what: string,
  size: number,
  read: (token: string | undefined) => Promise<{ items: T[]; next: string | undefined }>,
): Promise<T[]> {
  const first = await read(undefined);
  expect(first.items.length, `${what}: the first page holds a page`).toBe(size);
  expect(first.next, `${what}: the first page gives a token`).toBeTruthy();
  const second = await read(first.next);
  expect(second.items.length, `${what}: the second page holds the rest`).toBeGreaterThan(0);
  expect(second.next, `${what}: the second page gives no token`).toBeUndefined();
  const all = [...first.items, ...second.items];
  expect(new Set(all.map((each) => each.id)).size, `${what}: no item is on both pages`).toBe(all.length);
  return all;
}

/**
 * The pages a list gives for a Given of more than its page: asserts that the first holds a page and gives a token and
 * that no item is given twice, and returns every item, read to the end by the tokens given. The emulator's list of
 * security groups gives a token on the page that holds its last items, so the count of pages is not asserted.
 */
export async function pagesFromAFullFirst<T extends { id: string }>(
  what: string,
  size: number,
  read: (token: string | undefined) => Promise<{ items: T[]; next: string | undefined }>,
): Promise<T[]> {
  const first = await read(undefined);
  expect(first.items.length, `${what}: the first page holds a page`).toBe(size);
  expect(first.next, `${what}: the first page gives a token`).toBeTruthy();
  const rest = await everyPage((token) => read(token ?? first.next));
  expect(rest.length, `${what}: the pages after the first hold the rest`).toBeGreaterThan(0);
  const all = [...first.items, ...rest];
  expect(new Set(all.map((each) => each.id)).size, `${what}: no item is given twice`).toBe(all.length);
  return all;
}

// ---------------------------------------------------------------------------------------------------------------
// What a check makes and asks directly.
// ---------------------------------------------------------------------------------------------------------------

/** A direct action of a Given or of a read a check compares with: an `EnvError` when the emulator refuses it. */
export async function asked(
  ctx: Ctx,
  port: number,
  action: string,
  params: Record<string, string> = {},
): Promise<Answer> {
  const answer = await ec2(ctx, port, action, params);
  if (answer.status !== 200) {
    throw new EnvError(
      `direct ${action} answered ${String(answer.status)} ${answer.code ?? ''} ${answer.message ?? ''}`,
    );
  }
  return answer;
}

/** The first element named `name` anywhere below `node`, depth first. */
export function first(node: Xml | undefined, name: string): Xml | undefined {
  for (const each of node?.children ?? []) {
    if (each.name === name) return each;
    const deeper = first(each, name);
    if (deeper !== undefined) return deeper;
  }
  return undefined;
}

function tagsOf(node: Xml | undefined): Record<string, string> {
  const tags: Record<string, string> = {};
  for (const tag of items(node, 'tagSet')) tags[textAt(tag, 'key') ?? ''] = textAt(tag, 'value') ?? '';
  return tags;
}

/** Every `item` of the `set` of a describe `action`, following `nextToken`. */
export async function everyDirect(
  ctx: Ctx,
  port: number,
  action: string,
  set: string,
  params: Record<string, string> = {},
): Promise<Xml[]> {
  const found: Xml[] = [];
  let token: string | undefined;
  for (let pages = 0; pages < 400; pages++) {
    const answer = await asked(ctx, port, action, { ...params, ...(token === undefined ? {} : { NextToken: token }) });
    found.push(...items(answer.root, set));
    token = textAt(answer.root, 'nextToken');
    if (token === undefined || token === '') return found;
  }
  throw new Error(`direct ${action} gave a next token for 400 pages`);
}

/**
 * The VPCs and subnets a check makes directly, removed when it ends. Made before `seeded`, so that it is removed
 * after the instances and the security groups `Ec2Seeded` removes.
 */
export class Network {
  private readonly vpcs: string[] = [];
  private readonly subnets: string[] = [];

  constructor(
    private readonly ctx: Ctx,
    private readonly port: number,
  ) {
    ctx.own(this);
  }

  /** `CreateVpc cidr`, tagged `Name` = `name`; its id. */
  async vpc(cidr: string, name: string): Promise<string> {
    const answer = await asked(this.ctx, this.port, 'CreateVpc', {
      CidrBlock: cidr,
      'TagSpecification.1.ResourceType': 'vpc',
      'TagSpecification.1.Tag.1.Key': 'Name',
      'TagSpecification.1.Tag.1.Value': name,
    });
    const id = textAt(answer.root, 'vpc', 'vpcId');
    if (id === undefined || id === '') throw new EnvError('the emulator gave the VPC no id');
    this.vpcs.push(id);
    return id;
  }

  /** `CreateSubnet cidr` in `vpcId`, in `zone` when given; its id. */
  async subnet(vpcId: string, cidr: string, zone?: string): Promise<string> {
    const answer = await asked(this.ctx, this.port, 'CreateSubnet', {
      VpcId: vpcId,
      CidrBlock: cidr,
      ...(zone === undefined ? {} : { AvailabilityZone: zone }),
    });
    const id = textAt(answer.root, 'subnet', 'subnetId');
    if (id === undefined || id === '') throw new EnvError('the emulator gave the subnet no id');
    this.subnets.push(id);
    return id;
  }

  async dispose(): Promise<void> {
    // A step per item: one that fails is logged and the rest still go.
    const step = async (action: string, params: Record<string, string>) => {
      try {
        const answer = await ec2(this.ctx, this.port, action, params);
        if (answer.status !== 200) this.ctx.log(`cleanup: ${action} ${JSON.stringify(params)} answered ${String(answer.status)}`);
      } catch (e) {
        this.ctx.log(`cleanup: ${action} ${JSON.stringify(params)} failed: ${(e as Error).message}`);
      }
    };
    for (const id of this.subnets) await step('DeleteSubnet', { SubnetId: id });
    for (const id of this.vpcs) await step('DeleteVpc', { VpcId: id });
  }
}

/** The check's prefix, the default world read directly, and what it makes under the prefix on the run's emulator. */
export async function seeded(
  ctx: Ctx,
  tag: string,
): Promise<{ port: number; prefix: string; seed: Ec2Seeded; world: World }> {
  const prefix = checkPrefix(ctx, tag);
  const defaults = await world(ctx, ctx.emulatorPort);
  return {
    port: ctx.emulatorPort,
    prefix,
    seed: new Ec2Seeded(ctx, ctx.emulatorPort, prefix, defaults),
    world: defaults,
  };
}

/** An id of the form of `held` (its text after the last hyphen turned round) that the check then shows the emulator does not hold. */
export function idNotHeld(held: string): string {
  const cut = held.lastIndexOf('-') + 1;
  const text = held.slice(cut);
  const turned = [...text].reverse().join('');
  return held.slice(0, cut) + (turned === text ? `${text.slice(1)}${text.startsWith('0') ? '1' : '0'}` : turned);
}

/** The names of the Availability Zones the emulator lists, with their ids. */
export async function zonesDirect(ctx: Ctx, port: number): Promise<{ name: string; id: string | undefined }[]> {
  const answer = await asked(ctx, port, 'DescribeAvailabilityZones');
  return items(answer.root, 'availabilityZoneInfo').map((zone) => ({
    name: textAt(zone, 'zoneName') ?? '',
    id: textAt(zone, 'zoneId'),
  }));
}

/** The tags of the one thing a describe `action` answers for `params`, found by the name of its element's `set`. */
export async function tagsDirect(
  ctx: Ctx,
  port: number,
  action: string,
  set: string,
  params: Record<string, string>,
): Promise<Record<string, string>> {
  return tagsOf(items((await asked(ctx, port, action, params)).root, set)[0]);
}

/** What `DescribeInstanceAttribute` answers for `attribute` of the instance `id`: the text of its `value`. */
export async function attributeDirect(
  ctx: Ctx,
  port: number,
  id: string,
  attribute: string,
): Promise<string | undefined> {
  const answer = await asked(ctx, port, 'DescribeInstanceAttribute', { InstanceId: id, Attribute: attribute });
  return textAt(first(answer.root, attribute), 'value');
}

/** The ARN of the instance profile the emulator reports on the instance `id`. */
export async function instanceProfileDirect(ctx: Ctx, port: number, id: string): Promise<string | undefined> {
  const answer = await asked(ctx, port, 'DescribeInstances', { 'InstanceId.1': id });
  return textAt(first(answer.root, 'iamInstanceProfile'), 'arn');
}

/** The instance `id`, which the check's Given made; an `EnvError` when the emulator reports none. */
export async function held(ctx: Ctx, port: number, id: string): Promise<DirectInstance> {
  const instance = await instanceDirect(ctx, port, id);
  if (instance === null) throw new EnvError(`the emulator reports no instance ${id}`);
  return instance;
}

/**
 * The instance `id` once the emulator reports it at rest: Studio's `stateKind` gives a kind, and not the one of a
 * thing in progress, for its state; and, when `otherThan` is given, with another state than that one (the state
 * before an action that moves it). An `Error` when the bound passes: the action did not take.
 */
export async function instanceAtRest(
  ctx: Ctx,
  port: number,
  api: Pick<Api, 'stateKind'>,
  id: string,
  otherThan?: string,
): Promise<DirectInstance> {
  const found = await waitFor(STATE_BOUND_MS, async () => {
    const instance = await instanceDirect(ctx, port, id);
    if (instance === null || instance.state === otherThan) return undefined;
    const kind = api.stateKind(instance.state);
    return kind !== undefined && kind !== 'in-progress' ? instance : undefined;
  });
  if (found === undefined) {
    throw new Error(`the instance ${id} did not come to rest${otherThan === undefined ? '' : ' with another state'}`);
  }
  return found;
}

/**
 * Terminates, when the check ends, the instances whose ids the check pushes into the list it gets back: the ones a
 * check launches through Studio, which may carry no name under the prefix. Called after `seeded`, so it runs first.
 */
export function ownInstances(ctx: Ctx, port: number, api: Pick<Api, 'stateKind' | 'availability'>): string[] {
  const ids: string[] = [];
  ctx.own({
    dispose: async () => {
      for (const id of ids) {
        try {
          const before = await instanceDirect(ctx, port, id);
          if (before === null || !api.availability('terminate', before.state).available) continue;
          await ec2(ctx, port, 'ModifyInstanceAttribute', { InstanceId: id, 'DisableApiTermination.Value': 'false' });
          await ec2(ctx, port, 'TerminateInstances', { 'InstanceId.1': id });
          await instanceAtRest(ctx, port, api, id, before.state);
        } catch (e) {
          ctx.log(`cleanup of the instance ${id} failed: ${(e as Error).message}`);
        }
      }
    },
  });
  return ids;
}

// --- Volumes, snapshots, keys, profiles ---

export interface DirectVolume {
  id: string;
  state: string | undefined;
  zone: string | undefined;
  size: string | undefined;
  type: string | undefined;
  iops: string | undefined;
  snapshotId: string | undefined;
  encrypted: string | undefined;
  kmsKeyId: string | undefined;
  attachments: { instanceId: string | undefined; device: string | undefined }[];
}

function volumeOf(node: Xml): DirectVolume {
  const present = (value: string | undefined) => (value === undefined || value === '' ? undefined : value);
  return {
    id: textAt(node, 'volumeId') ?? '',
    state: textAt(node, 'status'),
    zone: textAt(node, 'availabilityZone'),
    size: textAt(node, 'size'),
    type: textAt(node, 'volumeType'),
    iops: present(textAt(node, 'iops')),
    snapshotId: present(textAt(node, 'snapshotId')),
    encrypted: textAt(node, 'encrypted'),
    kmsKeyId: present(textAt(node, 'kmsKeyId')),
    attachments: items(node, 'attachmentSet').map((each) => ({
      instanceId: textAt(each, 'instanceId'),
      device: textAt(each, 'device'),
    })),
  };
}

/** The volume `id` as `DescribeVolumes` gives it; `null` when the emulator holds none. */
export async function volumeDirect(ctx: Ctx, port: number, id: string): Promise<DirectVolume | null> {
  const answer = await ec2(ctx, port, 'DescribeVolumes', { 'Filter.1.Name': 'volume-id', 'Filter.1.Value.1': id });
  if (answer.status !== 200) throw new Error(`direct DescribeVolumes ${id} answered ${String(answer.status)}`);
  const node = items(answer.root, 'volumeSet')[0];
  return node === undefined ? null : volumeOf(node);
}

/**
 * Removes, when the check ends, the volumes whose ids the check pushes into the list it gets back, detaching one
 * that is attached, and the boot volumes of the instances named under `prefix`, which it reads before `Ec2Seeded`
 * terminates them. Call it before `seeded` and call `noteBootVolumes` of what it returns after: the order of
 * cleanup is the reverse of the order of owning.
 */
export function ownVolumes(ctx: Ctx, port: number): { ids: string[]; noteBootVolumes(prefix: string): void } {
  const ids: string[] = [];
  const remove = async (id: string) => {
    const volume = await volumeDirect(ctx, port, id);
    if (volume === null) return;
    if (volume.attachments.length > 0) await ec2(ctx, port, 'DetachVolume', { VolumeId: id });
    // A volume is deleted once it is free: the deletion is asked until the emulator takes it or holds no such volume.
    const gone = await waitFor(STATE_BOUND_MS, async () => {
      if ((await volumeDirect(ctx, port, id)) === null) return true;
      await ec2(ctx, port, 'DeleteVolume', { VolumeId: id });
      return (await volumeDirect(ctx, port, id)) === null ? true : undefined;
    });
    if (gone !== true) ctx.log(`cleanup: the volume ${id} is still held`);
  };
  ctx.own({
    dispose: async () => {
      for (const id of ids) {
        try {
          await remove(id);
        } catch (e) {
          ctx.log(`cleanup of the volume ${id} failed: ${(e as Error).message}`);
        }
      }
    },
  });
  return {
    ids,
    noteBootVolumes(prefix: string): void {
      ctx.own({
        dispose: async () => {
          for (const instance of await instancesDirect(ctx, port, { 'tag:Name': `${prefix}*` })) {
            for (const mapping of instance.volumes) if (mapping.volumeId !== '') ids.push(mapping.volumeId);
          }
        },
      });
    },
  };
}

/** `CreateVolume` directly with `params`; its id. The caller pushes it into the list of `ownVolumes`. */
export async function makeVolume(ctx: Ctx, port: number, params: Record<string, string>): Promise<string> {
  const id = textAt((await asked(ctx, port, 'CreateVolume', params)).root, 'volumeId');
  if (id === undefined || id === '') throw new EnvError('the emulator gave the volume no id');
  return id;
}

/** `CreateSnapshot` of `volumeId` directly, removed when the check ends; its id. */
export async function makeSnapshot(ctx: Ctx, port: number, volumeId: string): Promise<string> {
  const id = textAt((await asked(ctx, port, 'CreateSnapshot', { VolumeId: volumeId })).root, 'snapshotId');
  if (id === undefined || id === '') throw new EnvError('the emulator gave the snapshot no id');
  ctx.own({ dispose: async () => void (await ec2(ctx, port, 'DeleteSnapshot', { SnapshotId: id })) });
  return id;
}

/**
 * A symmetric KMS key made directly. The API deletes no key at once: the key is scheduled for deletion when the check
 * ends, as the other services' checks leave theirs.
 */
export async function makeKey(ctx: Ctx, port: number): Promise<{ id: string; arn: string }> {
  const answer = await directKms(ctx, port, 'CreateKey', { Description: `EmuForge check ${ctx.id}` });
  if ('error' in answer) throw new EnvError(`direct CreateKey: ${answer.error}`);
  if (answer.status !== 200) throw new EnvError(`direct CreateKey answered ${String(answer.status)}`);
  const made = (JSON.parse(answer.body) as { KeyMetadata?: { KeyId?: string; Arn?: string } }).KeyMetadata;
  if (made?.KeyId === undefined || made.Arn === undefined) throw new EnvError('the emulator gave the key no id or ARN');
  const id = made.KeyId;
  ctx.own({
    dispose: async () => {
      const scheduled = await directKms(ctx, port, 'ScheduleKeyDeletion', { KeyId: id, PendingWindowInDays: 7 });
      ctx.log(`direct kms ScheduleKeyDeletion: ${'error' in scheduled ? scheduled.error : String(scheduled.status)}`);
    },
  });
  return { id, arn: made.Arn };
}

/** An instance profile `name` with one role `name`-role, made directly and removed when the check ends; its ARN. */
export async function makeProfile(ctx: Ctx, port: number, name: string): Promise<string> {
  const role = `${name}-role`;
  const iam = async (action: string, params: Record<string, string>, must = true) => {
    const answer = await directIam(ctx, port, action, params);
    if ('error' in answer) throw new EnvError(`direct ${action}: ${answer.error}`);
    ctx.log(`direct iam ${action}: status ${String(answer.status)}`);
    if (must && answer.status !== 200) throw new EnvError(`direct ${action} answered ${String(answer.status)}`);
    return answer.body;
  };
  ctx.own({
    dispose: async () => {
      await iam('RemoveRoleFromInstanceProfile', { InstanceProfileName: name, RoleName: role }, false);
      await iam('DeleteInstanceProfile', { InstanceProfileName: name }, false);
      await iam('DeleteRole', { RoleName: role }, false);
    },
  });
  await iam('CreateRole', {
    RoleName: role,
    AssumeRolePolicyDocument: JSON.stringify({
      Version: '2012-10-17',
      Statement: [{ Effect: 'Allow', Principal: { Service: 'ec2.amazonaws.com' }, Action: 'sts:AssumeRole' }],
    }),
  });
  await iam('CreateInstanceProfile', { InstanceProfileName: name });
  await iam('AddRoleToInstanceProfile', { InstanceProfileName: name, RoleName: role });
  const arn = /<Arn>([^<]*:instance-profile\/[^<]*)<\/Arn>/.exec(
    await iam('GetInstanceProfile', { InstanceProfileName: name }),
  )?.[1];
  if (arn === undefined) throw new EnvError(`a direct GetInstanceProfile gives no ARN of ${name}`);
  return arn;
}
