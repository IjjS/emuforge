import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { LIST_CERTIFICATES } from '../../../components/certificate-list';
import { failureOf, noEndpoint } from '../../../components/use-token-listing';

export const ACM_KEY = ['aws', 'acm'] as const;
export const CERTIFICATES_KEY = [...ACM_KEY, LIST_CERTIFICATES] as const;
export const CERTIFICATE_SEARCH_KEY = [...ACM_KEY, 'SearchCertificates'] as const;
/** The key of one operation's reads of one resource, its pages included. */
export const resourceKey = (operation: string, arn: string) => [...ACM_KEY, operation, arn] as const;

let mounts = 0;

/** Read one resource afresh on every mount, resource change and refresh, showing nothing of an earlier read. */
export function useResourceRead<T>(
  endpoint: string | undefined,
  arn: string,
  operation: string,
  read: (endpoint: string, arn: string, signal: AbortSignal) => Promise<T>,
  wanted = true,
) {
  const [mount] = useState(() => (mounts += 1));
  const [visit, setVisit] = useState(0);
  const enabled = wanted && endpoint !== undefined;
  const query = useQuery({
    queryKey: [...resourceKey(operation, arn), endpoint, mount, visit],
    queryFn: ({ signal }) => (endpoint === undefined ? noEndpoint() : read(endpoint, arn, signal)),
    enabled,
    gcTime: 0,
    retry: false,
  });
  const settled = enabled && query.fetchStatus === 'idle';

  return {
    value: settled && query.isSuccess ? query.data : undefined,
    failure: settled && query.isError ? failureOf(query.error, operation) : undefined,
    refresh: () => setVisit((current) => current + 1),
  };
}
