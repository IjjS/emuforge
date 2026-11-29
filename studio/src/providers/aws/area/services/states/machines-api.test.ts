import { DeleteStateMachineCommand, ListStateMachinesCommand, SFNClient } from '@aws-sdk/client-sfn';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { deleteStateMachine, listStateMachines } from './machines-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const ACCOUNT = 'arn:aws:states:us-east-1:000000000000';
const machineArn = (name: string) => `${ACCOUNT}:stateMachine:${name}`;

// Each test has an engine address of its own, so the client made for it is the one the test gives.
let port = 8500;
function fakeClient(): SFNClient & { send: ReturnType<typeof vi.fn> } {
  port += 1;
  const client = { send: vi.fn() };
  vi.mocked(createAwsClient).mockReturnValue(client as unknown as SFNClient);
  return client as unknown as SFNClient & { send: ReturnType<typeof vi.fn> };
}
function nextEndpoint(): string {
  return `http://127.0.0.1:${String(port + 1)}`;
}

beforeEach(() => {
  vi.mocked(createAwsClient).mockReset();
});

describe('listStateMachines', () => {
  it('asks for one page of 25 with the token given, and the answer token gives the next page', async () => {
    const client = fakeClient();
    const endpoint = nextEndpoint();
    client.send.mockResolvedValueOnce({ stateMachines: [], nextToken: 'page-2' });
    const page = await listStateMachines(endpoint, 'page-1', new AbortController().signal);
    const command = client.send.mock.calls[0]?.[0] as ListStateMachinesCommand;
    expect(command).toBeInstanceOf(ListStateMachinesCommand);
    expect(command.input).toEqual({ maxResults: 25, nextToken: 'page-1' });
    expect(page).toEqual({ items: [], next: 'page-2' });
  });

  it('asks without a token for the first page, and a page without a token has no next page', async () => {
    const client = fakeClient();
    const endpoint = nextEndpoint();
    client.send.mockResolvedValueOnce({ stateMachines: [] });
    const page = await listStateMachines(endpoint, undefined, new AbortController().signal);
    const command = client.send.mock.calls[0]?.[0] as ListStateMachinesCommand;
    expect(command.input).toEqual({ maxResults: 25 });
    expect(page).toEqual({ items: [] });
    expect(page).not.toHaveProperty('next');
  });

  it('gives each row its ARN, its name, its type and its creation time, an absent member left absent', async () => {
    const client = fakeClient();
    const endpoint = nextEndpoint();
    const created = new Date('2026-11-29T10:00:00Z');
    client.send.mockResolvedValueOnce({
      stateMachines: [
        { stateMachineArn: machineArn('orders'), name: 'orders', type: 'STANDARD', creationDate: created },
        { stateMachineArn: machineArn('ship') },
      ],
    });
    const page = await listStateMachines(endpoint, undefined, new AbortController().signal);
    expect(page.items).toEqual([
      { arn: machineArn('orders'), name: 'orders', type: 'STANDARD', creationDate: created },
      { arn: machineArn('ship'), name: 'ship' },
    ]);
    expect(page.items[1]).not.toHaveProperty('type');
    expect(page.items[1]).not.toHaveProperty('creationDate');
  });

  it('a refusal, a wrong token included, carries its operation and the emulator code and message', async () => {
    const client = fakeClient();
    const endpoint = nextEndpoint();
    client.send.mockRejectedValueOnce({
      name: 'InvalidToken',
      $fault: 'client',
      message: 'Invalid Token: The provided token is invalid',
      $metadata: { httpStatusCode: 400 },
    });
    await expect(listStateMachines(endpoint, 'bad', new AbortController().signal)).rejects.toMatchObject({
      failure: {
        kind: 'other',
        operation: 'ListStateMachines',
        code: 'InvalidToken',
        message: 'Invalid Token: The provided token is invalid',
      },
    });
  });

  it('ends at once when its signal aborts', async () => {
    fakeClient();
    const endpoint = nextEndpoint();
    const controller = new AbortController();
    const pending = listStateMachines(endpoint, undefined, controller.signal);
    const reason = new Error('Page left');
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
  });
});

describe('deleteStateMachine', () => {
  it('sends DeleteStateMachine with the ARN given', async () => {
    const client = fakeClient();
    const endpoint = nextEndpoint();
    client.send.mockResolvedValueOnce({});
    await deleteStateMachine(endpoint, machineArn('orders'), new AbortController().signal);
    const command = client.send.mock.calls[0]?.[0] as DeleteStateMachineCommand;
    expect(command).toBeInstanceOf(DeleteStateMachineCommand);
    expect(command.input).toEqual({ stateMachineArn: machineArn('orders') });
  });

  it('a refusal carries the operation name', async () => {
    const client = fakeClient();
    const endpoint = nextEndpoint();
    client.send.mockRejectedValueOnce({ $metadata: { httpStatusCode: 501 } });
    await expect(
      deleteStateMachine(endpoint, machineArn('orders'), new AbortController().signal),
    ).rejects.toMatchObject({ failure: { kind: 'not-implemented', operation: 'DeleteStateMachine' } });
  });

  it('ends at once when its signal aborts', async () => {
    fakeClient();
    const endpoint = nextEndpoint();
    const controller = new AbortController();
    const pending = deleteStateMachine(endpoint, machineArn('orders'), controller.signal);
    const reason = new Error('Page left');
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
  });
});
