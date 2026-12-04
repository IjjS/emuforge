import { IAMClient, ListRolesCommand } from '@aws-sdk/client-iam';

import { createAwsClient } from '../../../../lib/aws/client-factory';
import { sendRequest } from '../../../../lib/aws/request';
import type { ChoiceOption, ChoiceSource } from './use-paged-choices';

// The emulator's IAM roles as a field's choices (issue 86, design "What is shared"): `ListRoles` a page at a time on
// its own marker, each role's name, ARN, path and trust policy. Lifted into the area from Lambda's create form when
// Step Functions became the second service to choose a role (`aws-area.md`, point 9). It names no service but IAM's:
// what a service shows of a role (a description, whether it trusts that service) is given by the service.

/** One role of a `ListRoles` answer; an absent member is absent. */
export interface RoleChoice {
  name: string;
  arn: string;
  path?: string;
  description?: string;
  /** `AssumeRolePolicyDocument` as the answer gave it (IAM may give it percent-encoded). */
  trustPolicy?: string;
}

/** One page of roles: the roles, and the answer's `Marker` only when it said `IsTruncated`. */
export interface RolePage {
  roles: RoleChoice[];
  nextMarker?: string;
}

/** The operation a failure of the read names. */
export const LIST_ROLES = 'ListRoles';

/** The roles one page of `ListRoles` asks for. */
export const ROLE_PAGE_SIZE = 50;

const clients = new Map<string, IAMClient>();

function iamClient(endpoint: string): IAMClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(IAMClient, { endpoint });
    clients.set(endpoint, client);
  }
  return client;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * One page of the emulator's IAM roles through the engine at `endpoint`, from `marker` when given. A refusal rejects
 * with the shared `RequestError` naming `ListRoles`; once `signal` aborts, with its reason alone.
 */
export async function readRolePage(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<RolePage> {
  // A refused endpoint throws here, before anything is sent, as the factory's own refusal.
  const client = iamClient(endpoint);
  const output = await sendRequest(
    LIST_ROLES,
    (abortSignal) =>
      client.send(
        new ListRolesCommand({ MaxItems: ROLE_PAGE_SIZE, ...(marker === undefined ? {} : { Marker: marker }) }),
        { abortSignal },
      ),
    signal,
  );
  const roles = (output.Roles ?? []).map(({ RoleName, Arn, Path, Description, AssumeRolePolicyDocument }) => {
    const role: RoleChoice = { name: RoleName ?? '', arn: Arn ?? '' };
    const path = text(Path);
    if (path !== undefined) role.path = path;
    const description = text(Description);
    if (description !== undefined) role.description = description;
    const trustPolicy = text(AssumeRolePolicyDocument);
    if (trustPolicy !== undefined) role.trustPolicy = trustPolicy;
    return role;
  });
  const page: RolePage = { roles };
  const next = text(output.Marker);
  if (output.IsTruncated === true && next !== undefined) page.nextMarker = next;
  return page;
}

/** A policy's JSON: as given when it parses, else percent-decoded, else none. */
function parsedPolicy(policy: string): unknown {
  try {
    return JSON.parse(policy) as unknown;
  } catch {
    // IAM gives a role's trust policy percent-encoded in its list answers.
  }
  try {
    return JSON.parse(decodeURIComponent(policy)) as unknown;
  } catch {
    return undefined;
  }
}

function listOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value as unknown[];
  return value === undefined ? [] : [value];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Whether the trust policy `policy` allows `sts:AssumeRole` (named, or by `sts:*` or `*`) to the service principal `principal` in an `Allow`
 * statement: its `Principal.Service` that string, or an array holding it. A text that parses neither as given nor
 * percent-decoded allows nothing.
 */
export function trustsService(policy: string | undefined, principal: string): boolean {
  if (policy === undefined) return false;
  const document = parsedPolicy(policy);
  if (!isRecord(document)) return false;
  return listOf(document.Statement).some((statement) => {
    if (!isRecord(statement) || statement.Effect !== 'Allow') return false;
    const actions = listOf(statement.Action);
    const assumes = (action: unknown) =>
      typeof action === 'string' && ['sts:assumerole', 'sts:*', '*'].includes(action.toLowerCase());
    if (!actions.some(assumes)) {
      return false;
    }
    const principals = statement.Principal;
    return isRecord(principals) && listOf(principals.Service).includes(principal);
  });
}

/**
 * The roles as a field's choices, read again from the first page on every opening: a role is made in another tool
 * while a form is open. `describe` gives what the service shows beside its name. With a principal, only roles
 * that trust it are offered, and a page empty after narrowing is passed over.
 */
export function roleChoices(
  endpoint: string | undefined,
  describe: (role: RoleChoice) => Omit<ChoiceOption, 'value' | 'label'> = () => ({}),
  principal?: string,
): ChoiceSource<RoleChoice> {
  return {
    key: principal === undefined ? ['aws', 'area', 'role-choices'] : ['aws', 'area', 'role-choices', principal],
    endpoint,
    operation: LIST_ROLES,
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) => {
      let next = token;
      let items: RoleChoice[];
      do {
        const page = await readRolePage(at, next, signal);
        items =
          principal === undefined
            ? page.roles
            : page.roles.filter((role) => trustsService(role.trustPolicy, principal));
        next = page.nextMarker;
      } while (principal !== undefined && items.length === 0 && next !== undefined);
      return next === undefined ? { items } : { items, next };
    },
    optionOf: (role) => ({ ...describe(role), value: role.arn, label: role.name }),
  };
}
