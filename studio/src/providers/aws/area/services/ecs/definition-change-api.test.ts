// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../lib/aws/client-factory';
import { RequestError } from '../../../../../lib/aws/request';
import { deleteRevisions, deregisterRevision } from './definition-change-api';

let sent: { operation: string | null; body: unknown }[];
let output: unknown;
let status: number;
let endpoint: string;
let port = 9870;

const signal = () => new AbortController().signal;
const arn = (value: string) => `arn:aws:ecs:us-east-1:000000000000:task-definition/${value}`;

beforeEach(() => {
  sent = [];
  output = {};
  status = 200;
  endpoint = engineEndpoint(++port);
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') {
      return Response.json({ token: 'emuforge-test-ecs-610' });
    }
    sent.push({ operation: request.headers.get('x-amz-target')?.split('.')[1] ?? null, body: await request.json() });
    return new Response(JSON.stringify(output), { status, headers: { 'content-type': 'application/x-amz-json-1.1' } });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('deregisterRevision', () => {
  it('sends one deregister for the family and revision and resolves on the answer', async () => {
    output = { taskDefinition: { taskDefinitionArn: arn('web:3'), status: 'INACTIVE' } };
    await expect(deregisterRevision(endpoint, 'web', 3, signal())).resolves.toBeUndefined();
    expect(sent).toEqual([{ operation: 'DeregisterTaskDefinition', body: { taskDefinition: 'web:3' } }]);
  });

  it('throws the refusal mapped by sendRequest with the operation name', async () => {
    status = 400;
    output = { __type: 'ClientException', message: 'Unable to describe task definition.' };
    const request = deregisterRevision(endpoint, 'web', 3, signal());
    await expect(request).rejects.toBeInstanceOf(RequestError);
    await expect(request).rejects.toMatchObject({
      failure: {
        kind: 'other',
        operation: 'DeregisterTaskDefinition',
        code: 'ClientException',
        message: 'Unable to describe task definition.',
      },
    });
  });
});

describe('deleteRevisions', () => {
  it('sends one delete with the values as given and in order', async () => {
    await deleteRevisions(endpoint, ['web:1', 'web:2'], signal());
    expect(sent).toEqual([{ operation: 'DeleteTaskDefinitions', body: { taskDefinitions: ['web:1', 'web:2'] } }]);
  });

  it('reports both the deleted revision and each refusal from the response', async () => {
    output = {
      taskDefinitions: [{ taskDefinitionArn: arn('web:1'), family: 'ignored', revision: 5 }],
      failures: [
        { arn: arn('web:2'), reason: 'Still active.' },
        { arn: arn('web:3'), reason: 'MISSING' },
      ],
    };
    await expect(deleteRevisions(endpoint, ['web:1', 'web:2', 'web:3'], signal())).resolves.toEqual({
      deleted: ['web:1'],
      failures: [
        { value: 'web:2', reason: 'Still active.' },
        { value: 'web:3', reason: 'MISSING' },
      ],
    });
  });

  it('uses the family and revision when there is no task definition ARN', async () => {
    output = { taskDefinitions: [{ family: 'web', revision: 1 }] };
    await expect(deleteRevisions(endpoint, ['web:1'], signal())).resolves.toEqual({
      deleted: ['web:1'],
      failures: [],
    });
  });

  it('keeps a failure without a task-definition marker whole, and uses a dash for an absent reason', async () => {
    output = { failures: [{ arn: 'web:1' }] };
    await expect(deleteRevisions(endpoint, ['web:1'], signal())).resolves.toEqual({
      deleted: [],
      failures: [{ value: 'web:1', reason: '-' }],
    });
  });

  it('keeps colons and slashes in a name after the last marker', async () => {
    output = { failures: [{ arn: arn('unused/task-definition/web/api:blue:3'), reason: 'MISSING' }] };
    await expect(deleteRevisions(endpoint, ['web/api:blue:3'], signal())).resolves.toEqual({
      deleted: [],
      failures: [{ value: 'web/api:blue:3', reason: 'MISSING' }],
    });
  });

  it('throws when the delete request itself is refused', async () => {
    status = 400;
    output = { __type: 'InvalidParameterException', message: 'Size exceeds 10' };
    await expect(deleteRevisions(endpoint, ['web:1'], signal())).rejects.toMatchObject({
      failure: {
        kind: 'other',
        operation: 'DeleteTaskDefinitions',
        code: 'InvalidParameterException',
        message: 'Size exceeds 10',
      },
    });
  });
});
