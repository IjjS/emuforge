// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createPoolInput, createUserPool } from './create-pool-api';
import { initialPoolForm, type PoolForm } from './pool-form';

const endpoint = 'http://127.0.0.1:9713';
const signal = () => new AbortController().signal;
const requests: { operation: string | undefined; body: Record<string, unknown> }[] = [];
const answer = vi.fn<() => Response | Promise<Response>>();

beforeEach(() => {
  requests.length = 0;
  answer.mockReset();
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') return Response.json({ token: 'test-session' });
    requests.push({
      operation: request.headers.get('x-amz-target')?.split('.').at(-1),
      body: (await request.json()) as Record<string, unknown>,
    });
    return answer();
  });
});

afterEach(() => vi.unstubAllGlobals());

const form = (patch: Partial<PoolForm> = {}): PoolForm => ({ ...initialPoolForm(), name: ' Orders pool ', ...patch });

it('sends the name as typed, the six policy members, the protection and the tier, and no more at the starting values', () => {
  expect(createPoolInput(form())).toEqual({
    PoolName: ' Orders pool ',
    Policies: {
      PasswordPolicy: {
        MinimumLength: 8,
        RequireUppercase: true,
        RequireLowercase: true,
        RequireNumbers: true,
        RequireSymbols: true,
        TemporaryPasswordValidityDays: 7,
      },
    },
    DeletionProtection: 'INACTIVE',
    UserPoolTier: 'ESSENTIALS',
  });
});

it.each([
  ['username', undefined],
  ['email', ['email']],
  ['phone', ['phone_number']],
  ['both', ['email', 'phone_number']],
] as const)('sends the UsernameAttributes of sign-in %s', (signIn, expected) => {
  const input = createPoolInput(form({ signIn }));
  if (expected === undefined) expect(input).not.toHaveProperty('UsernameAttributes');
  else expect(input.UsernameAttributes).toEqual(expected);
});

it('sends UsernameConfiguration only when not case sensitive, the protection and tier chosen, and tags only when there are', () => {
  expect(createPoolInput(form({ caseSensitive: true }))).not.toHaveProperty('UsernameConfiguration');
  const input = createPoolInput(
    form({
      caseSensitive: false,
      deletionProtection: true,
      tier: 'PLUS',
      minimumLength: '12',
      temporaryPasswordDays: '30',
      requireSymbols: false,
      tags: [
        { key: 'team', value: 'core' },
        { key: '', value: '' },
        { key: 'env', value: '' },
      ],
    }),
  );
  expect(input).toMatchObject({
    UsernameConfiguration: { CaseSensitive: false },
    DeletionProtection: 'ACTIVE',
    UserPoolTier: 'PLUS',
    UserPoolTags: { team: 'core', env: '' },
    Policies: { PasswordPolicy: { MinimumLength: 12, RequireSymbols: false, TemporaryPasswordValidityDays: 30 } },
  });
  expect(createPoolInput(form({ tags: [{ key: '', value: '' }] }))).not.toHaveProperty('UserPoolTags');
});

it("makes the pool and gives the answer's pool id", async () => {
  answer.mockReturnValue(Response.json({ UserPool: { Id: 'us-east-1_new123' } }));
  await expect(createUserPool(endpoint, form(), signal())).resolves.toBe('us-east-1_new123');
  expect(requests).toHaveLength(1);
  expect(requests[0]?.operation).toBe('CreateUserPool');
  expect(requests[0]?.body).toMatchObject({ PoolName: ' Orders pool ', UserPoolTier: 'ESSENTIALS' });
});

it("carries CreateUserPool and the emulator's code and message in a refusal", async () => {
  answer.mockReturnValue(Response.json({ __type: 'InvalidParameterException', message: 'Bad name.' }, { status: 400 }));
  await expect(createUserPool(endpoint, form(), signal())).rejects.toMatchObject({
    failure: { kind: 'other', operation: 'CreateUserPool', code: 'InvalidParameterException', message: 'Bad name.' },
  });
});
