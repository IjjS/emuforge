// Every path of Cognito's screens S1 to S11 (issue 134, requirement section 3), and how a pool id, a client id and a
// username are written into an address and read from it. A pool id and a client id are one path segment each; a
// username is the query value `username`, since it may hold any character. The literal segments `create`, `users`,
// `clients`, `user` and `edit` win over an id: the area's registry orders a literal segment before a parameter.

export const COGNITO_PATH = '/aws/cognito';
export const USER_POOLS_PATH = `${COGNITO_PATH}/user-pools`;
export const CREATE_USER_POOL_PATH = `${USER_POOLS_PATH}/create`;

/** The patterns of the screens' paths, as the area's registry reads them (`{name}` is one whole segment). */
export const PATTERNS = {
  userPools: USER_POOLS_PATH,
  createUserPool: CREATE_USER_POOL_PATH,
  userPool: `${USER_POOLS_PATH}/{pool_id}`,
  editUserPool: `${USER_POOLS_PATH}/{pool_id}/edit`,
  users: `${USER_POOLS_PATH}/{pool_id}/users`,
  createUser: `${USER_POOLS_PATH}/{pool_id}/users/create`,
  user: `${USER_POOLS_PATH}/{pool_id}/users/user`,
  clients: `${USER_POOLS_PATH}/{pool_id}/clients`,
  createClient: `${USER_POOLS_PATH}/{pool_id}/clients/create`,
  client: `${USER_POOLS_PATH}/{pool_id}/clients/{client_id}`,
  editClient: `${USER_POOLS_PATH}/{pool_id}/clients/{client_id}/edit`,
} as const;

/** The names of the patterns' parameters, as a screen's page is handed them. */
export const POOL_ID_PARAM = 'pool_id';
export const CLIENT_ID_PARAM = 'client_id';

const POOL_ID = /^[\w-]+_[0-9a-zA-Z]+$/;
const CLIENT_ID = /^[\w+]{1,128}$/;

/** Whether `text` is of the form of a user pool's id (`us-east-1_abc123DEF`); no other text is sent as one. */
export function isPoolId(text: string): boolean {
  return POOL_ID.test(text);
}

/** Whether `text` is of the form of a user pool client's id: 1 to 128 characters of `[\w+]`. */
export function isClientId(text: string): boolean {
  return CLIENT_ID.test(text);
}

const segment = encodeURIComponent;

/** S3, a user pool's page. */
export function userPoolPath(poolId: string): string {
  return `${USER_POOLS_PATH}/${segment(poolId)}`;
}

/** S4, Edit user pool. */
export function editUserPoolPath(poolId: string): string {
  return `${userPoolPath(poolId)}/edit`;
}

/** S5, a pool's users. */
export function usersPath(poolId: string): string {
  return `${userPoolPath(poolId)}/users`;
}

/** S6, Create user. */
export function createUserPath(poolId: string): string {
  return `${usersPath(poolId)}/create`;
}

/** S7, a user's page: the username in the query, exactly as listed. */
export function userPath(poolId: string, username: string): string {
  return `${usersPath(poolId)}/user?${new URLSearchParams({ username })}`;
}

/** S8, a pool's clients. */
export function clientsPath(poolId: string): string {
  return `${userPoolPath(poolId)}/clients`;
}

/** S9, Create user pool client. */
export function createClientPath(poolId: string): string {
  return `${clientsPath(poolId)}/create`;
}

/** S10, a client's page. */
export function clientPath(poolId: string, clientId: string): string {
  return `${clientsPath(poolId)}/${segment(clientId)}`;
}

/** S11, Edit user pool client. */
export function editClientPath(poolId: string, clientId: string): string {
  return `${clientPath(poolId, clientId)}/edit`;
}

/** The username of S7's address (its `?…`); `undefined` when it gives none. */
export function usernameFromSearch(search: string | URLSearchParams): string | undefined {
  const query = typeof search === 'string' ? new URLSearchParams(search) : search;
  return query.get('username') || undefined;
}
