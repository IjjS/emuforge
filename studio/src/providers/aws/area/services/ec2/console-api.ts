import { GetConsoleOutputCommand } from '@aws-sdk/client-ec2';

import { sendEc2, text } from '../../lib/ec2-client';

// An instance's console output (issue 563). The SDK hands `Output` over as the base64 text of the answer, so it is
// decoded here, once.

export const GET_CONSOLE_OUTPUT = 'GetConsoleOutput';

/** What the log holds: its text, nothing returned, or data that is not base64 of UTF-8 text. */
export type ConsoleLog = { kind: 'text'; text: string } | { kind: 'none' } | { kind: 'undecodable' };

export interface ConsoleOutput {
  /** When the instance's output was last updated, as the answer gave it. */
  timestamp?: Date;
  log: ConsoleLog;
}

function decoded(output: string | undefined): ConsoleLog {
  if (output === undefined) {
    return { kind: 'none' };
  }
  try {
    const bytes = Uint8Array.from(atob(output), (character) => character.charCodeAt(0));
    return { kind: 'text', text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) };
  } catch {
    return { kind: 'undecodable' };
  }
}

export async function getConsoleOutput(endpoint: string, id: string, signal: AbortSignal): Promise<ConsoleOutput> {
  const output = await sendEc2(
    endpoint,
    GET_CONSOLE_OUTPUT,
    (client, abortSignal) => client.send(new GetConsoleOutputCommand({ InstanceId: id }), { abortSignal }),
    signal,
  );
  const log = decoded(text(output.Output));
  return output.Timestamp === undefined ? { log } : { timestamp: output.Timestamp, log };
}
