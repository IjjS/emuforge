import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { reportedServiceCode, type RequestFailure } from '../../../../../lib/aws/request';
import type { AreaConnection } from '../../components/emulator-line';
import { readFailureState as areaReadFailureState } from '../../components/failure-states';
import { failureOf, noEndpoint, useTokenListing } from '../../components/use-token-listing';
import { describeKey, KMS_OPERATIONS, listCustomerKeys } from './api';
import { DEFAULT_REGION } from './region';

/** What a key's panels read, each under a key of its own in one Region. */
function panelKey(panel: string) {
  return (keyId: string, region?: string) => ['kms', panel, keyId, region ?? DEFAULT_REGION];
}

/** The query keys of the KMS screens. The same key ID can name a related key in another Region. */
export const KMS_KEYS = {
  /** The key lists of every Region. */
  list: ['kms', 'keys'],
  listIn: (region?: string) => ['kms', 'keys', region ?? DEFAULT_REGION],
  detail: panelKey('key'),
  aliases: panelKey('aliases'),
  tags: panelKey('tags'),
  policyNames: panelKey('policy-names'),
  defaultPolicy: panelKey('default-policy'),
  grants: panelKey('grants'),
  rotationStatus: panelKey('rotation-status'),
  rotationHistory: panelKey('rotation-history'),
};

/** The key list of `region`. Another `visit` of the same Region starts from its first page again. */
export function useCustomerKeys(
  endpoint: string | undefined,
  enabled: boolean,
  generation: number,
  region?: string,
  visit = 0,
) {
  return useTokenListing({
    key: [...KMS_KEYS.listIn(region), visit, generation],
    endpoint,
    enabled,
    operation: KMS_OPERATIONS.listKeys,
    read: (at, marker, signal) => listCustomerKeys(at, marker, signal, region),
  });
}

let visits = 0;

export function useKmsKey(endpoint: string | undefined, keyId: string, enabled: boolean, region?: string) {
  const [visit] = useState(() => (visits += 1));
  const [generation, setGeneration] = useState(0);
  const query = useQuery({
    queryKey: [...KMS_KEYS.detail(keyId, region), endpoint, visit, generation],
    queryFn: ({ signal }) => describeKey(endpoint ?? noEndpoint(), keyId, signal, region),
    enabled: enabled && endpoint !== undefined,
    retry: false,
    gcTime: 0,
  });
  return {
    key: query.isError ? undefined : query.data,
    failure: query.isError ? failureOf(query.error, KMS_OPERATIONS.describeKey) : undefined,
    refresh: () => setGeneration((current) => current + 1),
  };
}

/** A connection failure reported by the frame before the page issues a read. */
export function connectionFailure(connection: AreaConnection, operation: string): RequestFailure | undefined {
  switch (connection.result?.kind) {
    case 'engine-unreachable':
      return { kind: 'engine-did-not-answer', operation };
    case 'emulator-unreachable':
      return { kind: 'emulator-did-not-answer', operation, message: connection.result.message };
    case 'engine-error':
      return {
        kind: 'other',
        operation,
        code: connection.result.code ?? `HTTP ${String(connection.result.status)}`,
      };
    default:
      return undefined;
  }
}

/** A failed request can observe a connection problem before the frame's next poll. */
export function readFailureState(failure: RequestFailure, connection: AreaConnection, thing: string) {
  const { result } = connection;
  if (
    failure.kind === 'engine-did-not-answer' &&
    connection.engineOrigin !== undefined &&
    (result === undefined || result.kind === 'connected')
  ) {
    return areaReadFailureState(
      failure,
      {
        ...connection,
        result: {
          kind: 'engine-unreachable',
          checkedAt: result?.checkedAt ?? Date.now(),
          lastEmulatorPort: result?.emulator.port,
        },
      },
      thing,
    );
  }
  if (failure.kind === 'emulator-did-not-answer' && result?.kind === 'connected') {
    const reportedStartPort =
      reportedServiceCode(failure) === 'EmulatorUnavailable'
        ? /^the emulator at \S+ is not reachable \(not_started\): .*\bstart the emulator on port (\d{1,5})\b/.exec(
            failure.message,
          )?.[1]
        : undefined;
    const port = Number(reportedStartPort);
    const notStarted = port > 0 && port <= 65_535;
    const state = areaReadFailureState(
      failure,
      {
        ...connection,
        result: {
          ...result,
          kind: 'emulator-unreachable',
          reason: notStarted ? 'not_started' : 'timeout',
          emulator: notStarted ? { ...result.emulator, port } : result.emulator,
          message: failure.message,
        },
      },
      thing,
    );
    return notStarted ? { ...state, detail: failure.message } : state;
  }
  const state = areaReadFailureState(failure, connection, thing);
  // Before the first health result, only the engine's request diagnostic can name the emulator.
  return failure.kind === 'emulator-did-not-answer' && result === undefined ? { ...state, recovery: true } : state;
}
