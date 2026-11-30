// What VPC's request checks share (issue 740, design "The request checks"): the loaders of Studio's own VPC modules,
// typed by what the checks call of them, and the direct calls the `vpc-*.requests.spec.ts` files arrange their Given
// with and compare with that `vpc.ts` does not have. Nothing here takes a `page`: a request check has no browser.
//
// A value of the emulator's that a check compares (a state, a zone, a token) is read through the direct calls in the
// run; this file holds none. It never imports a module of `studio/src` statically (`support/request-check.ts`).

import { EnvError, expect, type Ctx } from '../../support/check';
import type { StudioCode } from '../../support/request-check';
import { checkPrefix } from '../../support/service-screens';
import { waitFor } from '../../support/wait';
import { ec2, items, textAt, VpcSeeded, type Answer, type Xml } from './vpc';

const VPC = 'providers/aws/area/services/vpc';

// ---------------------------------------------------------------------------------------------------------------
// Studio's modules, as the checks call them.
// ---------------------------------------------------------------------------------------------------------------

export interface StudioTag {
  key: string;
  value: string;
}

export interface StudioVpc {
  id: string;
  state: string;
  cidr?: string;
  cidrs: string[];
  isDefault: boolean;
  tags: StudioTag[];
}

export interface StudioSubnet {
  id: string;
  arn?: string;
  state: string;
  vpcId?: string;
  cidr?: string;
  zone?: string;
  freeAddresses?: number;
  isDefault: boolean;
  publicAddresses: boolean;
  tags: StudioTag[];
}

export interface StudioRoute {
  destination?: { kind: string; value: string };
  target?: string;
  state?: string;
}

export interface StudioAssociation {
  id: string;
  subnetId?: string;
  main: boolean;
}

export interface StudioRouteTable {
  id: string;
  vpcId?: string;
  main: boolean;
  routes: StudioRoute[];
  associations: StudioAssociation[];
  subnetCount: number;
  tags: StudioTag[];
}

export interface StudioGateway {
  id: string;
  vpcId?: string;
  tags: StudioTag[];
}

export interface StudioPage<T> {
  items: T[];
  nextToken?: string;
}

export type StudioRead<T> = { found: true; value: T } | { found: false };

/** `api.ts`: the reads of the four resources. */
export interface Api {
  PAGE_SIZE: number;
  listVpcs(e: string, filters: { name?: string }, token: string | undefined, s: AbortSignal): Promise<StudioPage<StudioVpc>>;
  getVpc(e: string, id: string, s: AbortSignal): Promise<StudioRead<StudioVpc>>;
  getDnsSetting(e: string, id: string, setting: 'enableDnsSupport' | 'enableDnsHostnames', s: AbortSignal): Promise<boolean>;
  listSubnets(
    e: string,
    filters: { name?: string; vpcId?: string },
    token: string | undefined,
    s: AbortSignal,
  ): Promise<StudioPage<StudioSubnet>>;
  getSubnet(e: string, id: string, s: AbortSignal): Promise<StudioRead<StudioSubnet>>;
  listRouteTables(
    e: string,
    filters: { name?: string; vpcId?: string; subnetId?: string; main?: boolean },
    token: string | undefined,
    s: AbortSignal,
  ): Promise<StudioPage<StudioRouteTable>>;
  getRouteTable(e: string, id: string, s: AbortSignal): Promise<StudioRead<StudioRouteTable>>;
  listInternetGateways(
    e: string,
    filters: { name?: string; vpcId?: string },
    token: string | undefined,
    s: AbortSignal,
  ): Promise<StudioPage<StudioGateway>>;
  getInternetGateway(e: string, id: string, s: AbortSignal): Promise<StudioRead<StudioGateway>>;
}

/** The five change modules, as one. */
export interface Changes {
  createVpc(e: string, vpc: { cidr: string; name?: string; tags?: StudioTag[] }, s: AbortSignal): Promise<string>;
  deleteVpc(e: string, id: string, s: AbortSignal): Promise<void>;
  createSubnet(
    e: string,
    subnet: { vpcId: string; cidr: string; zone?: string; name?: string; tags?: StudioTag[] },
    s: AbortSignal,
  ): Promise<string>;
  setPublicAddresses(e: string, id: string, on: boolean, s: AbortSignal): Promise<void>;
  deleteSubnet(e: string, id: string, s: AbortSignal): Promise<void>;
  createRouteTable(e: string, table: { vpcId: string; name?: string; tags?: StudioTag[] }, s: AbortSignal): Promise<string>;
  deleteRouteTable(e: string, id: string, s: AbortSignal): Promise<void>;
  createRoute(
    e: string,
    route: { routeTableId: string; destination: string; target: { kind: string; id: string } },
    s: AbortSignal,
  ): Promise<void>;
  deleteRoute(e: string, routeTableId: string, destination: string, s: AbortSignal): Promise<void>;
  associateSubnet(e: string, routeTableId: string, subnetId: string, s: AbortSignal): Promise<string>;
  disassociateSubnet(e: string, associationId: string, s: AbortSignal): Promise<void>;
  createInternetGateway(e: string, gateway: { name?: string; tags?: StudioTag[] }, s: AbortSignal): Promise<string>;
  attachInternetGateway(e: string, id: string, vpcId: string, s: AbortSignal): Promise<void>;
  detachInternetGateway(e: string, id: string, vpcId: string, s: AbortSignal): Promise<void>;
  deleteInternetGateway(e: string, id: string, s: AbortSignal): Promise<void>;
}

export interface StudioTarget {
  id: string;
  description: string;
}

/** `route-targets.ts`: the kinds of a route's target and the choices of one kind. */
export interface RouteTargets {
  ROUTE_TARGET_KINDS: Record<string, unknown>;
  routeTargetChoices(
    endpoint: string | undefined,
    vpcId: string,
    kind: string,
  ): {
    read(
      at: string,
      text: string,
      token: string | undefined,
      signal: AbortSignal,
    ): Promise<{ items: StudioTarget[]; next?: string }>;
  };
}

export const vpcApi = (studio: StudioCode) => studio.load<Api>(`${VPC}/api.ts`);

export async function vpcChanges(studio: StudioCode): Promise<Changes> {
  const modules = await Promise.all(
    ['vpc-changes-api', 'subnet-changes-api', 'route-table-changes-api', 'route-changes-api', 'gateway-changes-api'].map(
      (name) => studio.load(`${VPC}/${name}.ts`),
    ),
  );
  return Object.assign({}, ...modules) as Changes;
}

export const routeTargets = (studio: StudioCode) => studio.load<RouteTargets>(`${VPC}/route-targets.ts`);

/** `nameOf` of the area's EC2 client: the value of the tag `Name`, as the screens show a name. */
export async function nameReader(studio: StudioCode): Promise<(tags: readonly StudioTag[]) => string | undefined> {
  const lib = await studio.load<{ nameOf(tags: readonly StudioTag[]): string | undefined }>(
    'providers/aws/area/lib/ec2-client.ts',
  );
  return lib.nameOf;
}

/** Studio's tags as the direct calls give them: a record by key. */
export function record(tags: readonly StudioTag[]): Record<string, string> {
  return Object.fromEntries(tags.map((tag) => [tag.key, tag.value]));
}

/** Every page of a list of Studio's, by the token each page gave; fails the check when it does not end. */
export async function everyPage<T>(read: (token: string | undefined) => Promise<StudioPage<T>>): Promise<T[]> {
  const found: T[] = [];
  let token: string | undefined;
  for (let pages = 0; pages < 200; pages++) {
    const page = await read(token);
    found.push(...page.items);
    token = page.nextToken;
    if (token === undefined) return found;
  }
  throw new Error('the list gave a next token for 200 pages');
}

/** The two pages a list gives for a Given of one more than its page: asserts the split and returns both. */
export async function twoPages<T extends { id: string }>(
  what: string,
  size: number,
  read: (token: string | undefined) => Promise<StudioPage<T>>,
): Promise<T[]> {
  const first = await read(undefined);
  expect(first.items.length, `${what}: the first page holds a page`).toBe(size);
  expect(first.nextToken, `${what}: the first page gives a token`).toBeTruthy();
  const second = await read(first.nextToken);
  expect(second.items.length, `${what}: the second page holds the rest`).toBeGreaterThan(0);
  expect(second.nextToken, `${what}: the second page gives no token`).toBeUndefined();
  const all = [...first.items, ...second.items];
  expect(new Set(all.map((each) => each.id)).size, `${what}: no item is on both pages`).toBe(all.length);
  return all;
}

// ---------------------------------------------------------------------------------------------------------------
// What a check makes and asks directly.
// ---------------------------------------------------------------------------------------------------------------

/** The check's prefix and what it makes under it on the run's emulator. */
export function seeded(ctx: Ctx, tag: string): { port: number; prefix: string; seed: VpcSeeded } {
  const prefix = checkPrefix(ctx, tag);
  return { port: ctx.emulatorPort, prefix, seed: new VpcSeeded(ctx, ctx.emulatorPort, prefix) };
}

/** A direct action of a Given or of a read a check compares with: an `EnvError` when the emulator refuses it. */
export async function asked(ctx: Ctx, port: number, action: string, params: Record<string, string> = {}): Promise<Answer> {
  const answer = await ec2(ctx, port, action, params);
  if (answer.status !== 200) {
    throw new EnvError(`direct ${action} answered ${String(answer.status)} ${answer.code ?? ''} ${answer.message ?? ''}`);
  }
  return answer;
}

/** `count` of a kind made one after the other; their ids in the order made. */
export async function fill(count: number, make: (index: number) => Promise<string>): Promise<string[]> {
  const ids: string[] = [];
  for (let index = 0; index < count; index++) ids.push(await make(index));
  return ids;
}

/** An id of the form of `held` (its text after the last hyphen turned round) that the check then shows the emulator does not hold. */
export function idNotHeld(held: string): string {
  const cut = held.lastIndexOf('-') + 1;
  const text = held.slice(cut);
  const turned = [...text].reverse().join('');
  return held.slice(0, cut) + (turned === text ? `${text.slice(1)}${text.startsWith('0') ? '1' : '0'}` : turned);
}

/** The names of the Availability Zones the emulator lists. */
export async function zonesDirect(ctx: Ctx, port: number): Promise<string[]> {
  const answer = await asked(ctx, port, 'DescribeAvailabilityZones');
  return items(answer.root, 'availabilityZoneInfo').map((zone) => textAt(zone, 'zoneName') ?? '');
}

/** `ModifyVpcAttribute` of one of the two DNS settings. */
export async function setDnsDirect(ctx: Ctx, port: number, vpcId: string, setting: string, on: boolean): Promise<void> {
  const member = `${setting.charAt(0).toUpperCase()}${setting.slice(1)}.Value`;
  await asked(ctx, port, 'ModifyVpcAttribute', { VpcId: vpcId, [member]: on ? 'true' : 'false' });
}

/** A route as `DescribeRouteTables` gives it, with whichever target member it names. */
export interface DirectTargetRoute {
  destination: string | undefined;
  target: string | undefined;
  state: string | undefined;
}

const TARGET_MEMBERS = ['gatewayId', 'natGatewayId', 'networkInterfaceId', 'instanceId'];

/** The routes of the table `id`, in the emulator's order; the target is the gateway, NAT gateway, interface or instance. */
export async function routesDirect(ctx: Ctx, port: number, id: string): Promise<DirectTargetRoute[]> {
  const answer = await asked(ctx, port, 'DescribeRouteTables', { 'RouteTableId.1': id });
  return items(items(answer.root, 'routeTableSet')[0], 'routeSet').map((route) => ({
    destination: textAt(route, 'destinationCidrBlock') || undefined,
    target: TARGET_MEMBERS.map((member) => textAt(route, member)).find((value) => value !== undefined && value !== ''),
    state: textAt(route, 'state') || undefined,
  }));
}

/**
 * A network interface in `subnetId`, made directly. It is deleted when the check ends, before `VpcSeeded` (owned
 * before this call) removes the subnet.
 */
export async function networkInterface(ctx: Ctx, port: number, subnetId: string): Promise<string> {
  const made = await asked(ctx, port, 'CreateNetworkInterface', { SubnetId: subnetId });
  const id = textAt(made.root, 'networkInterface', 'networkInterfaceId') ?? '';
  if (id === '') throw new EnvError('the emulator gave the network interface no id');
  ctx.own({
    async dispose() {
      await ec2(ctx, port, 'DeleteNetworkInterface', { NetworkInterfaceId: id });
    },
  });
  return id;
}

/** A route target as the emulator reports it: its id and the values Studio's option describes it with, in order. */
export interface DirectTarget {
  id: string;
  values: string[];
}

function valuesOf(...values: (string | undefined)[]): string[] {
  return values.filter((value): value is string => value !== undefined && value !== '');
}

/**
 * The targets of `kind` the emulator reports for the VPC `vpcId`, asked with the filter Studio's choices send:
 * `attachment.vpc-id` for internet gateways, `vpc-id` for the others.
 */
export async function targetsDirect(ctx: Ctx, port: number, vpcId: string, kind: string): Promise<DirectTarget[]> {
  const filter = (name: string) => ({ 'Filter.1.Name': name, 'Filter.1.Value.1': vpcId });
  const each = (nodes: Xml[], of: (node: Xml) => DirectTarget) => nodes.map(of).filter((target) => target.id !== '');
  switch (kind) {
    case 'GatewayId': {
      const answer = await asked(ctx, port, 'DescribeInternetGateways', filter('attachment.vpc-id'));
      return each(items(answer.root, 'internetGatewaySet'), (node) => ({
        id: textAt(node, 'internetGatewayId') ?? '',
        values: valuesOf(
          textAt(
            items(node, 'attachmentSet').find((attachment) => textAt(attachment, 'vpcId') === vpcId),
            'state',
          ),
        ),
      }));
    }
    case 'NatGatewayId': {
      const answer = await asked(ctx, port, 'DescribeNatGateways', filter('vpc-id'));
      return each(items(answer.root, 'natGatewaySet'), (node) => ({
        id: textAt(node, 'natGatewayId') ?? '',
        values: valuesOf(textAt(node, 'state'), textAt(node, 'subnetId')),
      }));
    }
    case 'InstanceId': {
      const answer = await asked(ctx, port, 'DescribeInstances', filter('vpc-id'));
      return each(
        items(answer.root, 'reservationSet').flatMap((reservation) => items(reservation, 'instancesSet')),
        (node) => ({
          id: textAt(node, 'instanceId') ?? '',
          values: valuesOf(textAt(node, 'instanceState', 'name'), textAt(node, 'privateIpAddress')),
        }),
      );
    }
    case 'NetworkInterfaceId': {
      const answer = await asked(ctx, port, 'DescribeNetworkInterfaces', filter('vpc-id'));
      return each(items(answer.root, 'networkInterfaceSet'), (node) => ({
        id: textAt(node, 'networkInterfaceId') ?? '',
        values: valuesOf(textAt(node, 'status'), textAt(node, 'privateIpAddress'), textAt(node, 'subnetId')),
      }));
    }
    default:
      throw new Error(`no direct read of the route target kind ${kind}`);
  }
}

/** How long a check waits for what the emulator reports of a target to stay the same over a read of Studio's. */
export const SETTLED_BOUND_MS = 60_000;

/**
 * A read of Studio's made between two direct reads that gave the same answer, so the two can be compared though the
 * emulator moves a state by itself: repeated until the direct answer is the same before and after.
 */
export async function readBetween<D, S>(
  what: string,
  direct: () => Promise<D>,
  read: () => Promise<S>,
): Promise<{ direct: D; studio: S }> {
  const settled = await waitFor(SETTLED_BOUND_MS, async () => {
    const before = await direct();
    const studio = await read();
    const after = await direct();
    return JSON.stringify(before) === JSON.stringify(after) ? { direct: after, studio } : undefined;
  });
  if (settled === undefined) throw new EnvError(`${what}: the emulator's answer kept changing`);
  return settled;
}
