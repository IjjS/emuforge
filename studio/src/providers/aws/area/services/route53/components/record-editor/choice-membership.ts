import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';

import type { ChoiceSource } from '../../../../components/use-paged-choices';
import { readChoiceMembership, sameHostedZoneId, targetRecordSource, targetZoneSource } from '../../record-choices';

export const equalChoice = (left: string, right: string) => left === right;

export function useMembership<T>(
  source: ChoiceSource<T> | undefined,
  value: string | undefined,
  generation: number,
  sameValue = equalChoice,
) {
  const field = useId();
  return useQuery({
    queryKey: ['record-choice-membership', field, source?.endpoint, source?.key, value, generation],
    queryFn: ({ signal }) => {
      if (source === undefined || value === undefined) throw new Error('No record choice to check.');
      return readChoiceMembership(source, value, signal, sameValue);
    },
    enabled: source?.endpoint !== undefined && value !== undefined,
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
  });
}

export function heldTargetRecords(
  endpoint: string | undefined,
  zone: string,
  type: Parameters<typeof targetRecordSource>[2],
) {
  const zones = targetZoneSource(endpoint);
  const records = targetRecordSource(endpoint, zone, type);
  const withZoneAvailability = (onZoneAvailability?: (held: boolean) => void): typeof records => ({
    ...records,
    read: async (at, text, token, signal) => {
      if (token === undefined) {
        const membership = await readChoiceMembership(zones, zone, signal, sameHostedZoneId);
        signal.throwIfAborted();
        const held = membership.kind === 'present';
        onZoneAvailability?.(held);
        if (!held) return { items: [] };
      }
      return records.read(at, text, token, signal);
    },
  });
  return { ...withZoneAvailability(), withZoneAvailability };
}
