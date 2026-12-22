import { LIST_USER_POOLS, listUserPools, type PoolRow } from '../../../components/cognito-pools';
import { lambdaFunctionChoices, type LambdaFunctionChoice } from '../../../components/lambda-function-choices';
import { roleChoices, type RoleChoice } from '../../../components/role-choices';
import type { ChoiceSource } from '../../../components/use-paged-choices';

function descriptors(...values: (string | undefined)[]): string {
  return values.filter((value) => value !== undefined && value !== '').join(' · ');
}

export function appSyncRoleChoices(endpoint: string | undefined): ChoiceSource<RoleChoice> {
  return roleChoices(endpoint, ({ arn, path, description }) => ({ description: descriptors(arn, path, description) }));
}

export function appSyncLambdaChoices(endpoint: string | undefined): ChoiceSource<LambdaFunctionChoice> {
  const source = lambdaFunctionChoices(endpoint);
  return {
    ...source,
    optionOf: (fn) => {
      const option = source.optionOf(fn);
      return { ...option, description: descriptors(fn.arn, option.description) };
    },
  };
}

export function appSyncPoolChoices(endpoint: string | undefined): ChoiceSource<PoolRow> {
  return {
    key: ['aws', 'area', 'appsync', 'user-pool-choices'],
    endpoint,
    operation: LIST_USER_POOLS,
    readAgainOnOpen: true,
    read: (at, _text, token, signal) => listUserPools(at, token, signal),
    optionOf: ({ id, name }) => ({ value: id, label: name || id, ...(name ? { description: id } : {}) }),
  };
}
