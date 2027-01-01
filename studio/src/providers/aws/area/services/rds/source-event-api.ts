import { DescribeEventsCommand, type Event as SdkEvent } from '@aws-sdk/client-rds';

import type { TokenPage } from '../../components/use-token-listing';
import { dateOf, sendRds, text, withValues } from './api';

// The events of one DB instance or DB cluster (issue 585), by its kind and its returned identifier together: a DB
// instance and a DB cluster may hold equal identifiers, and only both members keep their events apart. The emulator
// answers them oldest first, over a time range of its own when none is asked for, as here.

export const DESCRIBE_EVENTS = 'DescribeEvents';

/** How many events one request asks for. */
export const SOURCE_EVENTS_PAGE_SIZE = 20;

export type EventSourceType = 'db-instance' | 'db-cluster';

/** What the events are of. */
export interface EventSource {
  type: EventSourceType;
  /** The identifier as the emulator returned it, never an ARN. */
  id: string;
}

/** An event as returned. A value the answer lacks is absent. */
export interface SourceEvent {
  date?: Date;
  message?: string;
  categories: string[];
}

function eventOf(raw: SdkEvent): SourceEvent {
  return withValues<SourceEvent>(
    { categories: raw.EventCategories ?? [] },
    { date: dateOf(raw.Date), message: text(raw.Message) },
  );
}

/** One page of the events of `source`, in the answer's order, and its marker when there are more. */
export async function listSourceEvents(
  endpoint: string,
  { type, id }: EventSource,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<SourceEvent>> {
  const output = await sendRds(
    endpoint,
    DESCRIBE_EVENTS,
    (client, abortSignal) =>
      client.send(
        new DescribeEventsCommand({
          SourceType: type,
          SourceIdentifier: id,
          MaxRecords: SOURCE_EVENTS_PAGE_SIZE,
          ...(marker === undefined ? {} : { Marker: marker }),
        }),
        { abortSignal },
      ),
    signal,
  );
  const items = (output.Events ?? []).map(eventOf);
  const next = text(output.Marker);
  return next === undefined ? { items } : { items, next };
}

/** `events` by their instants, the latest first; equal instants keep their order, and one without a date is last. */
export function newestFirst(events: readonly SourceEvent[]): SourceEvent[] {
  const timeOf = ({ date }: SourceEvent) => date?.getTime() ?? Number.NEGATIVE_INFINITY;
  return [...events].sort((a, b) => {
    const [first, second] = [timeOf(a), timeOf(b)];
    return first === second ? 0 : second - first;
  });
}

/** Every event of `source`, newest first. It answers only once every page is read, so no part passes for the whole. */
export async function readSourceEvents(
  endpoint: string,
  source: EventSource,
  signal: AbortSignal,
): Promise<SourceEvent[]> {
  const events: SourceEvent[] = [];
  let marker: string | undefined;
  do {
    const page = await listSourceEvents(endpoint, source, marker, signal);
    events.push(...page.items);
    marker = page.next;
  } while (marker !== undefined);
  return newestFirst(events);
}
