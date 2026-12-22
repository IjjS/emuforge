import {
  DescribeSecretCommand,
  GetSecretValueCommand,
  type GetSecretValueCommandInput,
} from '@aws-sdk/client-secrets-manager';

import { sendRequest } from '../../../../../lib/aws/request';
import { secretsManagerClient } from '../../components/list-secrets';

export { LIST_SECRETS, listSecrets, secretsManagerClient } from '../../components/list-secrets';
export const DESCRIBE_SECRET = 'DescribeSecret';
export const GET_SECRET_VALUE = 'GetSecretValue';

export function describeSecret(endpoint: string, name: string, signal: AbortSignal) {
  return sendRequest(
    DESCRIBE_SECRET,
    (abortSignal) =>
      secretsManagerClient(endpoint).send(new DescribeSecretCommand({ SecretId: name }), { abortSignal }),
    signal,
  );
}

export function getSecretValue(endpoint: string, input: GetSecretValueCommandInput, signal: AbortSignal) {
  return sendRequest(
    GET_SECRET_VALUE,
    (abortSignal) => secretsManagerClient(endpoint).send(new GetSecretValueCommand(input), { abortSignal }),
    signal,
  );
}
