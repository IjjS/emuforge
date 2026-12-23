import { ListVersionsByFunctionCommand } from '@aws-sdk/client-lambda';

import { sendLambda } from '../lib/lambda-client';

export const LIST_VERSIONS = 'ListVersionsByFunction';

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
  return sendLambda(endpoint, LIST_VERSIONS, (client, abortSignal) => client.send(command, { abortSignal }), signal);
}
