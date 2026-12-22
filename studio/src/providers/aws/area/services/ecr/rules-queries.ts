import { useQuery, type QueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';

import { noEndpoint, useTokenListing } from '../../components/use-token-listing';
import { DESCRIBE_RULES, listRules, readRule, RULES_PAGE_SIZE } from './rules-api';

const listKey = (endpoint: string | undefined) => ['ecr', DESCRIBE_RULES, 'list', endpoint, RULES_PAGE_SIZE] as const;
const ruleKey = (endpoint: string | undefined, prefix: string | undefined) =>
  ['ecr', DESCRIBE_RULES, 'rule', endpoint, prefix] as const;

/** Each scope change is a fresh visit, even when returning to a previous endpoint or prefix. */
function useRuleVisit(endpoint: string | undefined, prefix?: string) {
  const [scope, setScope] = useState({ endpoint, prefix, visit: 0 });
  if (scope.endpoint !== endpoint || scope.prefix !== prefix) {
    setScope({ endpoint, prefix, visit: scope.visit + 1 });
  }
  return {
    visit: scope.visit,
    restart: () => setScope((current) => ({ ...current, visit: current.visit + 1 })),
  };
}

export function useRulesListing(endpoint: string | undefined) {
  const { visit, restart } = useRuleVisit(endpoint);
  const listing = useTokenListing({
    key: [...listKey(endpoint), visit],
    endpoint,
    operation: DESCRIBE_RULES,
    read: listRules,
  });
  return { ...listing, refresh: restart };
}

/** Pass an undefined prefix while the dialog is closed. */
export function useRule(endpoint: string | undefined, prefix: string | undefined) {
  const mount = useId();
  const { visit } = useRuleVisit(endpoint, prefix);
  return useQuery({
    queryKey: [...ruleKey(endpoint, prefix), mount, visit],
    queryFn: ({ signal }) => {
      if (endpoint === undefined) noEndpoint();
      if (prefix === undefined) throw new Error('No pull through cache rule is selected.');
      return readRule(endpoint, prefix, signal);
    },
    enabled: endpoint !== undefined && prefix !== undefined,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/** Stop outstanding reads before the caller closes the dialog and asks for page one. */
export async function invalidateRuleQueries(queryClient: QueryClient, endpoint: string, prefix: string): Promise<void> {
  await Promise.all(
    [listKey(endpoint), ruleKey(endpoint, prefix)].map(async (queryKey) => {
      await queryClient.cancelQueries({ queryKey });
      await queryClient.invalidateQueries({ queryKey, refetchType: 'none' });
    }),
  );
}
