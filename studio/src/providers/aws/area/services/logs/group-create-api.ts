import { CreateLogGroupCommand, PutRetentionPolicyCommand } from '@aws-sdk/client-cloudwatch-logs';

import { sendLogs } from '../../lib/cloudwatch-logs-client';
import type { CreateLogGroupInput } from './group-form';

export const GROUP_CREATE_OPERATIONS = {
  createLogGroup: 'CreateLogGroup',
  putRetentionPolicy: 'PutRetentionPolicy',
} as const;

export function createLogGroup(endpoint: string, input: CreateLogGroupInput, signal: AbortSignal) {
  return sendLogs(
    endpoint,
    GROUP_CREATE_OPERATIONS.createLogGroup,
    // The SDK's class enumeration lacks ESSENTIALS, which the emulator takes; the request sends the text as it is.
    (client, abortSignal) =>
      client.send(new CreateLogGroupCommand(input as ConstructorParameters<typeof CreateLogGroupCommand>[0]), {
        abortSignal,
      }),
    signal,
  );
}

export function putRetentionPolicy(endpoint: string, name: string, days: number, signal: AbortSignal) {
  return sendLogs(
    endpoint,
    GROUP_CREATE_OPERATIONS.putRetentionPolicy,
    (client, abortSignal) =>
      client.send(new PutRetentionPolicyCommand({ logGroupName: name, retentionInDays: days }), { abortSignal }),
    signal,
  );
}
