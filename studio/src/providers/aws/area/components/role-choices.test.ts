import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../lib/aws/client-factory';
import { RequestError } from '../../../../lib/aws/request';
import { readRolePage, roleChoices, trustsService } from './role-choices';

const XML = { 'content-type': 'text/xml' };

interface Sent {
  url: URL;
  params: URLSearchParams;
}

let sent: Sent[];
let answer: (params: URLSearchParams) => Response;
let endpoint: string;
let port = 9960;

function roleXml(name: string, path: string, policy?: string): string {
  return `<member><Path>${path}</Path><RoleName>${name}</RoleName><RoleId>AROA${name}</RoleId><Arn>arn:aws:iam::000000000000:role${path}${name}</Arn><CreateDate>2026-11-29T02:22:16Z</CreateDate>${policy === undefined ? '' : `<AssumeRolePolicyDocument>${policy}</AssumeRolePolicyDocument>`}</member>`;
}

function rolesXml(roles: string, truncated: boolean, marker?: string): Response {
  return new Response(
    `<ListRolesResponse><ListRolesResult><IsTruncated>${String(truncated)}</IsTruncated>${marker === undefined ? '' : `<Marker>${marker}</Marker>`}<Roles>${roles}</Roles></ListRolesResult></ListRolesResponse>`,
    { status: 200, headers: XML },
  );
}

beforeEach(() => {
  sent = [];
  endpoint = engineEndpoint(++port);
  answer = () => rolesXml('', false);
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(request.url);
    if (url.pathname === '/__emuforge/session') {
      return Response.json({ token: 'emuforge-test-token-roles-86' });
    }
    const params = new URLSearchParams(await request.text());
    sent.push({ url, params });
    return answer(params);
  });
});

afterEach(() => vi.unstubAllGlobals());

const signal = () => new AbortController().signal;

describe('a page of roles', () => {
  it('sends ListRoles with MaxItems 50 and the marker given, and gives each role with its trust policy', async () => {
    const policy = encodeURIComponent('{"Statement":[]}');
    answer = () => rolesXml(`${roleXml('sfn', '/', policy)}${roleXml('fn', '/service-role/')}`, true, 'm-2');

    const page = await readRolePage(endpoint, 'm-1', signal());

    expect(sent).toHaveLength(1);
    expect(sent[0]?.url.origin).toBe(endpoint);
    expect(sent[0]?.params.get('Action')).toBe('ListRoles');
    expect(sent[0]?.params.get('MaxItems')).toBe('50');
    expect(sent[0]?.params.get('Marker')).toBe('m-1');
    expect(page).toEqual({
      roles: [
        { name: 'sfn', arn: 'arn:aws:iam::000000000000:role/sfn', path: '/', trustPolicy: policy },
        { name: 'fn', arn: 'arn:aws:iam::000000000000:role/service-role/fn', path: '/service-role/' },
      ],
      nextMarker: 'm-2',
    });
  });

  it('gives the next marker only when the answer is truncated, and sends no marker for the first page', async () => {
    answer = () => rolesXml(roleXml('b', '/'), false, 'm-3');

    const page = await readRolePage(endpoint, undefined, signal());

    expect(sent[0]?.params.has('Marker')).toBe(false);
    expect(page).not.toHaveProperty('nextMarker');
  });

  it('is a source read again on every opening, a page at a time on its marker, matched by the ARN', async () => {
    answer = (params) =>
      params.get('Marker') === 'next' ? rolesXml(roleXml('b', '/'), false) : rolesXml(roleXml('a', '/'), true, 'next');
    const source = roleChoices(endpoint, (role) => ({ description: role.arn }));

    expect(source.readAgainOnOpen).toBe(true);
    expect(source.operation).toBe('ListRoles');
    const first = await source.read(endpoint, '', undefined, signal());
    expect(first.items.map(({ name }) => name)).toEqual(['a']);
    expect(first.next).toBe('next');
    const second = await source.read(endpoint, '', first.next, signal());
    expect(second.items.map(({ name }) => name)).toEqual(['b']);
    expect(second.next).toBeUndefined();
    expect(source.optionOf({ name: 'a', arn: 'arn:aws:iam::000000000000:role/a' })).toEqual({
      value: 'arn:aws:iam::000000000000:role/a',
      label: 'a',
      description: 'arn:aws:iam::000000000000:role/a',
    });
  });
});

describe('whether a trust policy allows a service', () => {
  const statement = (fields: object) => JSON.stringify({ Version: '2012-10-17', Statement: [fields] });
  const allow = (Service: unknown, Effect = 'Allow', Action: unknown = 'sts:AssumeRole') =>
    statement({ Effect, Principal: { Service }, Action });

  const cases: [string, string, boolean, boolean][] = [
    ['a Principal.Service that is that string', allow('states.amazonaws.com'), true, false],
    ['an array holding it', allow(['lambda.amazonaws.com', 'states.amazonaws.com']), true, true],
    ['an array of other services', allow(['ec2.amazonaws.com', 'events.amazonaws.com']), false, false],
    ['the same statement as Deny', allow('states.amazonaws.com', 'Deny'), false, false],
    ['another action', allow('states.amazonaws.com', 'Allow', 'sts:TagSession'), false, false],
    ['the action sts:*', allow('states.amazonaws.com', 'Allow', 'sts:*'), true, false],
    ['the action *', allow('states.amazonaws.com', 'Allow', '*'), true, false],
    ['sts:* in an array', allow('lambda.amazonaws.com', 'Allow', ['sts:TagSession', 'sts:*']), false, true],
    ['* in an array', allow('lambda.amazonaws.com', 'Allow', ['*']), false, true],
    ['sts:* as Deny', allow('states.amazonaws.com', 'Deny', 'sts:*'), false, false],
    ['another service’s wildcard, ec2:*', allow('states.amazonaws.com', 'Allow', 'ec2:*'), false, false],
    ['the action in an array', allow('lambda.amazonaws.com', 'Allow', ['sts:AssumeRole']), false, true],
    ['the policy percent-encoded', encodeURIComponent(allow('states.amazonaws.com')), true, false],
    ['a text that parses neither way', '%E0%A4%A{not json', false, false],
    [
      'a single statement as an object',
      JSON.stringify({
        Statement: { Effect: 'Allow', Principal: { Service: 'states.amazonaws.com' }, Action: 'sts:AssumeRole' },
      }),
      true,
      false,
    ],
  ];

  it.each(cases)('%s', (_, policy, states, lambda) => {
    expect(trustsService(policy, 'states.amazonaws.com')).toBe(states);
    expect(trustsService(policy, 'lambda.amazonaws.com')).toBe(lambda);
  });

  it('allows nothing without a policy', () => {
    expect(trustsService(undefined, 'states.amazonaws.com')).toBe(false);
  });
});

describe('a refused read', () => {
  it('carries ListRoles and the emulator’s reason', async () => {
    answer = () =>
      new Response(
        '<ErrorResponse><Error><Type>Sender</Type><Code>AccessDenied</Code><Message>not allowed</Message></Error></ErrorResponse>',
        { status: 403, headers: XML },
      );

    const error = await readRolePage(endpoint, undefined, signal()).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(RequestError);
    expect((error as RequestError).failure).toEqual({
      kind: 'access-denied',
      operation: 'ListRoles',
      message: 'not allowed',
    });
  });

  it('of another code carries its code and message', async () => {
    answer = () =>
      new Response(
        '<ErrorResponse><Error><Type>Sender</Type><Code>ServiceFailure</Code><Message>broken</Message></Error></ErrorResponse>',
        { status: 500, headers: XML },
      );

    const error = (await readRolePage(endpoint, undefined, signal()).catch(
      (reason: unknown) => reason,
    )) as RequestError;

    expect(error.failure).toMatchObject({
      kind: 'other',
      operation: 'ListRoles',
      code: 'ServiceFailure',
      message: 'broken',
    });
  });
});

it('names no service but IAM’s: its one SDK client is IAM’s, and it reads from no service folder', async () => {
  const { default: source } = await import('./role-choices?raw');
  const imports = [...source.matchAll(/from '([^']+)'/g)].map(([, from]) => from);
  expect(imports.filter((from) => from?.startsWith('@aws-sdk/'))).toEqual(['@aws-sdk/client-iam']);
  expect(imports.some((from) => from?.includes('services/'))).toBe(false);
});

describe('a source narrowed to a principal', () => {
  const lambda = 'lambda.amazonaws.com';
  const ecs = 'ecs-tasks.amazonaws.com';
  const policy = (service: string) =>
    encodeURIComponent(
      JSON.stringify({ Statement: { Effect: 'Allow', Action: 'sts:AssumeRole', Principal: { Service: service } } }),
    );
  const read = (principal = lambda) =>
    roleChoices(endpoint, undefined, principal).read(endpoint, '', undefined, signal());

  it('offers only roles that trust the selected principal and keys each narrowing separately', async () => {
    answer = () =>
      rolesXml(
        roleXml('lambda', '/', policy(lambda)) + roleXml('ecs', '/', policy(ecs)) + roleXml('bad', '/', '%garbage'),
        false,
      );

    expect((await read()).items.map(({ name }) => name)).toEqual(['lambda']);
    expect((await read(ecs)).items.map(({ name }) => name)).toEqual(['ecs']);
    expect(roleChoices(endpoint, undefined, lambda).key).not.toEqual(roleChoices(endpoint, undefined, ecs).key);
    expect(roleChoices(endpoint, undefined, lambda).key).not.toEqual(roleChoices(endpoint).key);
    expect((await roleChoices(endpoint).read(endpoint, '', undefined, signal())).items.map(({ name }) => name)).toEqual(
      ['lambda', 'ecs', 'bad'],
    );
  });

  it('passes over an empty narrowed page when it has a marker and ends when there is no marker', async () => {
    answer = (params) =>
      params.get('Marker') === 'next'
        ? rolesXml(roleXml('lambda', '/', policy(lambda)), false)
        : rolesXml(roleXml('ecs', '/', policy(ecs)), true, 'next');

    expect((await read()).items.map(({ name }) => name)).toEqual(['lambda']);
    expect(sent.map(({ params }) => params.get('Marker'))).toEqual([null, 'next']);

    answer = () => rolesXml(roleXml('ecs', '/', policy(ecs)), false);
    expect(await read()).toEqual({ items: [] });
  });

  it('reports ListRoles when the emulator answers 501', async () => {
    answer = () =>
      new Response('<ErrorResponse><Error><Code>NotImplemented</Code></Error></ErrorResponse>', {
        status: 501,
        headers: XML,
      });

    await expect(read()).rejects.toMatchObject({ failure: { kind: 'not-implemented', operation: 'ListRoles' } });
  });
});
