import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../lib/aws/client-factory';
import { addFunctionPermission, readFunctionPolicy, removeFunctionPermission, UNREADABLE_POLICY } from './policy-api';

const endpoint = engineEndpoint(9718);
const name = 'orders';
const functionPath = '/2015-03-31/functions/orders';
const policyPath = `${functionPath}/policy`;
const requests: Request[] = [];
const signal = () => new AbortController().signal;
let answer: (request: Request) => Response;

const statement = {
  Sid: 'external',
  Effect: 'Allow',
  Principal: { AWS: 'arn:aws:iam::000000000123:root', Service: ['events.amazonaws.com', 's3.amazonaws.com'] },
  Action: ['lambda:InvokeFunction', 'lambda:GetFunction'],
  Resource: 'arn:aws:lambda:us-east-1:000000000000:function:orders',
  Condition: {
    StringEquals: { 'AWS:SourceAccount': '000000000123', 'aws:PrincipalOrgID': 'o-0123456789' },
    Bool: { 'lambda:InvokedViaFunctionUrl': 'false' },
  },
};
const rejected = (status: number, code: string, message: string) =>
  Response.json({ message }, { status, headers: { 'x-amzn-errortype': code } });

beforeEach(() => {
  requests.length = 0;
  answer = () => Response.json({ Policy: JSON.stringify({ Statement: [statement] }), RevisionId: 'policy-revision' });
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(request.url);
    if (url.pathname === '/__emuforge/session') return Response.json({ token: 'lambda-policy-test' });
    expect(url.origin).toBe(endpoint);
    expect(url.searchParams.has('Qualifier')).toBe(false);
    requests.push(request.clone());
    return answer(request);
  });
});

afterEach(() => vi.unstubAllGlobals());

it('reads the unqualified policy and preserves the full statements and revision', async () => {
  await expect(readFunctionPolicy(endpoint, name, signal())).resolves.toStrictEqual({
    kind: 'present',
    statements: [statement],
    revisionId: 'policy-revision',
  });
  expect(requests.map(({ method, url }) => [method, new URL(url).pathname])).toEqual([['GET', policyPath]]);
});

it.each([
  [undefined],
  ['not json'],
  [JSON.stringify({ Statement: statement })],
  [JSON.stringify({ Statement: [statement, { ...statement, Sid: undefined }] })],
  [JSON.stringify({ Statement: [{ ...statement, Sid: '' }] })],
  [JSON.stringify({ Statement: [{ ...statement, Condition: { StringEquals: 'bad' } }] })],
])('reports unusable policy %s without partial success or a fallback lookup', async (Policy) => {
  answer = () => Response.json({ Policy });
  await expect(readFunctionPolicy(endpoint, name, signal())).rejects.toMatchObject({
    failure: { kind: 'other', operation: 'GetPolicy', message: UNREADABLE_POLICY },
  });
  expect(requests).toHaveLength(1);
});

it('checks function existence afresh after a policy 404 and retains the exact verification refusal', async () => {
  let exists = true;
  answer = ({ url }) =>
    new URL(url).pathname === policyPath
      ? rejected(404, 'ResourceNotFoundException', 'Missing policy.')
      : exists
        ? Response.json({ Configuration: { FunctionName: name, RevisionId: 'function-revision' } })
        : rejected(404, 'ResourceNotFoundException', 'Function no longer exists.');
  await expect(readFunctionPolicy(endpoint, name, signal())).resolves.toEqual({ kind: 'absent' });
  exists = false;
  await expect(readFunctionPolicy(endpoint, name, signal())).rejects.toMatchObject({
    failure: { operation: 'GetFunction', code: 'ResourceNotFoundException', message: 'Function no longer exists.' },
  });
  expect(requests.map(({ url }) => new URL(url).pathname)).toEqual([
    policyPath,
    functionPath,
    policyPath,
    functionPath,
  ]);
});

it.each([
  [404, 'NotFound'],
  [400, 'ResourceNotFoundException'],
  [403, 'AccessDeniedException'],
])('does not check existence for policy failure %s %s', async (status, code) => {
  answer = () => rejected(status, code, 'Policy read refused.');
  await expect(readFunctionPolicy(endpoint, name, signal())).rejects.toMatchObject({
    failure: { operation: 'GetPolicy', message: 'Policy read refused.' },
  });
  expect(requests).toHaveLength(1);
});

it('sends only the unqualified function, supplied fields and revision, and accepts bodyless removal', async () => {
  answer = ({ method }) =>
    method === 'DELETE' ? new Response(null, { status: 204 }) : Response.json({}, { status: 201 });
  const required = { StatementId: 'From_Event', Principal: 'events.amazonaws.com', Action: 'lambda:InvokeFunction' };
  const optional = {
    SourceArn: 'arn:aws:events:us-east-1:000000000000:rule/orders-*',
    SourceAccount: '000000000123',
    EventSourceToken: 'token.1_a-b',
    PrincipalOrgID: 'o-0123456789',
    FunctionUrlAuthType: 'AWS_IAM' as const,
    InvokedViaFunctionUrl: false,
  };
  await addFunctionPermission(endpoint, name, required, undefined, signal());
  await addFunctionPermission(endpoint, name, { ...required, ...optional }, 'policy-revision', signal());
  await expect(
    removeFunctionPermission(endpoint, name, 'fRoM_Event', 'other revision', signal()),
  ).resolves.toBeUndefined();
  expect(requests.map(({ method, url }) => [method, new URL(url).pathname])).toEqual([
    ['POST', policyPath],
    ['POST', policyPath],
    ['DELETE', `${policyPath}/fRoM_Event`],
  ]);
  expect(await requests[0]?.json()).toStrictEqual(required);
  expect(await requests[1]?.json()).toStrictEqual({ ...required, ...optional, RevisionId: 'policy-revision' });
  expect(requests.map(({ url }) => new URL(url).searchParams.get('RevisionId'))[2]).toBe('other revision');
});

it('retains the operation and supplied error details on refused writes', async () => {
  answer = ({ method }) =>
    method === 'POST'
      ? rejected(412, 'PreconditionFailedException', 'Policy revision was stale.')
      : rejected(404, 'ResourceNotFoundException', 'No such statement.');
  await expect(
    addFunctionPermission(
      endpoint,
      name,
      { StatementId: 'test', Principal: '*', Action: 'lambda:InvokeFunction' },
      'stale',
      signal(),
    ),
  ).rejects.toMatchObject({
    failure: { operation: 'AddPermission', code: 'PreconditionFailedException', message: 'Policy revision was stale.' },
  });
  await expect(removeFunctionPermission(endpoint, name, 'test', 'stale', signal())).rejects.toMatchObject({
    failure: { operation: 'RemovePermission', code: 'ResourceNotFoundException', message: 'No such statement.' },
  });
  expect(requests).toHaveLength(2);
});
