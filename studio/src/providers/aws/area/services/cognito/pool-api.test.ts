// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { describeUserPool, isEditable } from './pool-api';

const endpoint = 'http://127.0.0.1:9712';
const signal = () => new AbortController().signal;
const ID = 'us-east-1_AbC123';
const requests: { operation: string | undefined; body: unknown }[] = [];
const answer = vi.fn<() => Response | Promise<Response>>();

beforeEach(() => {
  requests.length = 0;
  answer.mockReset();
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') return Response.json({ token: 'test-session' });
    requests.push({
      operation: request.headers.get('x-amz-target')?.split('.').at(-1),
      body: (await request.json()) as unknown,
    });
    return answer();
  });
});

afterEach(() => vi.unstubAllGlobals());

const refusal = (code: string, message: string, status = 400) => Response.json({ __type: code, message }, { status });

const FULL = {
  UserPool: {
    Id: ID,
    Arn: `arn:aws:cognito-idp:us-east-1:000000000000:userpool/${ID}`,
    Name: ' shared pool ',
    CreationDate: 1764400000,
    LastModifiedDate: 1764400060,
    EstimatedNumberOfUsers: 3,
    Policies: {
      PasswordPolicy: {
        MinimumLength: 9,
        RequireUppercase: true,
        RequireLowercase: false,
        RequireNumbers: true,
        RequireSymbols: false,
        TemporaryPasswordValidityDays: 5,
        PasswordHistorySize: 2,
      },
    },
    DeletionProtection: 'ACTIVE',
    MfaConfiguration: 'OFF',
    UserPoolTier: 'PLUS',
    UsernameAttributes: ['email'],
    AliasAttributes: ['preferred_username'],
    UsernameConfiguration: { CaseSensitive: false },
    AutoVerifiedAttributes: ['email'],
    AdminCreateUserConfig: { AllowAdminCreateUserOnly: true },
    UserPoolTags: { team: 'core' },
    SchemaAttributes: [
      {
        Name: 'email',
        AttributeDataType: 'String',
        Mutable: true,
        Required: true,
        StringAttributeConstraints: { MinLength: '0', MaxLength: '2048' },
      },
      {
        Name: 'age',
        AttributeDataType: 'Number',
        Mutable: false,
        Required: false,
        NumberAttributeConstraints: { MinValue: '1', MaxValue: '9' },
      },
    ],
  },
};

it('reads one pool by its id, as the screens use it', async () => {
  answer.mockReturnValue(Response.json(FULL));
  const read = await describeUserPool(endpoint, ID, signal());
  expect(requests).toEqual([{ operation: 'DescribeUserPool', body: { UserPoolId: ID } }]);
  expect(read).toEqual({
    kind: 'found',
    pool: {
      id: ID,
      arn: `arn:aws:cognito-idp:us-east-1:000000000000:userpool/${ID}`,
      name: ' shared pool ',
      created: new Date(1764400000 * 1000),
      lastModified: new Date(1764400060 * 1000),
      estimatedUsers: 3,
      passwordPolicy: {
        minimumLength: 9,
        requireUppercase: true,
        requireLowercase: false,
        requireNumbers: true,
        requireSymbols: false,
        temporaryPasswordValidityDays: 5,
        historySize: 2,
      },
      deletionProtection: 'ACTIVE',
      mfa: 'OFF',
      tier: 'PLUS',
      usernameAttributes: ['email'],
      aliasAttributes: ['preferred_username'],
      caseSensitive: false,
      autoVerifiedAttributes: ['email'],
      adminCreateUserOnly: true,
      tags: { team: 'core' },
      schema: [
        { name: 'email', type: 'String', mutable: true, required: true, minLength: '0', maxLength: '2048' },
        { name: 'age', type: 'Number', mutable: false, required: false, minValue: '1', maxValue: '9' },
      ],
    },
  });
});

it('leaves out what the read lacks and gives empty sets', async () => {
  answer.mockReturnValue(Response.json({ UserPool: { Id: ID } }));
  await expect(describeUserPool(endpoint, ID, signal())).resolves.toEqual({
    kind: 'found',
    pool: {
      id: ID,
      passwordPolicy: {},
      usernameAttributes: [],
      aliasAttributes: [],
      autoVerifiedAttributes: [],
      tags: {},
      schema: [],
    },
  });
});

it('tells ResourceNotFoundException from every other failure as "not found"', async () => {
  answer.mockReturnValue(refusal('ResourceNotFoundException', 'User pool does not exist.'));
  await expect(describeUserPool(endpoint, ID, signal())).resolves.toEqual({
    kind: 'not-found',
    message: 'User pool does not exist.',
  });
});

it('sends nothing for an id that is not of the form of an id, and reads it as not found', async () => {
  for (const id of ['', 'create', 'abc', 'us-east-1_', '../x']) {
    await expect(describeUserPool(endpoint, id, signal())).resolves.toEqual({ kind: 'not-found' });
  }
  expect(requests).toEqual([]);
});

it("carries DescribeUserPool and the emulator's code and message in another refusal", async () => {
  answer.mockReturnValue(refusal('InternalErrorException', 'Could not describe.'));
  await expect(describeUserPool(endpoint, ID, signal())).rejects.toMatchObject({
    failure: {
      kind: 'other',
      operation: 'DescribeUserPool',
      code: 'InternalErrorException',
      message: 'Could not describe.',
    },
  });
});

it('is a pool S4 edits when its MFA is OFF, and not when it is ON or OPTIONAL', () => {
  expect(isEditable({ mfa: 'OFF' })).toBe(true);
  expect(isEditable({ mfa: 'ON' })).toBe(false);
  expect(isEditable({ mfa: 'OPTIONAL' })).toBe(false);
});
