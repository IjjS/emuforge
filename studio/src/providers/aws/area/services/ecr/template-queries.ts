import { useQuery, type QueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';

import type { RequestFailure } from '../../../../../lib/aws/request';
import { failureOf, noEndpoint, useTokenListing } from '../../components/use-token-listing';
import {
  DESCRIBE_TEMPLATES,
  listTemplates,
  readTemplate,
  TEMPLATES_PAGE_SIZE,
  type TemplateRead,
} from './template-api';
import { isTemplatePrefix } from './template-paths';

const listKey = (endpoint: string | undefined) =>
  ['ecr', DESCRIBE_TEMPLATES, 'list', endpoint, TEMPLATES_PAGE_SIZE] as const;
const exactKey = (endpoint: string | undefined, prefix: string) =>
  ['ecr', DESCRIBE_TEMPLATES, 'exact', endpoint, prefix] as const;

function useVisit(endpoint: string | undefined, prefix?: string) {
  const [scope, setScope] = useState({ endpoint, prefix, visit: 0 });
  if (scope.endpoint !== endpoint || scope.prefix !== prefix) {
    setScope({ endpoint, prefix, visit: scope.visit + 1 });
  }
  return {
    visit: scope.visit,
    refresh: () => setScope((current) => ({ ...current, visit: current.visit + 1 })),
  };
}

export function useTemplatesListing(endpoint: string | undefined) {
  const { visit } = useVisit(endpoint);
  return useTokenListing({
    key: [...listKey(endpoint), visit],
    endpoint,
    operation: DESCRIBE_TEMPLATES,
    read: listTemplates,
  });
}

export type TemplateQueryState = (TemplateRead | { kind: 'loading' } | { kind: 'failed'; failure: RequestFailure }) & {
  refresh: () => void;
};

/** The area has already decoded the prefix as one segment. */
export function useTemplate(endpoint: string | undefined, prefix: string): TemplateQueryState {
  const mount = useId();
  const { visit, refresh } = useVisit(endpoint, prefix);
  const valid = isTemplatePrefix(prefix);
  const query = useQuery({
    queryKey: [...exactKey(endpoint, prefix), mount, visit],
    queryFn: ({ signal }) => {
      if (endpoint === undefined) noEndpoint();
      return readTemplate(endpoint, prefix, signal);
    },
    enabled: endpoint !== undefined && valid,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });

  if (!valid) return { kind: 'missing', refresh };
  if (query.isError) return { kind: 'failed', failure: failureOf(query.error, DESCRIBE_TEMPLATES), refresh };
  if (query.data === undefined) return { kind: 'loading', refresh };
  return { ...query.data, refresh };
}

/** Pass the stored identity, including the returned prefix after Create, before navigating to the fresh destination. */
export async function invalidateTemplateQueries(queryClient: QueryClient, endpoint: string, prefix: string) {
  const queryKeys = [listKey(endpoint), exactKey(endpoint, prefix)];
  await Promise.all(queryKeys.map((queryKey) => queryClient.cancelQueries({ queryKey })));
  await Promise.all(queryKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey, refetchType: 'none' })));
}
