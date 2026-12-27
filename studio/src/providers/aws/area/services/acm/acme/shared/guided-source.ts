import { useState } from 'react';

import { RequestError, type RequestFailure } from '../../../../../../../lib/aws/request';
import type { ChoiceSource } from '../../../../components/use-paged-choices';

function guidanceOf(failure: RequestFailure | undefined): string | undefined {
  switch (failure?.kind) {
    case 'engine-did-not-answer':
      return 'Reconnect to the engine, then retry in the list.';
    case 'emulator-did-not-answer':
      return 'Start the local emulator, then retry in the list.';
    case 'not-implemented':
      return `${failure.operation} is not implemented by the emulator.`;
    default:
      return undefined;
  }
}

/** The source, and what to do about its last read while that is a failed one. The list itself gives the reason. */
export function useGuidedSource<T>(source: ChoiceSource<T>): [ChoiceSource<T>, string | undefined] {
  const [failure, setFailure] = useState<RequestFailure>();
  return [
    {
      ...source,
      read: async (endpoint, text, token, signal) => {
        try {
          const page = await source.read(endpoint, text, token, signal);
          if (!signal.aborted) setFailure(undefined);
          return page;
        } catch (error) {
          if (!signal.aborted) setFailure(error instanceof RequestError ? error.failure : undefined);
          throw error;
        }
      },
    },
    guidanceOf(failure),
  ];
}
