import { LambdaClient, ListVersionsByFunctionCommand } from '@aws-sdk/client-lambda';

import { createAwsClient } from '../../../../lib/aws/client-factory';
import { sendRequest } from '../../../../lib/aws/request';

export const LIST_VERSIONS = 'ListVersionsByFunction';

const clients = new Map<string, LambdaClient>();

function lambdaClient(endpoint: string): LambdaClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(LambdaClient, { endpoint });
    clients.set(endpoint, client);
  }
  return client;
}

/** Read the version page for the given function name or ARN, retaining the SDK's qualified ARNs. */
export function listFunctionVersionPage(
  endpoint: string,
  functionName: string,
  marker: string | undefined,
  signal: AbortSignal,
  pageSize?: number,
) {
  const command = new ListVersionsByFunctionCommand({
    FunctionName: functionName,
    Marker: marker,
    ...(pageSize === undefined ? {} : { MaxItems: pageSize }),
  });
  return sendRequest(LIST_VERSIONS, (abortSignal) => lambdaClient(endpoint).send(command, { abortSignal }), signal);
}
