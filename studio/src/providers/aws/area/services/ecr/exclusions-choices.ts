import {
  iamPrincipalOption,
  LIST_ROLES,
  readIamPrincipals,
  type IamPrincipalChoice,
} from '../../components/iam-principal-choices';
import type { ChoiceSource } from '../../components/use-paged-choices';

export const exclusionPrincipals: ChoiceSource<IamPrincipalChoice> = {
  key: ['ecr', 'exclusion-principals'],
  endpoint: undefined,
  operation: LIST_ROLES,
  filtering: 'local',
  readAgainOnOpen: true,
  read: readIamPrincipals,
  optionOf: iamPrincipalOption,
};

/** Empty IAM pages can still have a continuation, including the transition from roles to users. */
export function exclusionPicker(endpoint: string): ChoiceSource<IamPrincipalChoice> {
  return {
    ...exclusionPrincipals,
    endpoint,
    read: async (at, text, token, signal) => {
      let page = await exclusionPrincipals.read(at, text, token, signal);
      while (page.items.length === 0 && page.next !== undefined) {
        page = await exclusionPrincipals.read(at, text, page.next, signal);
      }
      return page;
    },
  };
}
