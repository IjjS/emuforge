import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../lib/aws/client-factory';
import { createDbSnapshot, deleteDbSnapshot, getDbSnapshot, listDbSnapshots } from './db-snapshot-api';

const ENDPOINT = engineEndpoint(9859);
const signal = new AbortController().signal;
let result: string;

beforeEach(() => {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') {
      return new Response(JSON.stringify({ token: 'emuforge-db-snapshot-test-token' }));
    }
    const action = new URLSearchParams(await request.text()).get('Action') ?? '';
    return new Response(
      `<${action}Response xmlns="http://rds.amazonaws.com/doc/2014-10-31/"><${action}Result>${result}</${action}Result></${action}Response>`,
      { headers: { 'content-type': 'text/xml' } },
    );
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('maps every shown value and the ARN, and leaves an absent one out', async () => {
  const arn = 'arn:aws:rds:us-east-1:000000000000:snapshot:Nightly';
  result = `<DBSnapshots><DBSnapshot><DBSnapshotIdentifier>Nightly</DBSnapshotIdentifier><DBSnapshotArn>${arn}</DBSnapshotArn><SnapshotType>manual</SnapshotType><DBInstanceIdentifier>app-db</DBInstanceIdentifier><Status>creating</Status><PercentProgress>0</PercentProgress><SnapshotCreateTime>2026-12-20T01:02:03.000Z</SnapshotCreateTime><Engine>postgres</Engine><EngineVersion>18.4</EngineVersion></DBSnapshot><DBSnapshot><DBSnapshotIdentifier>bare</DBSnapshotIdentifier></DBSnapshot></DBSnapshots><Marker>next</Marker>`;
  expect(await listDbSnapshots(ENDPOINT, undefined, signal)).toStrictEqual({
    items: [
      {
        id: 'Nightly',
        arn,
        type: 'manual',
        sourceId: 'app-db',
        status: 'creating',
        progress: 0,
        createdAt: new Date('2026-12-20T01:02:03.000Z'),
        engine: 'postgres',
        engineVersion: '18.4',
      },
      { id: 'bare', status: '' },
    ],
    next: 'next',
  });
});

it('reads one DB snapshot by its exact identifier, with its storage', async () => {
  const row = (id: string) =>
    `<DBSnapshot><DBSnapshotIdentifier>${id}</DBSnapshotIdentifier><StorageType>gp2</StorageType><AllocatedStorage>20</AllocatedStorage></DBSnapshot>`;
  result = `<DBSnapshots>${row('nightly')}${row('Nightly')}</DBSnapshots>`;
  expect(await getDbSnapshot(ENDPOINT, 'Nightly', signal)).toStrictEqual({
    id: 'Nightly',
    status: '',
    storageType: 'gp2',
    allocatedStorage: 20,
  });
  expect(await getDbSnapshot(ENDPOINT, 'NIGHTLY', signal)).toBeUndefined();
});

it('answers the identifier the emulator gave the new DB snapshot', async () => {
  result = '<DBSnapshot><DBSnapshotIdentifier>Returned</DBSnapshotIdentifier></DBSnapshot>';
  expect(await createDbSnapshot(ENDPOINT, 'app-db', 'asked', [], signal)).toBe('Returned');
  result = '';
  await expect(deleteDbSnapshot(ENDPOINT, 'Returned', signal)).resolves.toBeUndefined();
});
