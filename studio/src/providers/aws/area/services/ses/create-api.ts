import {
  CreateEmailIdentityCommand,
  type CreateEmailIdentityRequest,
  type CreateEmailIdentityResponse,
} from '@aws-sdk/client-sesv2';

import { sendRequest } from '../../../../../lib/aws/request';
import { sesClient } from './api';

export const CREATE_EMAIL_IDENTITY = 'CreateEmailIdentity';

export function createEmailIdentity(
  endpoint: string,
  input: CreateEmailIdentityRequest,
  signal: AbortSignal,
): Promise<CreateEmailIdentityResponse> {
  return sendRequest(
    CREATE_EMAIL_IDENTITY,
    (abortSignal) => sesClient(endpoint).send(new CreateEmailIdentityCommand(input), { abortSignal }),
    signal,
  );
}
