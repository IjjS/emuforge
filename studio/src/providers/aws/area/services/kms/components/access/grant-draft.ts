import type { GrantOperation } from '@aws-sdk/client-kms';

import type { PrincipalChoice } from '../../principal-choices';

// What the create-grant form holds and the checks it makes before it sends (issue 679, K3).

export const GRANTEE_NEEDED = 'Choose a grantee principal.';
export const OPERATIONS_NEEDED = 'Choose at least one operation.';
export const NAME_CONSTRAINT = 'Letters, digits, :, /, _ and -.';
export const NO_RETIRING_PRINCIPAL = 'No retiring principal is sent.';

/** What a grant's fields hold. */
export interface GrantDraft {
  grantee: PrincipalChoice | undefined;
  retiring: PrincipalChoice | undefined;
  operations: GrantOperation[];
  name: string;
}

export const EMPTY_GRANT: GrantDraft = { grantee: undefined, retiring: undefined, operations: [], name: '' };

/** The kind of the key the grant is on, which decides the account and the operations offered. */
export interface GrantKey {
  arn: string | undefined;
  account: string | undefined;
  spec: string | undefined;
  usage: string | undefined;
}

export interface GrantErrors {
  grantee: string | undefined;
  operations: string | undefined;
  name: string | undefined;
}

/** The checks the form makes before it sends. */
export function checkGrant(draft: GrantDraft): GrantErrors {
  return {
    grantee: draft.grantee === undefined ? GRANTEE_NEEDED : undefined,
    operations: draft.operations.length === 0 ? OPERATIONS_NEEDED : undefined,
    name: /^[A-Za-z0-9:/_-]*$/.test(draft.name) ? undefined : NAME_CONSTRAINT,
  };
}
