import { useEffect, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../../lib/aws/request';
import { failureOf } from '../../../../components/use-token-listing';

export interface ChoiceRead<T> {
  /** The latest read has not answered. */
  reading: boolean;
  /** Why the latest read gave nothing. */
  failure: RequestFailure | undefined;
  /** Reads the choices for the list that opened, in place of every read before it. */
  read: (endpoint: string) => Promise<T>;
  /** Reads them again without the list. */
  retry: () => void;
}

/**
 * The reads of a dialog's choices, which also decide whether a choice made earlier still holds. They belong to the
 * dialog, not to the list: closing the list does not end one, so a choice is never left on an answer that never came.
 */
export function useChoiceRead<T>(
  endpoint: string | undefined,
  operation: string,
  readChoices: (endpoint: string, signal: AbortSignal) => Promise<T>,
): ChoiceRead<T> {
  const latest = useRef<AbortController>(undefined);
  const [state, setState] = useState<Pick<ChoiceRead<T>, 'reading' | 'failure'>>({
    reading: false,
    failure: undefined,
  });
  useEffect(() => () => latest.current?.abort(), []);

  const read = async (at: string) => {
    latest.current?.abort();
    const controller = new AbortController();
    latest.current = controller;
    const { signal } = controller;
    setState({ reading: true, failure: undefined });
    try {
      const choices = await readChoices(at, signal);
      signal.throwIfAborted();
      setState({ reading: false, failure: undefined });
      return choices;
    } catch (error) {
      if (!signal.aborted) setState({ reading: false, failure: failureOf(error, operation) });
      throw error;
    }
  };

  return {
    ...state,
    read,
    retry: () => {
      // The state says why it failed.
      if (endpoint !== undefined) void read(endpoint).catch(() => undefined);
    },
  };
}
