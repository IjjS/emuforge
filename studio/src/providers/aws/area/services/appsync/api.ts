import { AppSyncClient, GetGraphqlApiCommand, ListGraphqlApisCommand, type GraphqlApi } from '@aws-sdk/client-appsync';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { RequestError, sendRequest } from '../../../../../lib/aws/request';
import type { TokenPage } from '../../components/use-token-listing';

export type ListedGraphqlApi = GraphqlApi & { apiId: string };
export type GraphqlApiRead = { found: true; api: GraphqlApi } | { found: false };

export const OPERATIONS = {
  listGraphqlApis: 'ListGraphqlApis',
  getGraphqlApi: 'GetGraphqlApi',
} as const;

const clients = new Map<string, AppSyncClient>();

export function appsyncClient(endpoint: string): AppSyncClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(AppSyncClient, { endpoint }, { maxAttempts: 1 });
    clients.set(endpoint, client);
  }
  return client;
}

function hasApiId(api: GraphqlApi): api is ListedGraphqlApi {
  return api.apiId !== undefined && api.apiId !== '';
}

export async function listGraphqlApis(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<ListedGraphqlApi>> {
  const command = new ListGraphqlApisCommand({
    maxResults: 10,
    ...(token === undefined ? {} : { nextToken: token }),
  });
  const answer = await sendRequest(
    OPERATIONS.listGraphqlApis,
    (abortSignal) => appsyncClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return {
    items: (answer.graphqlApis ?? []).filter(hasApiId),
    ...(answer.nextToken ? { next: answer.nextToken } : {}),
  };
}

export function isGraphqlApiMissing(error: unknown): boolean {
  return (
    error instanceof RequestError &&
    error.failure.kind === 'other' &&
    error.failure.sessionRefused !== true &&
    error.failure.code === 'NotFoundException'
  );
}

export async function getGraphqlApi(endpoint: string, id: string, signal: AbortSignal): Promise<GraphqlApiRead> {
  const command = new GetGraphqlApiCommand({ apiId: id });
  try {
    const { graphqlApi } = await sendRequest(
      OPERATIONS.getGraphqlApi,
      (abortSignal) => appsyncClient(endpoint).send(command, { abortSignal }),
      signal,
    );
    if (graphqlApi === undefined) {
      throw new RequestError({
        kind: 'other',
        operation: OPERATIONS.getGraphqlApi,
        code: 'The response did not contain a GraphQL API',
      });
    }
    return { found: true, api: graphqlApi };
  } catch (error) {
    if (isGraphqlApiMissing(error)) return { found: false };
    throw error;
  }
}
