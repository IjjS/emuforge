import { expect, type Ctx } from '../../support/check';
import type { StudioCode } from '../../support/request-check';
import { directPost } from '../../support/aws-clients-general';
import { waitFor } from '../../support/wait';
import { direct, first, every } from './rds-requests';
import {
  parseXml,
  STATUS_BOUND_MS,
  rds,
  rdsPrefix,
  RdsSeeded,
  reportsNoInstance,
  restingInstance,
  runPassword,
  studioStatus,
  type Xml,
} from './rds';
import { xmlField } from './cluster-actions';

const area = 'providers/aws/area/';
type Modules = {
  'services/rds/db-snapshot-api': typeof import('../../../../../studio/src/providers/aws/area/services/rds/db-snapshot-api');
  'services/rds/api': typeof import('../../../../../studio/src/providers/aws/area/services/rds/api');
  'services/rds/cluster-snapshot-api': typeof import('../../../../../studio/src/providers/aws/area/services/rds/cluster-snapshot-api');
  'services/rds/db-restore-api': typeof import('../../../../../studio/src/providers/aws/area/services/rds/db-restore-api');
  'services/rds/choices-api': typeof import('../../../../../studio/src/providers/aws/area/services/rds/choices-api');
  'services/rds/subnet-group-api': typeof import('../../../../../studio/src/providers/aws/area/services/rds/subnet-group-api');
  'services/rds/parameter-group-api': typeof import('../../../../../studio/src/providers/aws/area/services/rds/parameter-group-api');
  'services/rds/parameter-group-editor': typeof import('../../../../../studio/src/providers/aws/area/services/rds/parameter-group-editor');
  'services/rds/resource-tag-api': typeof import('../../../../../studio/src/providers/aws/area/services/rds/resource-tag-api');
  'services/rds/source-event-api': typeof import('../../../../../studio/src/providers/aws/area/services/rds/source-event-api');
  'components/security-group-choices': typeof import('../../../../../studio/src/providers/aws/area/components/security-group-choices');
  'components/kms-key-choices': typeof import('../../../../../studio/src/providers/aws/area/components/kms-key-choices');
  'lib/ec2-network-choices': typeof import('../../../../../studio/src/providers/aws/area/lib/ec2-network-choices');
  'lib/ec2-availability-zones': typeof import('../../../../../studio/src/providers/aws/area/lib/ec2-availability-zones');
};
export function load<K extends keyof Modules>(studio: StudioCode, name: K) {
  return studio.load<Modules[K]>(area + name + '.ts');
}
export const value = (node: Xml | undefined, ...path: string[]) => node && xmlField(node, ...path)?.text;
export function need<T>(v: T | undefined | null): T {
  if (v == null) throw new Error('Missing direct response field');
  return v;
}
export const children = (node: Xml, name: string) => xmlField(node, name)?.children ?? [];
export const texts = (node: Xml, name: string) => children(node, name).map((x) => x.text);
// SDK timestamps round sub-millisecond precision. Parsing the entire string as a Date truncates it.
export function date(raw: string | undefined) {
  if (!raw) return undefined;
  const fraction = /\.\d+(?=Z|[+-])/.exec(raw)?.[0];
  if (!fraction) return new Date(raw);
  return new Date(Date.parse(raw.replace(fraction, '')) + Math.round(Number(fraction) * 1000));
}
export const pairs = [
  { key: 'project', value: 'red' },
  { key: 'owner', value: '' },
];
export const tagInput = {
  'Tags.Tag.1.Key': 'origin',
  'Tags.Tag.1.Value': 'a+b /:=@',
  'Tags.Tag.2.Key': 'seed',
  'Tags.Tag.2.Value': 'reserved',
};
export async function refused(call: Promise<unknown>) {
  await expect(call).rejects.toHaveProperty('failure');
}
type Params = Record<string, string>;
export class Recovery {
  readonly prefix: string;
  readonly seed: RdsSeeded;
  private readonly groups: { kind: string; name: string }[] = [];
  ownGroup(kind: string, name: string) {
    this.groups.push({ kind, name });
  }
  constructor(
    readonly ctx: Ctx,
    tag: string,
    readonly port = ctx.emulatorPort,
  ) {
    this.prefix = rdsPrefix(ctx, tag);
    // Disposers run in reverse. Restored databases must release their groups before the network goes away.
    ctx.own({
      dispose: async () => {
        const failures = [];
        for (const { kind, name } of this.groups) {
          const answer = await rds(ctx, port, 'Delete' + kind, { [kind + 'Name']: name });
          if (answer.status !== 200 && answer.status !== 404) failures.push(name + ' ' + answer.code);
        }
        if (failures.length) throw new Error('Group cleanup failed for ' + failures.join(', '));
      },
    });
    this.seed = new RdsSeeded(ctx, port, this.prefix);
  }
  call(action: string, params: Params = {}) {
    return direct(this.ctx, this.port, action, params);
  }
  async all(action: string, list: string, scope: Params = {}) {
    const rows: Xml[] = [];
    let marker: string | undefined;
    do {
      const root = await this.call(action, { ...scope, ...(marker ? { Marker: marker } : {}) });
      rows.push(...(first(root, list)?.children ?? []));
      marker = first(root, 'Marker')?.text;
    } while (marker);
    return rows;
  }
  async tags(arn: string) {
    return every(await this.call('ListTagsForResource', { ResourceName: arn }), 'Tag').map((t) => ({
      key: need(value(t, 'Key')),
      value: value(t, 'Value'),
    }));
  }
  async instance(id = this.prefix + '-db', group?: string) {
    await this.call('CreateDBInstance', {
      DBInstanceIdentifier: id,
      Engine: 'postgres',
      EngineVersion: '18.4',
      DBInstanceClass: 'db.t3.micro',
      AllocatedStorage: '20',
      MasterUsername: 'dbadmin',
      MasterUserPassword: runPassword(),
      BackupRetentionPeriod: '1',
      ...tagInput,
      ...(group ? { DBSubnetGroupName: group } : {}),
    });
    expect(await restingInstance(this.ctx, this.port, id)).not.toBeNull();
    return id;
  }
  async withStackInstance(check: (name: string, arn: string) => Promise<void>) {
    const name = this.prefix + '-stack';
    // RdsSeeded also owns this identifier if stack creation or teardown fails.
    const id = this.prefix + '-stack-db';
    const stack = async (action: string, params: Params = {}) => {
      const body = new URLSearchParams({ Action: action, Version: '2010-05-15', ...params });
      const answer = await directPost(this.ctx, this.port, 'cloudformation', body.toString(), {
        'content-type': 'application/x-www-form-urlencoded; charset=utf-8',
      });
      if ('error' in answer) throw new Error(answer.error);
      if (answer.status !== 200) throw new Error(`${action} returned ${answer.status}`);
      return parseXml(answer.body);
    };
    const properties = {
      DBInstanceIdentifier: id,
      Engine: 'postgres',
      EngineVersion: '18.4',
      DBInstanceClass: 'db.t3.micro',
      AllocatedStorage: '20',
      MasterUsername: 'dbadmin',
      MasterUserPassword: runPassword(),
      Tags: [{ Key: 'origin', Value: name }],
    };
    const db = { Type: 'AWS::RDS::DBInstance', DeletionPolicy: 'Delete', Properties: properties };
    const stackStatus = async () => {
      let token: string | undefined;
      do {
        const root = await stack('DescribeStacks', token ? { NextToken: token } : {});
        const rows = need(first(root, 'Stacks')).children;
        const row = rows.find((item) => value(item, 'StackName') === name);
        if (row) return need(value(row, 'StackStatus'));
        token = first(root, 'NextToken')?.text;
      } while (token);
      return undefined;
    };
    let cleaned = false;
    const dispose = async () => {
      if (cleaned) return;
      const state = await stackStatus();
      if (state && state !== 'DELETE_COMPLETE') {
        if (state !== 'DELETE_IN_PROGRESS') await stack('DeleteStack', { StackName: name });
        const deleted = await waitFor(STATUS_BOUND_MS, async () => {
          const current = await stackStatus();
          if (current === 'DELETE_FAILED') throw new Error('Stack deletion failed: ' + name);
          return current === undefined || current === 'DELETE_COMPLETE' ? true : undefined;
        });
        expect(deleted, 'Stack deletion: ' + name).toBe(true);
      }
      expect(await reportsNoInstance(this.ctx, this.port, id)).toBe(true);
      cleaned = true;
    };
    this.ctx.own({ dispose });
    try {
      await stack('CreateStack', { StackName: name, TemplateBody: JSON.stringify({ Resources: { Db: db } }) });
      const status = await waitFor(STATUS_BOUND_MS, async () => {
        const state = await stackStatus();
        return state?.endsWith('_IN_PROGRESS') ? undefined : state;
      });
      expect(status).toBe('CREATE_COMPLETE');
      expect(await restingInstance(this.ctx, this.port, id)).not.toBeNull();
      await check(name, need(value(await this.database(id), 'DBInstanceArn')));
    } finally {
      await dispose();
    }
  }
  async cluster(id = this.prefix + '-cluster') {
    await this.seed.cluster({
      id,
      engine: 'aurora-postgresql',
      version: '17.9',
      masterUsername: 'dbadmin',
      password: runPassword(),
      tags: { origin: 'other', seed: 'reserved' },
    });
    return id;
  }
  async member() {
    const clusterId = await this.cluster();
    return this.seed.instance({
      id: this.prefix + '-member',
      clusterId,
      engine: 'aurora-postgresql',
      version: '17.9',
      instanceClass: 'db.r6g.large',
    });
  }
  async database(id: string) {
    return need(first(await this.call('DescribeDBInstances', { DBInstanceIdentifier: id }), 'DBInstance'));
  }
  async auto(source: string) {
    const rows = await this.all('DescribeDBSnapshots', 'DBSnapshots', {
      DBInstanceIdentifier: source,
      SnapshotType: 'automated',
    });
    return need(value(rows[0], 'DBSnapshotIdentifier'));
  }
  async snapshots() {
    return (await this.all('DescribeDBSnapshots', 'DBSnapshots')).map(snapshot);
  }
  ownSnapshot(id: string) {
    this.ctx.own({
      dispose: async () => {
        if ((await this.snapshots()).some((s) => s.id === id))
          await this.call('DeleteDBSnapshot', { DBSnapshotIdentifier: id });
      },
    });
  }
  async ready(id: string) {
    const { isInProgress } = await studioStatus(this.ctx);
    return need(
      await waitFor(60000, async () => {
        const row = snapshot(
          need(first(await this.call('DescribeDBSnapshots', { DBSnapshotIdentifier: id }), 'DBSnapshot')),
        );
        return row.status && !isInProgress(row.status) ? row : undefined;
      }),
    );
  }
  async take(source: string, id = this.prefix + '-Manual') {
    this.ownSnapshot(id);
    await this.call('CreateDBSnapshot', { DBInstanceIdentifier: source, DBSnapshotIdentifier: id, ...tagInput });
    return this.ready(id);
  }
}
export function snapshot(x: Xml) {
  const number = (name: string) => (value(x, name) ? Number(value(x, name)) : undefined);
  return {
    id: need(value(x, 'DBSnapshotIdentifier')),
    status: value(x, 'Status'),
    sourceId: value(x, 'DBInstanceIdentifier'),
    arn: value(x, 'DBSnapshotArn'),
    type: value(x, 'SnapshotType'),
    progress: number('PercentProgress'),
    createdAt: date(value(x, 'SnapshotCreateTime')),
    engine: value(x, 'Engine'),
    engineVersion: value(x, 'EngineVersion'),
    storageType: value(x, 'StorageType'),
    allocatedStorage: number('AllocatedStorage'),
  };
}
export type PageMode = 'first' | 'next' | 'all';
// Compare each page independently, including the opaque marker. Only a real continuation can satisfy "next".
export async function pages<T>(
  g: Recovery,
  mode: PageMode,
  read: (marker: string | undefined) => Promise<{ items: T[]; next?: string }>,
  action: string,
  list: string,
  project: (rows: Xml[]) => unknown[],
  scope: Params = {},
  size = 20,
) {
  const result: T[] = [];
  let marker: string | undefined;
  do {
    const root = await g.call(action, { ...scope, MaxRecords: String(size), ...(marker ? { Marker: marker } : {}) });
    const expected = project(first(root, list)?.children ?? []);
    if (mode === 'next' && !marker) {
      // Seed the sequence with the independent first page and send only marked requests through Studio.
      marker = need(first(root, 'Marker')?.text);
      expect(marker).toBeTruthy();
      result.push(...(expected as T[]));
      continue;
    }
    const page = await read(marker);
    expect(page.items).toEqual(expected);
    expect(page.next).toEqual(first(root, 'Marker')?.text || undefined);
    if (mode !== 'all' && !marker) expect(page.next).toBeTruthy();
    if (marker) expect(page.items.length).toBeGreaterThan(0);
    result.push(...page.items);
    marker = page.next;
  } while (marker && mode !== 'first');
  return result;
}

// Read only the Query members of this write. Forward the original through the fixture's guarded fetch.
export async function queryWrite<T>(action: string, expected: Record<string, string>, send: () => Promise<T>) {
  const guarded = globalThis.fetch;
  const bodies: URLSearchParams[] = [];
  globalThis.fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (request.method === 'POST') {
      const body = new URLSearchParams(await request.clone().text());
      if (body.get('Action') === action) bodies.push(body);
    }
    return guarded(input, init);
  };
  try {
    const result = await send();
    expect(bodies).toHaveLength(1);
    const params = need(bodies[0]);
    params.delete('Version');
    params.delete('Action');
    expect([...params.entries()].sort()).toEqual(Object.entries(expected).sort());
    return result;
  } finally {
    globalThis.fetch = guarded;
  }
}
