import type { KeyMetadata } from '@aws-sdk/client-kms';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../lib/aws/request';
import type { AreaConnection } from '../../components/emulator-line';
import { actionFailureItem } from '../../components/failure-states';
import { usePageFlash } from '../../components/page-flash';
import { failureOf, usePageSignal } from '../../components/use-token-listing';
import { describeKey, KMS_OPERATIONS } from './api';
import { KMS_KEYS } from './queries';
import { DEFAULT_REGION } from './region';

// KMS answers some writes before what they asked for is true. Such a change is accepted first and confirmed only by
// reading every participant again, in bounded rounds. The key's page holds it above everything a read can take away
// (a dialog, a tab, the panels of a key that is missing), so an accepted change is neither lost nor sent again.

/** An accepted change is read again this many times, this long apart: a changed primary takes up to five seconds. */
export const READBACK = { rounds: 20, intervalMs: 500 } as const;

/** One read that keeps a change from being verified: it failed, or without a failure its key was not found. */
export interface UnverifiedRead {
  operation: string;
  region: string;
  failure?: RequestFailure | undefined;
}

/** What one round of reads says of an accepted change. */
export type Readback =
  /** Everything asked for is true; `message` announces it. */
  | { outcome: 'confirmed'; message: string }
  /** Every read answered and the change is not complete; `observed` says what they returned. */
  | { outcome: 'pending'; observed?: string | undefined }
  | { outcome: 'unverified'; reads: readonly UnverifiedRead[] };

export interface KeyChange {
  /** The write, as a failure names it. */
  operation: string;
  /** The choices a 501 is about. The operation stays available for others. */
  configuration: string;
  send: (endpoint: string, signal: AbortSignal) => Promise<unknown>;
  /** What is said once the write is accepted. */
  requested: string;
  /** The signing Regions whose key lists the change affects. */
  regions: readonly (string | undefined)[];
  /** Reads the whole relevant set once, and never writes. */
  read: (endpoint: string, signal: AbortSignal) => Promise<Readback>;
  /** Reads what else shows the change, after each series of rounds. */
  refresh?: (() => void) | undefined;
}

/** An accepted change that is not confirmed. */
export interface OutstandingChange {
  requested: string;
  phase: 'reading' | 'pending' | 'unverified';
  /** The reads were asked for with Refresh or Retry. */
  resumed: boolean;
  observed: string | undefined;
  /** Why the change is unverified. */
  reads: readonly UnverifiedRead[];
}

/** One regional key of a change, and what takes its answer to where the page shows that key. */
export interface Participant {
  keyId: string;
  /** Its signing Region, `undefined` for the default. */
  region: string | undefined;
  /** Called as the read starts, so an answer goes to what was shown then and never over a later read. */
  observe: () => (metadata: KeyMetadata | null, signal: AbortSignal) => Promise<void>;
}

/**
 * Reads every participant with DescribeKey and shows each answer as it arrives. A key that is missing or could not be
 * read leaves the change unverified: another participant's answer never stands in for it. A missing key settles that at
 * once, whatever is still being read; an answer that follows is shown and changes nothing of what was returned.
 */
export async function readParticipants<const P extends readonly Participant[]>(
  endpoint: string,
  participants: P,
  signal: AbortSignal,
  judge: (...keys: { [K in keyof P]: KeyMetadata }) => Readback,
): Promise<Readback> {
  const answered: UnverifiedRead[] = [];
  let endEarly!: (readback: Readback) => void;
  const missing = new Promise<Readback>((resolve) => {
    endEarly = resolve;
  });
  const all = Promise.all(
    participants.map(async ({ keyId, region, observe }): Promise<KeyMetadata | UnverifiedRead> => {
      const operation = KMS_OPERATIONS.describeKey;
      const unverified = { operation, region: region ?? DEFAULT_REGION };
      const show = observe();
      try {
        const metadata = await describeKey(endpoint, keyId, signal, region);
        await show(metadata, signal);
        if (metadata !== null) return metadata;
        answered.push(unverified);
        endEarly({ outcome: 'unverified', reads: [...answered] });
        return unverified;
      } catch (error) {
        signal.throwIfAborted();
        const failed = { ...unverified, failure: failureOf(error, operation) };
        answered.push(failed);
        return failed;
      }
    }),
  ).then((answers): Readback => {
    const reads = answers.filter((answer) => 'operation' in answer);
    if (reads.length > 0) return { outcome: 'unverified', reads };
    return judge(...(answers as { [K in keyof P]: KeyMetadata }));
  });
  return Promise.race([missing, all]);
}

/** "us-east-1 is Updating. us-west-2 is Creating.", an Enabled key left out. */
export function observedStates(keys: readonly { region: string; state: string | undefined }[]): string | undefined {
  const observed = keys.flatMap(({ region, state }) =>
    state === undefined || state === 'Enabled' ? [] : [`${region} is ${state}.`],
  );
  return observed.length === 0 ? undefined : observed.join(' ');
}

function pause(duration: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason as Error);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    }, duration);
    signal.addEventListener('abort', stop, { once: true });
  });
}

/**
 * The changes of one regional key that a readback has to confirm, one at a time. The caller is mounted for one target,
 * Region and key: leaving it ends every read and drops what was outstanding.
 */
export function useKeyChanges(connection: AreaConnection) {
  const flash = usePageFlash();
  const signalForPage = usePageSignal();
  const queryClient = useQueryClient();
  const inFlight = useRef(false);
  const accepted = useRef<KeyChange>(undefined);
  const readback = useRef<AbortController>(undefined);
  const [pending, setPending] = useState<string>();
  const [failure, setFailure] = useState<RequestFailure>();
  const [unavailable, setUnavailable] = useState<readonly string[]>([]);
  const [outstanding, setOutstanding] = useState<OutstandingChange>();
  const endpoint = connection.engineOrigin;
  const connected = connection.result === undefined || connection.result.kind === 'connected';

  useEffect(() => () => readback.current?.abort(), []);

  const scopeOf = ({ operation, configuration }: Pick<KeyChange, 'operation' | 'configuration'>) =>
    JSON.stringify([operation, configuration]);

  /** Reads `change` until it is confirmed, a read fails or the rounds are over. Only the latest series is heard. */
  const verify = async (change: KeyChange, at: string, resumed: boolean) => {
    readback.current?.abort();
    const controller = new AbortController();
    readback.current = controller;
    const { signal } = controller;
    const { requested } = change;
    const invalidateLists = () => {
      for (const region of change.regions) void queryClient.invalidateQueries({ queryKey: KMS_KEYS.listIn(region) });
    };
    let last: OutstandingChange = { requested, phase: 'reading', resumed, observed: undefined, reads: [] };
    setOutstanding(last);
    invalidateLists();
    try {
      for (let round = 0; round < READBACK.rounds; round += 1) {
        if (round > 0) await pause(READBACK.intervalMs, signal);
        const answer = await change.read(at, signal);
        signal.throwIfAborted();
        if (answer.outcome === 'confirmed') {
          accepted.current = undefined;
          setOutstanding(undefined);
          flash.show([{ type: 'success', content: answer.message }]);
          return;
        }
        if (answer.outcome === 'unverified') {
          setOutstanding({ ...last, phase: 'unverified', observed: undefined, reads: answer.reads });
          return;
        }
        last = { ...last, observed: answer.observed };
        setOutstanding(last);
      }
      setOutstanding({ ...last, phase: 'pending' });
    } catch (error) {
      if (!signal.aborted) throw error;
    } finally {
      if (!signal.aborted) {
        invalidateLists();
        change.refresh?.();
      }
    }
  };

  const isUnavailable = (change: Pick<KeyChange, 'operation' | 'configuration'>) =>
    unavailable.includes(scopeOf(change));

  /**
   * Sends `change` once. A refusal stays in the dialog that asked while it is open, and goes to the page's flash
   * otherwise. An accepted change closes the dialog and is then only read.
   */
  const submit = async (change: KeyChange, dialog: { isOpen: () => boolean; close: () => void }) => {
    if (endpoint === undefined || !connected || isUnavailable(change)) return;
    if (inFlight.current || accepted.current !== undefined) return;
    const signal = signalForPage();
    inFlight.current = true;
    setPending(change.operation);
    setFailure(undefined);
    try {
      await change.send(endpoint, signal);
    } catch (error) {
      if (signal.aborted) return;
      const reason = failureOf(error, change.operation);
      if (reason.kind === 'not-implemented') setUnavailable((all) => [...all, scopeOf(change)]);
      if (dialog.isOpen()) setFailure(reason);
      else flash.show([actionFailureItem(reason, change.operation, endpoint)]);
      return;
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(undefined);
    }
    if (signal.aborted) return;
    accepted.current = change;
    dialog.close();
    await verify(change, endpoint, false);
  };

  /** Reads an outstanding change again. The write is not repeated. */
  const resume = () => {
    const change = accepted.current;
    if (change === undefined || endpoint === undefined || outstanding?.phase === 'reading') return;
    void verify(change, endpoint, true);
  };

  return {
    /** The write in flight. */
    pending,
    /** Why the last write was refused, for the dialog that is still open. */
    failure,
    clearFailure: useCallback(() => setFailure(undefined), []),
    outstanding,
    isUnavailable,
    submit,
    resume,
    /** Why no other regional change can start now. */
    held:
      outstanding === undefined
        ? undefined
        : outstanding.phase === 'reading'
          ? 'Wait for Studio to confirm the requested change.'
          : 'Confirm the requested change first.',
    disconnected: endpoint === undefined || !connected,
  };
}

export type KeyChanges = ReturnType<typeof useKeyChanges>;
