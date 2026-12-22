import { IAMClient, ListUsersCommand } from '@aws-sdk/client-iam';

import { createAwsClient } from '../../../../lib/aws/client-factory';
import { sendRequest } from '../../../../lib/aws/request';
import { LIST_ROLES, readRolePage, ROLE_PAGE_SIZE } from './role-choices';
import type { ChoiceSource } from './use-paged-choices';
import type { TokenPage } from './use-token-listing';

export { LIST_ROLES };
export const LIST_USERS = 'ListUsers';
export const PRINCIPALS_PAGE_SIZE = ROLE_PAGE_SIZE;

export interface IamPrincipalChoice {
  kind: 'role' | 'user';
  arn: string;
  name: string;
  path?: string;
  description?: string;
}

const ROLES = 'roles:';
const USERS = 'users:';
const clients = new Map<string, IAMClient>();

function iamClient(endpoint: string): IAMClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(IAMClient, { endpoint });
    clients.set(endpoint, client);
  }
  return client;
}

async function readUsers(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<IamPrincipalChoice>> {
  const page = await sendRequest(
    LIST_USERS,
    (abortSignal) =>
      iamClient(endpoint).send(
        new ListUsersCommand({ MaxItems: PRINCIPALS_PAGE_SIZE, ...(marker === undefined ? {} : { Marker: marker }) }),
        { abortSignal },
      ),
    signal,
  );
  const items = (page.Users ?? []).flatMap(({ Arn, UserName, Path }): IamPrincipalChoice[] => {
    if (!Arn || !UserName) return [];
    return [{ kind: 'user', arn: Arn, name: UserName, ...(Path ? { path: Path } : {}) }];
  });
  return page.IsTruncated === true && page.Marker ? { items, next: `${USERS}${page.Marker}` } : { items };
}

/** Page through roles first, then users. The continuation carries the IAM operation and its opaque marker. */
export const readIamPrincipals: ChoiceSource<IamPrincipalChoice>['read'] = async (endpoint, _text, token, signal) => {
  if (token?.startsWith(USERS)) return readUsers(endpoint, token.slice(USERS.length) || undefined, signal);

  const marker = token?.startsWith(ROLES) ? token.slice(ROLES.length) : undefined;
  const { roles, nextMarker } = await readRolePage(endpoint, marker, signal);
  const items = roles.flatMap(({ arn, name, path, description }): IamPrincipalChoice[] => {
    if (arn === '' || name === '') return [];
    return [
      {
        kind: 'role',
        arn,
        name,
        ...(path === undefined ? {} : { path }),
        ...(description === undefined ? {} : { description }),
      },
    ];
  });
  return { items, next: nextMarker === undefined ? USERS : `${ROLES}${nextMarker}` };
};

export function iamPrincipalOption(principal: IamPrincipalChoice) {
  return {
    value: principal.arn,
    label: principal.name,
    description: [principal.kind === 'role' ? 'Role' : 'User', principal.path, principal.description]
      .filter((part) => part !== undefined)
      .join(' · '),
    tags: [principal.arn],
  };
}
