import { IAMClient, ListRolesCommand, ListUsersCommand } from '@aws-sdk/client-iam';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { sendRequest } from '../../../../../lib/aws/request';
import type { ChoiceSource } from '../../components/use-paged-choices';
import { text } from '../../lib/ec2-client';

// The principals a grant names (issue 679, K3): the account, the IAM roles and the IAM users the emulator holds. The
// emulator takes any well-formed ARN as a grantee, a role that does not exist included, so the form offers what is
// there. The account comes first, then the roles, then the users, each a page of the API's own marker; the account is
// read from the key's ARN, since no call names it. The typed text narrows the names read.

export const LIST_ROLES = 'ListRoles';
export const LIST_USERS = 'ListUsers';

/** How many roles or users one page asks for. */
export const PRINCIPALS_PAGE_SIZE = 50;

/** A principal as a field offers it. */
export interface PrincipalChoice {
  kind: 'account' | 'role' | 'user';
  arn: string;
  name: string;
  path?: string;
  description?: string;
}

const clients = new Map<string, IAMClient>();

function iamClient(endpoint: string): IAMClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(IAMClient, { endpoint });
    clients.set(endpoint, client);
  }
  return client;
}

/** The account a key's ARN names: `arn:aws:kms:us-east-1:000000000000:key/…` → `000000000000`. */
export function accountOf(keyArn: string | undefined): string | undefined {
  const account = keyArn?.split(':')[4];
  return account === undefined || account === '' ? undefined : account;
}

/** The account's own principal. */
export function accountPrincipal(account: string): PrincipalChoice {
  return { kind: 'account', arn: `arn:aws:iam::${account}:root`, name: 'This account' };
}

const ROLES = 'roles:';
const USERS = 'users:';

async function readRoles(endpoint: string, marker: string | undefined, signal: AbortSignal) {
  const page = await sendRequest(
    LIST_ROLES,
    (abortSignal) =>
      iamClient(endpoint).send(
        new ListRolesCommand({ MaxItems: PRINCIPALS_PAGE_SIZE, ...(marker === undefined ? {} : { Marker: marker }) }),
        { abortSignal },
      ),
    signal,
  );
  const items = (page.Roles ?? []).flatMap((role): PrincipalChoice[] => {
    const arn = text(role.Arn);
    const name = text(role.RoleName);
    if (arn === undefined || name === undefined) return [];
    const path = text(role.Path);
    const description = text(role.Description);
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
  const next = page.IsTruncated === true ? text(page.Marker) : undefined;
  return { items, next: next === undefined ? USERS : `${ROLES}${next}` };
}

async function readUsers(endpoint: string, marker: string | undefined, signal: AbortSignal) {
  const page = await sendRequest(
    LIST_USERS,
    (abortSignal) =>
      iamClient(endpoint).send(
        new ListUsersCommand({ MaxItems: PRINCIPALS_PAGE_SIZE, ...(marker === undefined ? {} : { Marker: marker }) }),
        { abortSignal },
      ),
    signal,
  );
  const items = (page.Users ?? []).flatMap((user): PrincipalChoice[] => {
    const arn = text(user.Arn);
    const name = text(user.UserName);
    if (arn === undefined || name === undefined) return [];
    const path = text(user.Path);
    return [{ kind: 'user', arn, name, ...(path === undefined ? {} : { path }) }];
  });
  const next = page.IsTruncated === true ? text(page.Marker) : undefined;
  return { items, next: next === undefined ? undefined : `${USERS}${next}` };
}

/**
 * The account, the roles and the users as a field's source, read again from the emulator on each opening. `account`
 * is the key's account, which is not known until the key is read; the source waits for it.
 */
export function principalChoices(
  endpoint: string | undefined,
  account: string | undefined,
): ChoiceSource<PrincipalChoice> {
  return {
    key: ['kms', 'principal-choices', account ?? null],
    endpoint,
    operation: LIST_ROLES,
    filtering: 'local',
    ready: account !== undefined,
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) => {
      if (token?.startsWith(USERS) === true) {
        const page = await readUsers(at, token.slice(USERS.length) || undefined, signal);
        return page.next === undefined ? { items: page.items } : { items: page.items, next: page.next };
      }
      const page = await readRoles(
        at,
        token?.startsWith(ROLES) === true ? token.slice(ROLES.length) : undefined,
        signal,
      );
      const items =
        token === undefined && account !== undefined ? [accountPrincipal(account), ...page.items] : page.items;
      return { items, next: page.next };
    },
    optionOf: (principal) => {
      const description =
        principal.kind === 'account'
          ? principal.arn
          : [principal.kind === 'role' ? 'Role' : 'User', principal.path, principal.description]
              .filter((part) => part !== undefined)
              .join(' · ');
      return {
        value: principal.arn,
        label: principal.name,
        description,
        tags: [principal.arn],
      };
    },
  };
}
