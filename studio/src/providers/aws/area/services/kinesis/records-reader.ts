import { useLayoutEffect, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../lib/aws/request';
import { failureOf } from '../../components/use-token-listing';
import {
  readRecords,
  RECORD_OPERATIONS,
  startRead,
  type RecordStart,
  type RecordsPage,
  type ShardRecord,
} from './records-api';

interface ReadPosition {
  shardId: string;
  start: RecordStart;
}

interface ReaderState {
  records: ShardRecord[];
  status: 'idle' | 'loading' | 'read' | 'failed';
  nextIterator?: string;
  childShardIds?: string[];
  empty?: 'first' | 'first-yet' | 'more';
  failure?: RequestFailure;
}

const INITIAL: ReaderState = { records: [], status: 'idle' };

function received(page: RecordsPage, existing: ShardRecord[], empty: NonNullable<ReaderState['empty']>): ReaderState {
  return {
    records: [...existing, ...page.records],
    status: 'read',
    ...(page.nextIterator === undefined
      ? { childShardIds: page.childShardIds }
      : { nextIterator: page.nextIterator, ...(page.records.length === 0 ? { empty } : {}) }),
  };
}

export function useRecordsReader(endpoint: string | undefined, name: string) {
  const [state, setState] = useState(INITIAL);
  const [target, setTarget] = useState({ endpoint, name });
  if (target.endpoint !== endpoint || target.name !== name) {
    setTarget({ endpoint, name });
    setState(INITIAL);
  }
  const unavailable = state.failure?.kind === 'not-implemented';
  const pending = useRef<AbortController | undefined>(undefined);
  const position = useRef<ReadPosition | undefined>(undefined);

  useLayoutEffect(
    () => () => {
      pending.current?.abort();
      pending.current = undefined;
      position.current = undefined;
    },
    [endpoint, name],
  );

  function reset() {
    pending.current?.abort();
    pending.current = undefined;
    position.current = undefined;
    setState(
      state.failure?.kind === 'not-implemented' ? { ...INITIAL, status: 'failed', failure: state.failure } : INITIAL,
    );
  }

  async function run(at: string, read: ReadPosition | string) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    const more = typeof read === 'string';
    const records = more ? state.records : [];
    setState({ ...INITIAL, status: 'loading', records });
    let operation: string = RECORD_OPERATIONS.startRead;
    try {
      const iterator = more ? read : await startRead(at, name, read.shardId, read.start, signal);
      if (signal.aborted) return;

      operation = RECORD_OPERATIONS.readRecords;
      const page = await readRecords(at, iterator, signal);
      if (!signal.aborted) {
        setState(received(page, records, more ? 'more' : read.start.kind === 'oldest' ? 'first' : 'first-yet'));
      }
    } catch (error) {
      if (!signal.aborted) {
        const failure = failureOf(error, operation);
        setState({ records, status: 'failed', failure });
      }
    } finally {
      if (pending.current === controller) pending.current = undefined;
    }
  }

  function start(shardId: string, from: RecordStart) {
    if (endpoint === undefined || unavailable) return;
    const choice = { shardId, start: from };
    position.current = choice;
    return run(endpoint, choice);
  }

  function more() {
    if (endpoint === undefined || state.nextIterator === undefined || pending.current !== undefined) return;
    return run(endpoint, state.nextIterator);
  }

  function startAgain() {
    if (endpoint === undefined || position.current === undefined || unavailable) return;
    return run(endpoint, position.current);
  }

  return { ...state, unavailable, start, more, startAgain, reset };
}
