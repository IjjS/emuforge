import { useEffect, useEffectEvent, useState } from 'react';

import { failureOf } from '../../../../components/use-token-listing';
import type { ChoiceSource } from '../../../../components/use-paged-choices';
import { equalChoice, useMembership } from './choice-membership';

interface DependentChoice<T> {
  scope: string | undefined;
  source: ChoiceSource<T> | undefined;
  value: string;
  original: string | undefined;
  sameValue?: (left: string, right: string) => boolean;
  onChange: (next: string) => void;
  /** '*' in a CIDR collection is supplied by the form and belongs to every collection. */
  fixedInEveryScope?: string;
}

export function useDependentChoice<T>({
  scope,
  source,
  value,
  original,
  sameValue = equalChoice,
  onChange,
  fixedInEveryScope,
}: DependentChoice<T>) {
  const [transition, setTransition] = useState({
    scope,
    candidate: undefined as string | undefined,
    generation: 0,
    restore: false,
  });

  const { candidate } = transition;
  const isCurrent = scope === transition.scope;
  const verify =
    isCurrent &&
    candidate !== undefined &&
    candidate !== '' &&
    source !== undefined &&
    (original === undefined || !sameValue(candidate, original));
  const checking = verify && sameValue(value, candidate);
  const membership = useMembership(source, verify ? candidate : undefined, transition.generation, sameValue);
  const absent = membership.data?.kind === 'absent';
  const cleared = (absent || source === undefined) && candidate !== undefined && candidate !== '' && value === '';
  const restore = transition.restore || cleared;

  if (!isCurrent) {
    // A superseded check may still be in flight. Keep the original eligible for restoration if it had been displaced.
    const returning = original !== undefined && (restore || candidate !== undefined);
    setTransition({
      scope,
      candidate:
        scope === undefined || (source !== undefined && value === fixedInEveryScope)
          ? undefined
          : value !== '' || returning
            ? value
            : undefined,
      generation: transition.generation + 1,
      restore: scope !== undefined && restore,
    });
  } else if (cleared && !transition.restore) {
    setTransition({ ...transition, restore: true });
  }

  let replacement: string | undefined;
  if (isCurrent && candidate !== undefined && sameValue(candidate, value)) {
    if (source === undefined) {
      replacement = '';
    } else if (candidate === '' || absent) {
      replacement = original !== undefined && (restore || candidate === '') ? original : '';
    }
  }
  const applyReplacement = useEffectEvent((next: string) => onChange(next));
  useEffect(() => {
    if (replacement !== undefined && replacement !== value) applyReplacement(replacement);
  }, [replacement, value]);

  const failure =
    checking && membership.isError && source !== undefined && !membership.isFetching
      ? failureOf(membership.error, source.operation)
      : undefined;

  return {
    pending:
      (checking && (membership.data === undefined || membership.isFetching)) ||
      (replacement !== undefined && replacement !== value),
    checking: checking && !membership.isError && membership.isFetching,
    cleared: isCurrent && cleared,
    failure,
    retry: () => void membership.refetch(),
    select: (next: string) => {
      setTransition({ ...transition, candidate: undefined, restore: original === undefined && restore });
      onChange(next);
    },
  };
}
