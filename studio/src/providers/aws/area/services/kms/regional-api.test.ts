import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../lib/aws/client-factory';
import { RequestError } from '../../../../../lib/aws/request';
import {
  createGrant,
  getDefaultPolicy,
  hasDefaultPolicy,
  listGrants,
  putDefaultPolicy,
  revokeGrant,
} from './access-api';
import { aliasTargetChoices } from './alias-target-choices';
import { createKeyOfKind, describeKey, listCustomerKeys, listKeyAliases } from './api';
import { createAlias, deleteAlias, listKeyTags, tagKey, untagKey, updateAlias } from './labels-api';
import {
  cancelKeyDeletion,
  createKey,
  disableKey,
  enableKey,
  scheduleKeyDeletion,
  updateKeyDescription,
} from './lifecycle-api';
import { changeKeyRotation, getKeyRotationStatus, listKeyRotations } from './rotation-api';

// Every request is read where it leaves Studio, at the page's `fetch`, by the scope it was signed for. Related keys
// share one ID across Regions, so only that scope tells which of them a request reaches.

const SECOND = 'us-west-2';
const KEY = 'mrk-shared';

interface Sent {
  origin: string;
  region: string;
  operation: string;
  input: Record<string, unknown>;
}

type Answer = (sent: Sent) => unknown;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/x-amz-json-1.1' } });

function playEngine(answer: Answer) {
  const played = { requests: [] as Sent[], sessions: 0 };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (url.pathname === '/__emuforge/session') {
        played.sessions += 1;
        return json({ token: `token-${String(played.sessions)}` });
      }
      const [, region = '', service] =
        /Credential=emuforge-studio\/\d{8}\/([^/]+)\/([^/]+)\/aws4_request/.exec(
          request.headers.get('authorization') ?? '',
        ) ?? [];
      expect(service).toBe('kms');
      const sent: Sent = {
        origin: url.origin,
        region,
        operation: (request.headers.get('x-amz-target') ?? '').replace('TrentService.', ''),
        input: (await request.json()) as Record<string, unknown>,
      };
      played.requests.push(sent);
      const answered = await answer(sent);
      return answered instanceof Response ? answered : json(answered ?? {});
    }),
  );
  return played;
}

let port = 8700;
function freshEndpoint(): string {
  port += 1;
  return engineEndpoint(port);
}

const signal = () => new AbortController().signal;
const calls = (requests: Sent[]) => requests.map(({ operation, input }) => [operation, input]);

beforeEach(() => {
  vi.stubEnv('AWS_CONFIG_FILE', '/nonexistent/emuforge-studio-test/config');
  vi.stubEnv('AWS_SHARED_CREDENTIALS_FILE', '/nonexistent/emuforge-studio-test/credentials');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('KMS requests by endpoint and Region', () => {
  it('keeps interleaved scopes of one key ID apart, and signs a bare call for us-east-1', async () => {
    const [first, second] = [freshEndpoint(), freshEndpoint()];
    const played = playEngine(({ origin, region, operation }) => {
      const place = `${origin} ${region}`;
      switch (operation) {
        case 'ListKeys':
          return { Keys: [{ KeyId: KEY }], Truncated: false };
        case 'ListAliases':
          return { Aliases: [{ AliasName: `alias/${place}`, TargetKeyId: KEY }], Truncated: false };
        case 'CreateKey':
          return { KeyMetadata: { KeyId: `created ${place}` } };
        default:
          return { KeyMetadata: { KeyId: KEY, KeyManager: 'CUSTOMER', KeyState: 'Enabled', Description: place } };
      }
    });
    const scopes = [
      { endpoint: first, region: undefined, signed: 'us-east-1' },
      { endpoint: second, region: SECOND, signed: SECOND },
      { endpoint: first, region: SECOND, signed: SECOND },
      { endpoint: second, region: undefined, signed: 'us-east-1' },
    ];
    const newKey = {
      spec: 'RSA_2048',
      usage: 'SIGN_VERIFY',
      multiRegion: true,
      description: 'made',
      tags: [{ key: 'team', value: '' }],
    } as const;

    await Promise.all(
      scopes.map(async ({ endpoint, region, signed }) => {
        const place = `${endpoint} ${signed}`;
        expect(await listCustomerKeys(endpoint, undefined, signal(), region)).toEqual({
          items: [{ id: KEY, aliases: [`alias/${place}`], state: 'Enabled', description: place }],
        });
        expect((await describeKey(endpoint, KEY, signal(), region))?.Description).toBe(place);
        expect(await createKeyOfKind(endpoint, newKey, signal(), region)).toBe(`created ${place}`);
        expect(await createKey(endpoint, 'plain', signal(), region)).toBe(`created ${place}`);
        await updateKeyDescription(endpoint, KEY, 'changed', signal(), region);
        await disableKey(endpoint, KEY, signal(), region);
        await enableKey(endpoint, KEY, signal(), region);
        await scheduleKeyDeletion(endpoint, KEY, 7, signal(), region);
        await cancelKeyDeletion(endpoint, KEY, signal(), region);
      }),
    );

    for (const { endpoint, signed } of scopes) {
      const own = played.requests.filter(({ origin, region }) => origin === endpoint && region === signed);
      expect(calls(own)).toEqual([
        ['ListKeys', { Limit: 20 }],
        ['DescribeKey', { KeyId: KEY }],
        ['ListAliases', { KeyId: KEY }],
        ['DescribeKey', { KeyId: KEY }],
        [
          'CreateKey',
          {
            KeySpec: 'RSA_2048',
            KeyUsage: 'SIGN_VERIFY',
            Origin: 'AWS_KMS',
            MultiRegion: true,
            Description: 'made',
            Tags: [{ TagKey: 'team', TagValue: '' }],
          },
        ],
        [
          'CreateKey',
          {
            Description: 'plain',
            KeySpec: 'SYMMETRIC_DEFAULT',
            KeyUsage: 'ENCRYPT_DECRYPT',
            Origin: 'AWS_KMS',
            MultiRegion: false,
          },
        ],
        ['UpdateKeyDescription', { KeyId: KEY, Description: 'changed' }],
        ['DisableKey', { KeyId: KEY }],
        ['EnableKey', { KeyId: KEY }],
        ['ScheduleKeyDeletion', { KeyId: KEY, PendingWindowInDays: 7 }],
        ['CancelKeyDeletion', { KeyId: KEY }],
      ]);
    }
    expect(played.requests).toHaveLength(scopes.length * 11);
  });
});

describe('KMS requests in a second Region', () => {
  it('signs label, access and rotation requests there with the supplied values and markers', async () => {
    const endpoint = freshEndpoint();
    const played = playEngine(({ operation }) => {
      switch (operation) {
        case 'ListAliases':
          return { Aliases: [{ AliasName: 'alias/a', TargetKeyId: KEY }], Truncated: true, NextMarker: 'aliases-2' };
        case 'ListResourceTags':
          return { Tags: [{ TagKey: 'team', TagValue: 'core' }], Truncated: true, NextMarker: 'tags-2' };
        case 'ListGrants':
          return { Grants: [{ GrantId: 'grant', Operations: ['Encrypt'] }], Truncated: true, NextMarker: 'grants-2' };
        case 'ListKeyRotations':
          return { Rotations: [{ KeyId: KEY }], Truncated: true, NextMarker: 'rotations-2' };
        case 'ListKeyPolicies':
          return { PolicyNames: ['default'] };
        case 'GetKeyPolicy':
          return { Policy: '{}' };
        case 'GetKeyRotationStatus':
          return { KeyRotationEnabled: true };
        default:
          return {};
      }
    });
    const grantee = 'arn:aws:iam::000000000000:role/app';

    const aliases = await listKeyAliases(endpoint, KEY, undefined, signal(), SECOND);
    expect(aliases).toEqual({ items: ['alias/a'], next: 'aliases-2' });
    await listKeyAliases(endpoint, KEY, aliases.next, signal(), SECOND);
    await createAlias(endpoint, 'alias/b', KEY, signal(), SECOND);
    await updateAlias(endpoint, 'alias/b', 'other', signal(), SECOND);
    await deleteAlias(endpoint, 'alias/b', signal(), SECOND);
    const tags = await listKeyTags(endpoint, KEY, undefined, signal(), SECOND);
    expect(tags).toEqual({ items: [{ name: 'team', value: 'core' }], next: 'tags-2' });
    await listKeyTags(endpoint, KEY, tags.next, signal(), SECOND);
    await tagKey(endpoint, KEY, { name: 'stage', value: '' }, signal(), SECOND);
    await untagKey(endpoint, KEY, 'stage', signal(), SECOND);
    const grants = await listGrants(endpoint, KEY, undefined, signal(), SECOND);
    expect(grants).toEqual({ items: [{ id: 'grant', grantee: undefined, operations: ['Encrypt'] }], next: 'grants-2' });
    await listGrants(endpoint, KEY, grants.next, signal(), SECOND);
    await createGrant(endpoint, KEY, { grantee, operations: ['Encrypt'], name: 'app' }, signal(), SECOND);
    await revokeGrant(endpoint, KEY, 'grant', signal(), SECOND);
    expect(await hasDefaultPolicy(endpoint, KEY, signal(), SECOND)).toBe(true);
    expect(await getDefaultPolicy(endpoint, KEY, signal(), SECOND)).toBe('{}');
    await putDefaultPolicy(endpoint, KEY, '{"Version":"2012-10-17"}', signal(), SECOND);
    expect((await getKeyRotationStatus(endpoint, KEY, signal(), SECOND)).KeyRotationEnabled).toBe(true);
    const rotations = await listKeyRotations(endpoint, KEY, undefined, signal(), SECOND);
    expect(rotations).toEqual({ items: [{ KeyId: KEY }], next: 'rotations-2' });
    await listKeyRotations(endpoint, KEY, rotations.next, signal(), SECOND);
    for (const action of ['enable', 'disable', 'rotate'] as const) {
      await changeKeyRotation(endpoint, KEY, action, signal(), SECOND);
    }

    expect(new Set(played.requests.map(({ region }) => region))).toEqual(new Set([SECOND]));
    expect(calls(played.requests)).toEqual([
      ['ListAliases', { KeyId: KEY }],
      ['ListAliases', { KeyId: KEY, Marker: 'aliases-2' }],
      ['CreateAlias', { AliasName: 'alias/b', TargetKeyId: KEY }],
      ['UpdateAlias', { AliasName: 'alias/b', TargetKeyId: 'other' }],
      ['DeleteAlias', { AliasName: 'alias/b' }],
      ['ListResourceTags', { KeyId: KEY }],
      ['ListResourceTags', { KeyId: KEY, Marker: 'tags-2' }],
      ['TagResource', { KeyId: KEY, Tags: [{ TagKey: 'stage', TagValue: '' }] }],
      ['UntagResource', { KeyId: KEY, TagKeys: ['stage'] }],
      ['ListGrants', { KeyId: KEY, Limit: 20 }],
      ['ListGrants', { KeyId: KEY, Marker: 'grants-2', Limit: 20 }],
      ['CreateGrant', { KeyId: KEY, GranteePrincipal: grantee, Operations: ['Encrypt'], Name: 'app' }],
      ['RevokeGrant', { KeyId: KEY, GrantId: 'grant' }],
      ['ListKeyPolicies', { KeyId: KEY }],
      ['GetKeyPolicy', { KeyId: KEY, PolicyName: 'default' }],
      ['PutKeyPolicy', { KeyId: KEY, PolicyName: 'default', Policy: '{"Version":"2012-10-17"}' }],
      ['GetKeyRotationStatus', { KeyId: KEY }],
      ['ListKeyRotations', { KeyId: KEY }],
      ['ListKeyRotations', { KeyId: KEY, Marker: 'rotations-2' }],
      ['EnableKeyRotation', { KeyId: KEY }],
      ['DisableKeyRotation', { KeyId: KEY }],
      ['RotateKeyOnDemand', { KeyId: KEY }],
    ]);
  });

  it('pages and filters the keys an alias can move to there, through every nested and continuation read', async () => {
    const endpoint = freshEndpoint();
    const described: Record<string, object> = {
      present: {},
      signing: { KeyUsage: 'SIGN_VERIFY', KeySpec: 'RSA_2048' },
      leaving: { KeyState: 'PendingDeletion' },
      near: { Description: 'near' },
      far: { KeyState: 'Disabled' },
    };
    const played = playEngine(({ region, operation, input }) => {
      const marker = input.Marker;
      if (operation === 'ListAliases') {
        return marker === undefined
          ? { Aliases: [{ AliasName: 'alias/near', TargetKeyId: 'near' }], Truncated: true, NextMarker: 'aliases-2' }
          : { Aliases: [{ AliasName: 'alias/moved', TargetKeyId: 'present' }], Truncated: false };
      }
      if (operation === 'ListKeys') {
        if (marker === undefined) {
          return {
            Keys: [{ KeyId: 'present' }, { KeyId: 'signing' }, { KeyId: 'leaving' }],
            Truncated: true,
            NextMarker: 'keys-2',
          };
        }
        return marker === 'keys-2'
          ? { Keys: [{ KeyId: 'near' }], Truncated: true, NextMarker: 'keys-3' }
          : { Keys: [{ KeyId: 'far' }], Truncated: false };
      }
      const id = String(input.KeyId);
      return {
        KeyMetadata: {
          KeyId: id,
          Arn: `arn:aws:kms:${region}:000000000000:key/${id}`,
          KeyManager: 'CUSTOMER',
          KeyState: 'Enabled',
          KeyUsage: 'ENCRYPT_DECRYPT',
          KeySpec: 'SYMMETRIC_DEFAULT',
          ...described[id],
        },
      };
    });

    const source = aliasTargetChoices(endpoint, 'alias/moved', SECOND);
    expect(source.key).not.toEqual(aliasTargetChoices(endpoint, 'alias/moved').key);
    const page = await source.read(endpoint, '', undefined, signal());
    const next = await page.readNext?.(signal());

    expect(page.items).toMatchObject([
      { id: 'near', arn: `arn:aws:kms:${SECOND}:000000000000:key/near`, aliases: ['alias/near'], description: 'near' },
    ]);
    expect(next?.items).toMatchObject([{ id: 'far', state: 'Disabled' }]);
    expect(next?.next).toBeUndefined();
    expect(new Set(played.requests.map(({ region }) => region))).toEqual(new Set([SECOND]));
    expect(calls(played.requests)).toEqual([
      ['ListAliases', {}],
      ['ListAliases', { Marker: 'aliases-2' }],
      ['DescribeKey', { KeyId: 'present' }],
      ['ListKeys', {}],
      ['DescribeKey', { KeyId: 'signing' }],
      ['DescribeKey', { KeyId: 'leaving' }],
      ['ListKeys', { Marker: 'keys-2' }],
      ['DescribeKey', { KeyId: 'near' }],
      ['ListKeys', { Marker: 'keys-3' }],
      ['DescribeKey', { KeyId: 'far' }],
    ]);
  });
});

describe('ending and refusing KMS requests', () => {
  it('ends an aborted list at once and starts none of its remaining reads', async () => {
    let release: (answer: unknown) => void = () => undefined;
    const held = new Promise((resolve) => {
      release = resolve;
    });
    const played = playEngine(({ operation }) =>
      operation === 'ListKeys' ? { Keys: [{ KeyId: KEY }], Truncated: false } : held,
    );
    const controller = new AbortController();
    const reason = new Error('another Region was chosen');
    const reading = listCustomerKeys(freshEndpoint(), undefined, controller.signal, SECOND);
    const ended = expect(reading).rejects.toBe(reason);
    await vi.waitFor(() => {
      expect(played.requests.map(({ operation }) => operation)).toEqual(['ListKeys', 'DescribeKey']);
    });

    controller.abort(reason);
    await ended;
    release({ KeyMetadata: { KeyId: KEY, KeyManager: 'CUSTOMER' } });
    // A macrotask later, whatever the late answer could still start has been sent.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(played.requests.map(({ operation }) => operation)).toEqual(['ListKeys', 'DescribeKey']);
  });

  const writes: [string, (endpoint: string) => Promise<unknown>][] = [
    ['CreateKey', (endpoint) => createKey(endpoint, '', signal(), SECOND)],
    ['CreateAlias', (endpoint) => createAlias(endpoint, 'alias/a', KEY, signal(), SECOND)],
    [
      'CreateGrant',
      (endpoint) => createGrant(endpoint, KEY, { grantee: 'g', operations: ['Encrypt'] }, signal(), SECOND),
    ],
    ['PutKeyPolicy', (endpoint) => putDefaultPolicy(endpoint, KEY, '{}', signal(), SECOND)],
    ['ScheduleKeyDeletion', (endpoint) => scheduleKeyDeletion(endpoint, KEY, 7, signal(), SECOND)],
    ['RotateKeyOnDemand', (endpoint) => changeKeyRotation(endpoint, KEY, 'rotate', signal())],
  ];
  const refusals: [string, () => Response][] = [
    ['a retryable 503', () => json({ __type: 'ThrottlingException', message: 'slow down' }, 503)],
    ['a session refusal', () => json({ __type: 'SessionInvalid', message: 'refused' }, 401)],
  ];

  it.each(writes.flatMap(([name, send]) => refusals.map(([kind, refuse]) => ({ name, send, kind, refuse }))))(
    'sends $name once when it is answered with $kind',
    async ({ name, send, refuse }) => {
      const played = playEngine(refuse);

      await expect(send(freshEndpoint())).rejects.toBeInstanceOf(RequestError);

      expect(played.requests.map(({ operation }) => operation)).toEqual([name]);
    },
  );

  it('still renews a refused session for a read', async () => {
    let refused = false;
    const played = playEngine(() => {
      if (refused) return { KeyMetadata: { KeyId: KEY } };
      refused = true;
      return json({ __type: 'SessionInvalid', message: 'refused' }, 401);
    });

    expect(await describeKey(freshEndpoint(), KEY, signal(), SECOND)).toMatchObject({ KeyId: KEY });

    expect(played.sessions).toBe(2);
    expect(played.requests.map(({ region }) => region)).toEqual([SECOND, SECOND]);
  });
});
