export const APPSYNC_PATH = '/aws/appsync';
export const GRAPHQL_APIS_PATH = `${APPSYNC_PATH}/graphql-apis`;
export const GRAPHQL_API_PATH = `${GRAPHQL_APIS_PATH}/{api_id}`;
export const CREATE_API_PATH = `${GRAPHQL_APIS_PATH}/create`;
export const EDIT_API_PATH = `${GRAPHQL_API_PATH}/edit`;

export const GRAPHQL_APIS_TITLE = 'GraphQL APIs';
export const CREATE_API_TITLE = 'Create GraphQL API';
export const EDIT_API_TITLE = 'Edit GraphQL API';

export function graphqlApiPath(id: string): string {
  return `${GRAPHQL_APIS_PATH}/${encodeURIComponent(id)}`;
}

export function editApiPath(id: string): string {
  return `${graphqlApiPath(id)}/edit`;
}
