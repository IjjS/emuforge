import { DeleteStateMachineCommand, ListStateMachinesCommand, SFNClient } from '@aws-sdk/client-sfn';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { deleteStateMachine, listStateMachines } from './machines-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const ACCOUNT = 'arn:aws:states:us-east-1:000000000000';
const machineArn = (name: string) => `${ACCOUNT}:stateMachine:${name}`;

// Each test has an engine address of its own, so the client the factory makes for it is the one the test gives.
let addresses = 0;
function fakeClient() {
  addresses += 1;
  const send = vi.fn();
  const client = { send };
  vi.mocked(createAwsClient).mockReturnValue(client as unknown as SFNClient);
  return { send };
}
function freshEndpoint(): string {
  return `http://127.0.0.1:${String(8500 + addresses)}`;
}

beforeEach(() => {
  vi.mocked(createAwsClient).mockReset();
});

describe('listStateMachines', () => {
  it('asks for one page of 25 with the token given, and the answer token gives the next page', async () => {
    const { send } = fakeClient();
    send.mockResolvedValueOnce({ stateMachines: [], nextToken: 'page-2' });
    const page = await listStateMachines(freshEndpoint(), 'page-1', new AbortController().signal);
    const command = send.mock.calls[0]?.[0] as ListStateMachinesCommand;
    expect(command).toBeInstanceOf(ListStateMachinesCommand);
    expect(command.input).toEqual({ maxResults: 25, nextToken: 'page-1' });
    expect(page).toEqual({ items: [], next: 'page-2' });
  });

  it('asks without a token for the first page, and a page without a token has no next page', async () => {
    const { send } = fakeClient();
    send.mockResolvedValueOnce({ stateMachines: [] });
    const page = await listStateMachines(freshEndpoint(), undefined, new AbortController().signal);
    const command = send.mock.calls[0]?.[0] as ListStateMachinesCommand;
    expect(command.input).toEqual({ maxResults: 25 });
    expect(page).toEqual({ items: [] });
    expect(page).not.toHaveProperty('next');
  });

  it('gives each row its ARN, its name, its type and its creation time, and an absent member is absent', async () => {
    const { send } = fakeClient();
    const created = new Date('2026-11-29T10:00:00Z');
    send.mockResolvedValueOnce({
      stateMachines: [
        { stateMachineArn: machineArn('orders'), name: 'orders', type: 'STANDARD', creationDate: created },
        { stateMachineArn: machineArn('ship') },
      ],
    });
    const page = await listStateMachines(freshEndpoint(), undefined, new AbortController().signal);
    expect(page.items).toEqual([
      { arn: machineArn('orders'), name: 'orders', type: 'STANDARD', creationDate: created },
      { arn: machineArn('ship') },
    ]);
    expect(page.items[1]).not.toHaveProperty('name');
    expect(page.items[1]).not.toHaveProperty('type');
    expect(page.items[1]).not.toHaveProperty('creationDate');
  });

  it.each([
    ['InvalidToken', 'Invalid Token: The provided token is invalid'],
    ['ValidationException', 'The value is not valid'],
  ])('a refusal, %s included, carries ListStateMachines and the emulator code and message', async (code, message) => {
    const { send } = fakeClient();
    send.mockRejectedValueOnce({ name: code, $fault: 'client', message, $metadata: { httpStatusCode: 400 } });
    await expect(listStateMachines(freshEndpoint(), 'bad', new AbortController().signal)).rejects.toMatchObject({
      failure: { kind: 'other', operation: 'ListStateMachines', code, message },
    });
  });

  it('ends at once when its signal aborts', async () => {
    fakeClient();
    const controller = new AbortController();
    const pending = listStateMachines(freshEndpoint(), undefined, controller.signal);
    const reason = new Error('Page left');
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
  });
});

describe('deleteStateMachine', () => {
  it('sends DeleteStateMachine with the ARN given', async () => {
    const { send } = fakeClient();
    send.mockResolvedValueOnce({});
    await deleteStateMachine(freshEndpoint(), machineArn('orders'), new AbortController().signal);
    const command = send.mock.calls[0]?.[0] as DeleteStateMachineCommand;
    expect(command).toBeInstanceOf(DeleteStateMachineCommand);
    expect(command.input).toEqual({ stateMachineArn: machineArn('orders') });
  });

  it('a refusal carries the operation name', async () => {
    const { send } = fakeClient();
    send.mockRejectedValueOnce({ $metadata: { httpStatusCode: 501 } });
    await expect(
      deleteStateMachine(freshEndpoint(), machineArn('orders'), new AbortController().signal),
    ).rejects.toMatchObject({ failure: { kind: 'not-implemented', operation: 'DeleteStateMachine' } });
  });

  it('ends at once when its signal aborts', async () => {
    fakeClient();
    const controller = new AbortController();
    const pending = deleteStateMachine(freshEndpoint(), machineArn('orders'), controller.signal);
    const reason = new Error('Page left');
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
  });
});
