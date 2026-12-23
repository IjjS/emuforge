import {
  CreateGraphqlApiCommand,
  UpdateGraphqlApiCommand,
  type CreateGraphqlApiRequest,
  type UpdateGraphqlApiRequest,
} from '@aws-sdk/client-appsync';

import { sendRequest } from '../../../../../lib/aws/request';
import { appsyncClient } from './api';

export const FORM_OPERATIONS = {
  create: 'CreateGraphqlApi',
  edit: 'UpdateGraphqlApi',
} as const;

export async function createGraphqlApi(
  endpoint: string,
  input: CreateGraphqlApiRequest,
  signal: AbortSignal,
): Promise<string | undefined> {
  const command = new CreateGraphqlApiCommand(input);
  const { graphqlApi } = await sendRequest(
    FORM_OPERATIONS.create,
    (abortSignal) => appsyncClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return graphqlApi?.apiId || undefined;
}

export async function updateGraphqlApi(
  endpoint: string,
  input: UpdateGraphqlApiRequest,
  signal: AbortSignal,
): Promise<void> {
  const command = new UpdateGraphqlApiCommand(input);
  await sendRequest(
    FORM_OPERATIONS.edit,
    (abortSignal) => appsyncClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
