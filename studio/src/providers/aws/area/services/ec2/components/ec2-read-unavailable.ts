import { useState } from 'react';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import type { ChoiceSource } from '../../../components/use-paged-choices';

// An EC2 read the emulator answered with 501 (issue 560): the operation is unavailable, so nothing on the page asks
// for it again. Every other failure keeps the area's behavior, with its Retry.

export type UnavailableRead = Extract<RequestFailure, { kind: 'not-implemented' }>;

/** `failure` when the emulator lacks the operation of the read, so reading again has no use. */
export function unavailableRead(failure: RequestFailure | undefined): UnavailableRead | undefined {
  return failure?.kind === 'not-implemented' ? failure : undefined;
}

/** Why a control that would read again is disabled. */
export function unavailableReason({ operation }: UnavailableRead): string {
  return `Not implemented by the emulator. The emulator answered 501 Not Implemented for ${operation}.`;
}

type ChoicePage<T> = Awaited<ReturnType<ChoiceSource<T>['read']>>;

interface HeldFailure<T> {
  failure: UnavailableRead;
  endpoint: string;
  /** The list that was being read, and what it held before the failure. */
  list: string;
  items: T[];
}

/**
 * `source`, until one of its pages is answered with 501. From then on it sends nothing, whatever the field's parent or
 * text becomes: it gives the choices already read, and `failure` says why there are no more. The operation is asked
 * for again on a new visit of the field, or once a lost connection is back.
 */
export function useUnavailableChoices<T>(
  source: ChoiceSource<T>,
  { result }: AreaConnection,
): { source: ChoiceSource<T>; failure: UnavailableRead | undefined } {
  const [held, setHeld] = useState<HeldFailure<T>>();
  // Kept from the previous render, as React's own pattern for it, so the change is acted on once.
  const down = result !== undefined && result.kind !== 'connected';
  const [wasDown, setWasDown] = useState(down);
  if (down !== wasDown) {
    setWasDown(down);
    if (!down) setHeld(undefined);
  }

  const list = JSON.stringify(source.key);
  if (held !== undefined && held.endpoint === source.endpoint && held.failure.operation === source.operation) {
    const items = held.list === list ? held.items : [];
    return {
      failure: held.failure,
      source: {
        ...source,
        key: [...source.key, 'unavailable'],
        ready: true,
        filtering: source.filtering === 'sent' ? 'local' : source.filtering,
        read: () => Promise.resolve({ items }),
      },
    };
  }

  return {
    failure: undefined,
    source: {
      ...source,
      read: (endpoint, text, token, signal) => {
        const watch = async (
          ask: (signal: AbortSignal) => Promise<ChoicePage<T>>,
          before: T[],
          pageSignal: AbortSignal,
        ): Promise<ChoicePage<T>> => {
          let page: ChoicePage<T>;
          try {
            page = await ask(pageSignal);
          } catch (error) {
            const failure = error instanceof RequestError ? unavailableRead(error.failure) : undefined;
            if (failure !== undefined && !pageSignal.aborted) setHeld({ failure, endpoint, list, items: before });
            throw error;
          }
          const { next, readNext } = page;
          if (next === undefined) return page;
          const items = [...before, ...page.items];
          return {
            ...page,
            readNext: (nextSignal) =>
              watch((at) => readNext?.(at) ?? source.read(endpoint, text, next, at), items, nextSignal),
          };
        };
        return watch((at) => source.read(endpoint, text, token, at), [], signal);
      },
    },
  };
}
