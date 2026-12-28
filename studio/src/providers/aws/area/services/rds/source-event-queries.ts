import { RDS_KEY, useRdsRead, type RdsRead } from './queries';
import { DESCRIBE_EVENTS, readSourceEvents, type EventSource, type SourceEvent } from './source-event-api';

/** The whole event history of `source`, read from the first page on every opening and refresh. */
export function useSourceEvents(endpoint: string | undefined, { type, id }: EventSource): RdsRead<SourceEvent[]> {
  return useRdsRead({
    key: [...RDS_KEY, 'events', type, id],
    endpoint,
    operation: DESCRIBE_EVENTS,
    read: (at, signal) => readSourceEvents(at, { type, id }, signal),
  });
}
