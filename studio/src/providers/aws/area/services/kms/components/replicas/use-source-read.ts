import type { KeyMetadata } from '@aws-sdk/client-kms';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';

import type { RequestFailure } from '../../../../../../../lib/aws/request';
import { failureOf, noEndpoint } from '../../../../components/use-token-listing';
import { describeKey, KMS_OPERATIONS } from '../../api';
import type { Participant } from '../../reconcile';

export interface SourceRead {
  reading: boolean;
  failure: RequestFailure | undefined;
  retry: () => void;
  /** Reads the key once more, for choices that depend on its relationship now, and shows it on the page. */
  read: (endpoint: string, signal: AbortSignal) => Promise<KeyMetadata | null>;
}

let openings = 0;

/** The key of a dialog, described again as the dialog opens. The page shows the answer, so the two never differ. */
export function useSourceRead(endpoint: string | undefined, { keyId, region, observe }: Participant): SourceRead {
  const [opening] = useState(() => (openings += 1));
  const read = useCallback(
    async (at: string, signal: AbortSignal) => {
      const show = observe();
      const metadata = await describeKey(at, keyId, signal, region);
      await show(metadata, signal);
      return metadata;
    },
    [keyId, observe, region],
  );
  const query = useQuery({
    queryKey: ['kms', 'change-source', keyId, region, opening, endpoint],
    queryFn: ({ signal }) => read(endpoint ?? noEndpoint(), signal),
    enabled: endpoint !== undefined,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
  return {
    reading: query.isFetching,
    failure: query.isError && !query.isFetching ? failureOf(query.error, KMS_OPERATIONS.describeKey) : undefined,
    retry: () => void query.refetch(),
    read,
  };
}
