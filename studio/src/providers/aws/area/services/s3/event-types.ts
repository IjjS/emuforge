import type { ChoiceSource } from '../../components/use-paged-choices';

// The event types a notification rule can name (issue 679, design S3): the 31 of the SDK's `Event` that Studio sends
// with, the 27 of the CLI's model and the four the SDK adds (`s3:ObjectAnnotation:*`, `:Put`, `:Delete` and
// `s3:ObjectRetention:Put`). Every one was accepted alone by the emulator. A set that is known needs no read, so it is a
// source of one page. A wildcard (`s3:Group:*`) covers the single events of its group, and the emulator refuses a rule
// that names both ("Configurations overlap"), so a form chooses one or the other.

/** An event type: its name, which a form sends, and its group (the middle of `s3:{group}:{event}`). */
export interface EventType {
  name: string;
  group: string;
}

/** The set, in the order a field lists it. */
const NAMES = [
  's3:ObjectCreated:*',
  's3:ObjectCreated:Put',
  's3:ObjectCreated:Post',
  's3:ObjectCreated:Copy',
  's3:ObjectCreated:CompleteMultipartUpload',
  's3:ObjectRemoved:*',
  's3:ObjectRemoved:Delete',
  's3:ObjectRemoved:DeleteMarkerCreated',
  's3:ObjectRestore:*',
  's3:ObjectRestore:Post',
  's3:ObjectRestore:Completed',
  's3:ObjectRestore:Delete',
  's3:ObjectTagging:*',
  's3:ObjectTagging:Put',
  's3:ObjectTagging:Delete',
  's3:ObjectAcl:Put',
  's3:ObjectRetention:Put',
  's3:ObjectAnnotation:*',
  's3:ObjectAnnotation:Put',
  's3:ObjectAnnotation:Delete',
  's3:Replication:*',
  's3:Replication:OperationFailedReplication',
  's3:Replication:OperationMissedThreshold',
  's3:Replication:OperationReplicatedAfterThreshold',
  's3:Replication:OperationNotTracked',
  's3:LifecycleExpiration:*',
  's3:LifecycleExpiration:Delete',
  's3:LifecycleExpiration:DeleteMarkerCreated',
  's3:LifecycleTransition',
  's3:IntelligentTiering',
  's3:ReducedRedundancyLostObject',
] as const;

/** The group of an event name: `ObjectCreated` for `s3:ObjectCreated:Put`; an event with no group is its own. */
export function groupOf(name: string): string {
  const parts = name.split(':');
  return parts[1] ?? name;
}

/** An event type by its name, a name outside the set (a rule made elsewhere) kept as it is. */
export function eventTypeOf(name: string): EventType {
  return { name, group: groupOf(name) };
}

export const EVENT_TYPES: readonly EventType[] = NAMES.map(eventTypeOf);

/** The name of a group's wildcard. */
export function wildcardOf(group: string): string {
  return `s3:${group}:*`;
}

/** Whether an event is a group's wildcard. */
export function isWildcard(name: string): boolean {
  return name.endsWith(':*');
}

/** The single events of a group in the set, its wildcard left out. */
export function eventsOfGroup(group: string): string[] {
  return EVENT_TYPES.filter((type) => type.group === group && !isWildcard(type.name)).map((type) => type.name);
}

/** `events` without the single events a wildcard of `events` covers. */
export function withoutCovered(events: readonly string[]): string[] {
  const wildcards = new Set(events.filter(isWildcard).map(groupOf));
  return events.filter((name) => isWildcard(name) || !wildcards.has(groupOf(name)));
}

/** The sentence of a single event: its group and the part of its name after it (`ObjectCreated: Put`), the group alone for a name with none. */
export function eventDescription(name: string): string {
  const group = groupOf(name);
  const last = name.split(':')[2];
  return last === undefined || last === '' ? group : `${group}: ${last}`;
}

/** The sentence of a wildcard option. */
export function wildcardDescription(group: string): string {
  return `Every ${group} event. Its single events cannot be chosen with it.`;
}

/**
 * The event types as a field's source, `chosen` being the names chosen now: the single events of a chosen wildcard's
 * group are offered unavailable, and say why.
 */
export function eventChoices(endpoint: string | undefined, chosen: readonly string[]): ChoiceSource<EventType> {
  const covered = new Set(chosen.filter(isWildcard).map(groupOf));
  return {
    key: ['aws', 's3', 'event-types'],
    endpoint,
    operation: 'the event types',
    filtering: 'local',
    read: () => Promise.resolve({ items: [...EVENT_TYPES] }),
    optionOf: (type) => {
      if (isWildcard(type.name)) {
        return { value: type.name, label: type.name, description: wildcardDescription(type.group), group: type.group };
      }
      const blocked = covered.has(type.group);
      return {
        value: type.name,
        label: type.name,
        description: eventDescription(type.name),
        group: type.group,
        ...(blocked ? { disabled: true, disabledReason: `${wildcardOf(type.group)} is chosen and covers it` } : {}),
      };
    },
  };
}
