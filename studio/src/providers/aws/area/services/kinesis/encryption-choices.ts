import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import type { RequestFailure } from '../../../../../lib/aws/request';
import { useHeldChoice } from '../../components/held-choice';
import { kmsKeyChoices, type KmsKeyChoice } from '../../components/kms-key-choices';
import { matchesKmsKeyReference } from '../../components/kms-key-reference';
import type { ChoiceSource } from '../../components/use-paged-choices';
import { failureOf, noEndpoint } from '../../components/use-token-listing';

type KeyPage = Awaited<ReturnType<ChoiceSource<KmsKeyChoice>['read']>>;

let mounts = 0;

export function useEncryptionChoices(
  endpoint: string | undefined,
  reference: string | undefined,
  value: KmsKeyChoice | undefined,
  onUnavailable: (failure: RequestFailure) => void,
) {
  const [mount] = useState(() => (mounts += 1));
  const [pageFailure, setPageFailure] = useState<RequestFailure>();
  const [start] = useState(() =>
    reference === undefined ? undefined : { id: reference, arn: reference, aliases: [] },
  );
  const base = kmsKeyChoices(endpoint);
  const held = useHeldChoice(base, start, value ?? start, (key, initial) => matchesKmsKeyReference(key, initial.id));

  function reportFailure(error: unknown, signal: AbortSignal) {
    const failure = failureOf(error, base.operation);
    if (!signal.aborted && failure.kind === 'not-implemented') onUnavailable(failure);
    return failure;
  }

  const initial = useQuery({
    queryKey: [...base.key, 'kinesis-encryption', endpoint, reference, mount],
    enabled: endpoint !== undefined,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    structuralSharing: false,
    queryFn: async ({ signal }): Promise<KeyPage> => {
      if (endpoint === undefined) return noEndpoint();
      try {
        let page = await held.read(endpoint, '', undefined, signal);
        const items = [...page.items];
        // Resolve a recorded reference before editing. Further pages stay available through Load more.
        while (reference !== undefined && !items.some((key) => matchesKmsKeyReference(key, reference))) {
          if (page.next === undefined) break;
          page = await (page.readNext?.(signal) ?? held.read(endpoint, '', page.next, signal));
          items.push(...page.items);
        }
        return { ...page, items };
      } catch (error) {
        reportFailure(error, signal);
        throw error;
      }
    },
  });

  function withFailureReporting(page: KeyPage, at: string): KeyPage {
    const { next, readNext } = page;
    if (next === undefined) return page;
    return {
      ...page,
      readNext: async (signal) => {
        try {
          const result = await (readNext?.(signal) ?? held.read(at, '', next, signal));
          if (!signal.aborted) setPageFailure(undefined);
          return withFailureReporting(result, at);
        } catch (error) {
          const failure = reportFailure(error, signal);
          if (!signal.aborted) setPageFailure(failure);
          throw error;
        }
      },
    };
  }

  const source: ChoiceSource<KmsKeyChoice> = {
    ...held,
    // The first dropdown page shares the dialog's fresh read.
    readAgainOnOpen: false,
    read: async (at) => withFailureReporting(initial.data ?? { items: [] }, at),
  };
  return {
    source,
    start,
    loading: initial.isPending || initial.isFetching,
    empty: initial.data?.items.length === 0,
    failure: initial.isError ? failureOf(initial.error, base.operation) : pageFailure,
    retry: () => {
      setPageFailure(undefined);
      void initial.refetch();
    },
  };
}
