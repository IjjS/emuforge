import type { KeyMetadata } from '@aws-sdk/client-kms';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import type { RequestFailure } from '../../../../../../../lib/aws/request';
import { failureOf, noEndpoint } from '../../../../components/use-token-listing';
import { describeKey } from '../../api';
import { listAllKeyMaterials, MATERIAL_OPERATIONS, type KeyMaterial } from '../../material-api';
import type { Participant } from '../../reconcile';

/** A key and every record of its material, read together. */
export interface MaterialAnswer {
  /** `null` when KMS does not find the key. */
  metadata: KeyMetadata | null;
  /** None for a key KMS keeps no records of. */
  materials: readonly KeyMaterial[];
}

let openings = 0;

/**
 * What a dialog on a key's material decides from, read as the dialog opens and on each `readAgain`. The page shows the
 * description too, so the two never differ. `answer` stays through a later read, which `reading` and `failure` tell of.
 */
export function useMaterialRead(
  endpoint: string | undefined,
  { keyId, region, observe }: Participant,
  withRecords: boolean,
) {
  const [opening] = useState(() => (openings += 1));
  const query = useQuery({
    queryKey: ['kms', 'material-source', keyId, region, opening, endpoint],
    queryFn: async ({ signal }): Promise<MaterialAnswer> => {
      const at = endpoint ?? noEndpoint();
      const describe = async () => {
        const show = observe();
        const metadata = await describeKey(at, keyId, signal, region);
        await show(metadata, signal);
        return metadata;
      };
      const [metadata, materials] = await Promise.all([
        describe(),
        withRecords ? listAllKeyMaterials(at, keyId, signal, region) : [],
      ]);
      return { metadata, materials };
    },
    enabled: endpoint !== undefined,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const failure: RequestFailure | undefined =
    query.isError && !query.isFetching ? failureOf(query.error, MATERIAL_OPERATIONS.list) : undefined;
  /** Reads both once more and fails as they do, for choices opened again. */
  const readAgain = async (): Promise<MaterialAnswer> => {
    const { data } = await query.refetch({ throwOnError: true });
    return data ?? { metadata: null, materials: [] };
  };
  return {
    answer: query.data,
    reading: query.isFetching,
    failure,
    retry: () => void query.refetch(),
    readAgain,
    /** The key alone, as the dialogs of a regional change read it. */
    read: async () => (await readAgain()).metadata,
  };
}

export type MaterialRead = ReturnType<typeof useMaterialRead>;
