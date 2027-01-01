// What Route 53's checks make and ask directly (issue 77, test-criteria.md, "Shared context of the integration
// scenarios"): the direct clients with the emulator's own key, the makers of a Given, the direct reads a line compares
// with, and the cleanup. Nothing here takes a `page` or loads a module of `studio/src`; the browser checks' locators
// are in `screen.ts`, the request checks' loader in `route53-requests.ts`.
//
// - "Made outside": `zone` creates a hosted zone directly, `change` and `create` its record sets, `tagged` its tags,
//   `healthCheck` and `collection` what a record set names. No check waits for a change's status.
// - "The emulator reports": `read`, `zones`, `named`, `sets`, `setsPage`, `tags`, `defaultVpc`, `vpcs`. A zone's ID,
//   its name as stored, its name servers and its own NS and SOA record sets are read from these, never written.
// - "The emulator's VPC" is the default VPC a direct `DescribeVpcs` reports; no check makes, changes or removes one.
// - The cleanup deletes, in every zone whose name starts with the check's prefix and in every zone the check named
//   by its ID, the record sets that are not the zone's own, then the zone; after them the health checks and the CIDR
//   collections the check made.

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Agent } from 'node:https';
import path from 'node:path';

import { EC2, type Vpc } from '@aws-sdk/client-ec2';
import {
  Route53,
  type Change,
  type GetHostedZoneCommandOutput,
  type HostedZone,
  type ListResourceRecordSetsCommandOutput,
  type ResourceRecordSet,
  type Tag,
} from '@aws-sdk/client-route-53';
import { NodeHttpHandler } from '@smithy/node-http-handler';

import { EnvError, type Ctx } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';
import { checkPrefix } from '../../support/service-screens';

/** The Region the direct clients sign for, and the one a private zone made outside names for its VPC. */
const REGION = 'us-east-1';

/** The most pages a direct list is followed before the check gives up; a guard. */
const MOST_PAGES = 1000;

/** The longest label of a DNS name. */
const LABEL_LIMIT = 63;

export type Given = ReturnType<typeof given>;

/** A zone made outside, as the create's answer reports it. */
export interface MadeZone {
  /** The zone's ID as Studio's addresses and requests hold it (`zoneIdOf`). */
  id: string;
  /** The zone's name as the emulator stores it. */
  name: string;
  /** The zone of the create's answer. */
  zone: HostedZone;
}

/** Where a direct `ListResourceRecordSets` starts. */
export interface RecordStart {
  StartRecordName?: string;
  StartRecordType?: ResourceRecordSet['Type'];
  StartRecordIdentifier?: string;
}

/** A value a direct answer must hold; an environment failure when it does not. */
export function reported<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new EnvError(`the emulator reports no ${what}`);
  return value;
}

/** A zone's ID as Studio's addresses and requests hold it: what follows the last `/` of the `Id` reported. */
export const zoneIdOf = (id: string): string => id.slice(id.lastIndexOf('/') + 1);

/** Whether two DNS names are one: letters of either case, a dot at the end or none. */
export function sameName(a: string | undefined, b: string | undefined): boolean {
  const plain = (name: string) => (name.endsWith('.') ? name.slice(0, -1) : name).toLowerCase();
  return a !== undefined && b !== undefined && plain(a) === plain(b);
}

/** Whether `set` is one of the zone's own two: of type NS or SOA at the zone's name, with no identifier. */
export function isOwn(set: ResourceRecordSet, zoneName: string): boolean {
  return set.Name === zoneName && (set.Type === 'NS' || set.Type === 'SOA') && set.SetIdentifier === undefined;
}

/** What tells one record set of a zone from another: its name, its type and its identifier. */
export const setKey = (set: { Name?: string; Type?: string; SetIdentifier?: string }) =>
  JSON.stringify([set.Name, set.Type, set.SetIdentifier ?? null]);

/** The values of a record set, in the order reported. */
export const valuesOf = (set: ResourceRecordSet | undefined): string[] =>
  (set?.ResourceRecords ?? []).map((record) => record.Value ?? '');

/** A `CREATE` of `set`. */
export const create = (set: ResourceRecordSet): Change => ({ Action: 'CREATE', ResourceRecordSet: set });

/** A simple record set with a TTL and values. */
export function simple(name: string, type: ResourceRecordSet['Type'], ttl: number, values: string[]): ResourceRecordSet {
  return { Name: name, Type: type, TTL: ttl, ResourceRecords: values.map((Value) => ({ Value })) };
}

/** The Given of one check on the emulator at `port`, and its cleanup (the head of this file). */
export function given(ctx: Ctx, port: number, tag: string) {
  const dir = emulatorDir(ctx.home, port);
  const credentials = readEmulatorFiles(dir);
  if (!credentials) throw new EnvError('the emulator wrote no credentials');
  const ca = readFileSync(path.join(dir, 'ca.pem'));
  const client = () => ({
    endpoint: `https://127.0.0.1:${String(port)}`,
    region: REGION,
    credentials: { accessKeyId: credentials.accessKeyId, secretAccessKey: credentials.secretAccessKey },
    requestHandler: new NodeHttpHandler({ httpsAgent: new Agent({ ca }) }),
    maxAttempts: 1,
  });
  const route53 = new Route53(client());
  const ec2 = new EC2(client());
  const prefix = checkPrefix(ctx, `r53-${tag}`);
  const zoneIds = new Set<string>();
  const afterZones: Array<() => Promise<void>> = [];
  const healthChecks = new Set<string>();
  const collections = new Map<string, string[]>();

  /** Every zone a direct `ListHostedZones` gives, over its pages, in its order. */
  async function zones(): Promise<HostedZone[]> {
    const found: HostedZone[] = [];
    let marker: string | undefined;
    for (let pages = 0; pages < MOST_PAGES; pages++) {
      const page = await route53.listHostedZones(marker === undefined ? {} : { Marker: marker });
      found.push(...(page.HostedZones ?? []));
      if (page.IsTruncated !== true || !page.NextMarker) return found;
      marker = page.NextMarker;
    }
    throw new EnvError(`a direct ListHostedZones did not end in ${String(MOST_PAGES)} pages`);
  }

  /** One page of a direct `ListResourceRecordSets` of the zone, from `start` (the zone's first set when left out). */
  async function setsPage(id: string, start: RecordStart = {}): Promise<ListResourceRecordSetsCommandOutput> {
    return route53.listResourceRecordSets({ HostedZoneId: id, ...start });
  }

  /** Every record set a direct `ListResourceRecordSets` gives for the zone, page by page, in its order. */
  async function sets(id: string): Promise<ResourceRecordSet[]> {
    const found: ResourceRecordSet[] = [];
    let start: RecordStart = {};
    for (let pages = 0; pages < MOST_PAGES; pages++) {
      const page = await setsPage(id, start);
      found.push(...(page.ResourceRecordSets ?? []));
      if (page.IsTruncated !== true || page.NextRecordName === undefined) return found;
      start = {
        StartRecordName: page.NextRecordName,
        ...(page.NextRecordType === undefined ? {} : { StartRecordType: page.NextRecordType }),
        ...(page.NextRecordIdentifier === undefined ? {} : { StartRecordIdentifier: page.NextRecordIdentifier }),
      };
    }
    throw new EnvError(`a direct ListResourceRecordSets of ${id} did not end in ${String(MOST_PAGES)} pages`);
  }

  /** A change batch sent directly. */
  async function change(id: string, changes: Change[]): Promise<void> {
    await route53.changeResourceRecordSets({ HostedZoneId: id, ChangeBatch: { Changes: changes } });
  }

  /** The record sets of the zone that are not its own, and then the zone, deleted; a failure is a line of the log. */
  async function removeZone(zone: HostedZone): Promise<void> {
    const id = zoneIdOf(zone.Id ?? '');
    try {
      const others = (await sets(id)).filter((set) => !isOwn(set, zone.Name ?? ''));
      // An alias goes before the record set it points to.
      const ordered = [...others.filter((set) => set.AliasTarget), ...others.filter((set) => !set.AliasTarget)];
      for (const set of ordered) {
        try {
          await change(id, [{ Action: 'DELETE', ResourceRecordSet: set }]);
        } catch (error) {
          ctx.log(`cleanup: DELETE of ${setKey(set)} in ${id}: ${(error as Error).message}`);
        }
      }
      await route53.deleteHostedZone({ Id: id });
    } catch (error) {
      ctx.log(`cleanup: DeleteHostedZone of ${id}: ${(error as Error).message}`);
    }
  }

  ctx.own({
    dispose: async () => {
      try {
        const mine = (await zones()).filter(
          (zone) => zone.Name?.startsWith(`${prefix}-`) === true || zoneIds.has(zoneIdOf(zone.Id ?? '')),
        );
        for (const zone of mine) await removeZone(zone);
        // Remove calculated checks before their children, after removing records that reference either.
        for (const remove of afterZones.reverse()) {
          try {
            await remove();
          } catch (error) {
            ctx.log(`cleanup: record dependency: ${(error as Error).message}`);
          }
        }
        for (const id of healthChecks) {
          try {
            await route53.deleteHealthCheck({ HealthCheckId: id });
          } catch (error) {
            ctx.log(`cleanup: DeleteHealthCheck of ${id}: ${(error as Error).message}`);
          }
        }
        for (const [id, locations] of collections) {
          try {
            await route53.changeCidrCollection({
              Id: id,
              Changes: locations.map((LocationName) => ({ LocationName, Action: 'DELETE_IF_EXISTS', CidrList: CIDRS })),
            });
            await route53.deleteCidrCollection({ Id: id });
          } catch (error) {
            ctx.log(`cleanup: DeleteCidrCollection of ${id}: ${(error as Error).message}`);
          }
        }
      } finally {
        route53.destroy();
        ec2.destroy();
      }
    },
  });

  /** The name `<p>-<word>.test` of a zone of this check; an environment failure when its first label is too long. */
  function zoneName(word: string): string {
    const label = `${prefix}-${word}`;
    if (label.length > LABEL_LIMIT) throw new EnvError(`the label ${label} is longer than ${String(LABEL_LIMIT)}`);
    return `${label}.test`;
  }

  /** Every VPC a direct `DescribeVpcs` reports, over its pages. */
  async function vpcs(): Promise<Vpc[]> {
    const found: Vpc[] = [];
    let token: string | undefined;
    for (let pages = 0; pages < MOST_PAGES; pages++) {
      const page = await ec2.describeVpcs(token === undefined ? {} : { NextToken: token });
      found.push(...(page.Vpcs ?? []));
      if (!page.NextToken) return found;
      token = page.NextToken;
    }
    throw new EnvError(`a direct DescribeVpcs did not end in ${String(MOST_PAGES)} pages`);
  }

  return {
    port,
    prefix,
    region: REGION,
    route53,
    ec2,
    zoneName,
    zones,
    sets,
    setsPage,
    change,
    vpcs,
    removeAfterZones(remove: () => Promise<void>): void {
      afterZones.push(remove);
    },
    /** Names a zone Studio made, by its ID, for the cleanup. */
    ownZone(id: string): void {
      zoneIds.add(id);
    },
    /** The zones a direct `ListHostedZones` gives whose name is `name` (`sameName`). */
    async named(name: string): Promise<HostedZone[]> {
      return (await zones()).filter((zone) => sameName(zone.Name, name));
    },
    /**
     * A zone "made outside": `<p>-<word>.test`, public, or private of the VPC `vpcId`, with `comment` when given.
     */
    async zone(word: string, options: { comment?: string; vpcId?: string } = {}): Promise<MadeZone> {
      const { comment, vpcId } = options;
      const answer = await route53.createHostedZone({
        Name: zoneName(word),
        CallerReference: randomUUID(),
        ...(comment === undefined && vpcId === undefined
          ? {}
          : {
              HostedZoneConfig: {
                ...(comment === undefined ? {} : { Comment: comment }),
                ...(vpcId === undefined ? {} : { PrivateZone: true }),
              },
            }),
        ...(vpcId === undefined ? {} : { VPC: { VPCId: vpcId, VPCRegion: REGION } }),
      });
      const zone = reported(answer.HostedZone, 'hosted zone of the create');
      const id = zoneIdOf(reported(zone.Id, 'ID of the zone made'));
      zoneIds.add(id);
      return { id, name: reported(zone.Name, 'name of the zone made'), zone };
    },
    /** The zone as a direct `GetHostedZone` gives it: the zone, its name servers and its VPCs. */
    async read(id: string): Promise<GetHostedZoneCommandOutput> {
      return route53.getHostedZone({ Id: id });
    },
    /** The zone of a direct `GetHostedZone`. */
    async zoneOf(id: string): Promise<HostedZone> {
      return reported((await route53.getHostedZone({ Id: id })).HostedZone, `hosted zone ${id}`);
    },
    /** A zone deleted directly. */
    async deleteZone(id: string): Promise<void> {
      await route53.deleteHostedZone({ Id: id });
    },
    /** Tags set directly on the zone, each a key and a value. */
    async tagged(id: string, tags: readonly (readonly [string, string])[]): Promise<void> {
      await route53.changeTagsForResource({
        ResourceType: 'hostedzone',
        ResourceId: id,
        AddTags: tags.map(([Key, Value]) => ({ Key, Value })),
      });
    },
    /** The tags a direct `ListTagsForResource` gives for the zone, in its order. */
    async tags(id: string): Promise<Tag[]> {
      const answer = await route53.listTagsForResource({ ResourceType: 'hostedzone', ResourceId: id });
      return answer.ResourceTagSet?.Tags ?? [];
    },
    /** A health check made directly; its ID. The cleanup deletes it after the zones. */
    async healthCheck(): Promise<string> {
      const answer = await route53.createHealthCheck({
        CallerReference: randomUUID(),
        HealthCheckConfig: { Type: 'HTTP', IPAddress: '3fff::1', Port: 80, Disabled: true, ResourcePath: '/' },
      });
      const id = reported(answer.HealthCheck?.Id, 'ID of the health check made');
      healthChecks.add(id);
      return id;
    },
    /** A CIDR collection made directly with the one location `location`; its ID. The cleanup removes it. */
    async collection(location: string): Promise<string> {
      const answer = await route53.createCidrCollection({ Name: `${prefix}-cidr`, CallerReference: randomUUID() });
      const id = reported(answer.Collection?.Id, 'ID of the CIDR collection made');
      collections.set(id, [location]);
      await route53.changeCidrCollection({
        Id: id,
        Changes: [{ LocationName: location, Action: 'PUT', CidrList: CIDRS }],
      });
      return id;
    },
    /** "The emulator's VPC": the default VPC a direct `DescribeVpcs` reports. */
    async defaultVpc(): Promise<Vpc & { VpcId: string }> {
      const found = (await vpcs()).filter((vpc) => vpc.IsDefault === true);
      const vpc = found[0];
      if (found.length !== 1 || vpc?.VpcId === undefined) {
        throw new EnvError(`a direct DescribeVpcs reports ${String(found.length)} default VPCs`);
      }
      return { ...vpc, VpcId: vpc.VpcId };
    },
    /** The message the emulator refuses a request asked directly with; an environment failure when it takes it. */
    async refusalOf(what: string, call: () => Promise<unknown>): Promise<string> {
      try {
        await call();
      } catch (error) {
        const message = (error as { message?: unknown } | null)?.message;
        if (typeof message === 'string' && message !== '') return message;
        throw new EnvError(`${what}: the emulator's refusal has no message: ${String(error)}`);
      }
      throw new EnvError(`${what}: the emulator did not refuse it`);
    },
  };
}

/** The block of the one location of a CIDR collection a check makes. */
const CIDRS = ['192.0.2.0/24'];
