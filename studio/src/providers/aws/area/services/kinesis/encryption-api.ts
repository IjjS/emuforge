import { StartStreamEncryptionCommand, StopStreamEncryptionCommand } from '@aws-sdk/client-kinesis';

import { sendRequest } from '../../../../../lib/aws/request';
import { kinesisClient } from './client';

export const ENCRYPTION_OPERATIONS = {
  start: 'StartStreamEncryption',
  stop: 'StopStreamEncryption',
} as const;

export async function startStreamEncryption(endpoint: string, arn: string, keyArn: string, signal: AbortSignal) {
  const command = new StartStreamEncryptionCommand({ StreamARN: arn, EncryptionType: 'KMS', KeyId: keyArn });
  await sendRequest(
    ENCRYPTION_OPERATIONS.start,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function stopStreamEncryption(endpoint: string, arn: string, keyReference: string, signal: AbortSignal) {
  const command = new StopStreamEncryptionCommand({ StreamARN: arn, EncryptionType: 'KMS', KeyId: keyReference });
  await sendRequest(
    ENCRYPTION_OPERATIONS.stop,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
