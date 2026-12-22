import { LIST_SECRETS, listSecrets } from '../../components/list-secrets';
import type { ChoiceSource } from '../../components/use-paged-choices';
import type { TokenPage } from '../../components/use-token-listing';

const SECRET_PAGE_SIZE = 50;
const SECRET_NAME_PREFIX = 'ecr-pullthroughcache/';

export interface RuleSecretChoice {
  name: string;
  arn: string;
}

export async function readRuleSecretPage(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<RuleSecretChoice>> {
  const output = await listSecrets(
    endpoint,
    {
      MaxResults: SECRET_PAGE_SIZE,
      Filters: [{ Key: 'name', Values: [SECRET_NAME_PREFIX] }],
      ...(token === undefined ? {} : { NextToken: token }),
    },
    signal,
  );
  return {
    items: (output.SecretList ?? []).flatMap(({ Name, ARN }) =>
      Name === undefined || ARN === undefined ? [] : [{ name: Name, arn: ARN }],
    ),
    ...(output.NextToken === undefined ? {} : { next: output.NextToken }),
  };
}

export function ruleSecretChoices(endpoint: string | undefined): ChoiceSource<RuleSecretChoice> {
  return {
    key: ['ecr', LIST_SECRETS, SECRET_NAME_PREFIX, SECRET_PAGE_SIZE],
    endpoint,
    operation: LIST_SECRETS,
    readAgainOnOpen: true,
    read: (address, _text, token, signal) => readRuleSecretPage(address, token, signal),
    optionOf: ({ name, arn }) => ({ label: name, value: arn, description: arn }),
  };
}
