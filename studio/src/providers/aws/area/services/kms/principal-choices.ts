import {
  iamPrincipalOption,
  LIST_ROLES,
  readIamPrincipals,
  type IamPrincipalChoice,
} from '../../components/iam-principal-choices';
import type { ChoiceSource } from '../../components/use-paged-choices';

export { LIST_ROLES, LIST_USERS, PRINCIPALS_PAGE_SIZE } from '../../components/iam-principal-choices';

/** A principal as the KMS field offers it. */
export interface PrincipalChoice {
  kind: 'account' | 'role' | 'user';
  arn: string;
  name: string;
  path?: string;
  description?: string;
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

/** Read again on every opening, once the key's account is known. */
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
    read: async (at, text, token, signal) => {
      const page = await readIamPrincipals(at, text, token, signal);
      if (token !== undefined || account === undefined) return page;
      return { ...page, items: [accountPrincipal(account), ...page.items] };
    },
    optionOf: (principal) =>
      principal.kind === 'account'
        ? { value: principal.arn, label: principal.name, description: principal.arn, tags: [principal.arn] }
        : iamPrincipalOption(principal as IamPrincipalChoice),
  };
}
