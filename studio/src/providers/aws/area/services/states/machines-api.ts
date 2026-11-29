import { DeleteStateMachineCommand, ListStateMachinesCommand } from '@aws-sdk/client-sfn';

import { sendStates } from './clients';
import { machineName } from './format';

// The calls of the state machines list (issue 86, design task 1 and task 6), through the engine: `ListStateMachines`
// a page at a time on the API's own token, and `DeleteStateMachine`. Every value is the emulator's, as it came; a
// failure rejects with the shared `RequestError` naming its operation.

/** The operations of the state machines list, as a failure names them. */
export const OPERATIONS = {
  listStateMachines: 'ListStateMachines',
  deleteStateMachine: 'DeleteStateMachine',
} as const;

/** The machines a page of `ListStateMachines` asks for. */
export const PAGE_SIZE = 25;

/** One row of the list: its ARN, its name (the emulator's, else the one its ARN ends with) and what the answer gave. */
export interface StateMachineRow {
  arn: string;
  name: string;
  type?: string;
  creationDate?: Date;
}

/** One page of the list: its rows in the API's order, and the token of the next page when the API gave one. */
export interface MachinePage {
  items: StateMachineRow[];
  next?: string;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** `ListStateMachines` of one page: the token of the page before, none for the first. */
export async function listStateMachines(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<MachinePage> {
  const output = await sendStates(
    endpoint,
    OPERATIONS.listStateMachines,
    (client, abortSignal) =>
      client.send(
        new ListStateMachinesCommand({
          maxResults: PAGE_SIZE,
          ...(token === undefined ? {} : { nextToken: token }),
        }),
        { abortSignal },
      ),
    signal,
  );
  const items = (output.stateMachines ?? []).flatMap((machine): StateMachineRow[] => {
    const arn = text(machine.stateMachineArn);
    if (arn === undefined) {
      return [];
    }
    const type = text(machine.type);
    return [
      {
        arn,
        name: text(machine.name) ?? machineName(arn) ?? arn,
        ...(type === undefined ? {} : { type }),
        ...(machine.creationDate === undefined ? {} : { creationDate: machine.creationDate }),
      },
    ];
  });
  const next = text(output.nextToken);
  return next === undefined ? { items } : { items, next };
}

/** `DeleteStateMachine` of the machine `arn`. The emulator answers 200 for a machine already gone. */
export async function deleteStateMachine(endpoint: string, arn: string, signal: AbortSignal): Promise<void> {
  await sendStates(
    endpoint,
    OPERATIONS.deleteStateMachine,
    (client, abortSignal) => client.send(new DeleteStateMachineCommand({ stateMachineArn: arn }), { abortSignal }),
    signal,
  );
}
