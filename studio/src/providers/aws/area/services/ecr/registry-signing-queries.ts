import type { SigningRule } from '@aws-sdk/client-ecr';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';

import { failureOf, noEndpoint, usePageSignal } from '../../components/use-token-listing';
import {
  DELETE_SIGNING,
  deleteSigning,
  GET_SIGNING,
  isSigningConfigurationMissing,
  PUT_SIGNING,
  putSigning,
  readSigning,
} from './registry-signing-api';

export function useSigningConfiguration(endpoint: string | undefined) {
  const mount = useId();
  const [visit, setVisit] = useState(0);
  const queryClient = useQueryClient();
  const queryKey = ['ecr', GET_SIGNING, endpoint, mount] as const;
  const query = useQuery({
    queryKey: [...queryKey, visit],
    enabled: endpoint !== undefined,
    queryFn: ({ signal }) => {
      if (endpoint === undefined) noEndpoint();
      return readSigning(endpoint, signal);
    },
    placeholderData: keepPreviousData,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  return {
    current: query.isPlaceholderData ? undefined : query.data,
    last: query.data,
    failure: query.isError ? failureOf(query.error, GET_SIGNING) : undefined,
    refresh: () => setVisit((current) => current + 1),
    invalidate: async () => {
      await queryClient.cancelQueries({ queryKey });
      await queryClient.invalidateQueries({ queryKey, refetchType: 'none' });
    },
  };
}

export type SigningChange = { kind: 'save'; rules: SigningRule[] } | { kind: 'delete' };

export function useChangeSigning(
  endpoint: string | undefined,
  onSettledChange: (change: SigningChange, signal: AbortSignal, missingReason?: string) => Promise<void>,
) {
  const pageSignal = usePageSignal();
  return useMutation({
    mutationFn: async (change: SigningChange) => {
      if (endpoint === undefined) noEndpoint();
      const signal = pageSignal();
      if (change.kind === 'save') {
        await putSigning(endpoint, change.rules, signal);
      } else {
        try {
          await deleteSigning(endpoint, signal);
        } catch (error) {
          const failure = failureOf(error, DELETE_SIGNING);
          if (!isSigningConfigurationMissing(failure) || failure.kind !== 'other') throw error;
          return { signal, missingReason: failure.message ?? failure.code };
        }
      }
      return { signal };
    },
    onSuccess: ({ signal, missingReason }, change) => onSettledChange(change, signal, missingReason),
  });
}

export function signingChangeFailure(error: unknown, change: SigningChange) {
  return failureOf(error, change.kind === 'save' ? PUT_SIGNING : DELETE_SIGNING);
}
