import { Event } from '@aws-sdk/client-s3';
import { expect, it } from 'vitest';

import {
  EVENT_TYPES,
  eventChoices,
  eventsOfGroup,
  groupOf,
  isWildcard,
  withoutCovered,
  wildcardOf,
} from './event-types';

// Issue 679 (test-criteria.md, "Unit s3 — s3/event-types.test.ts").

/** The 27 event types of the AWS CLI's S3 model; the SDK Studio sends with adds four. */
const CLI = [
  's3:ReducedRedundancyLostObject',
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
  's3:Replication:*',
  's3:Replication:OperationFailedReplication',
  's3:Replication:OperationNotTracked',
  's3:Replication:OperationMissedThreshold',
  's3:Replication:OperationReplicatedAfterThreshold',
  's3:ObjectTagging:*',
  's3:ObjectTagging:Put',
  's3:ObjectTagging:Delete',
  's3:ObjectAcl:Put',
  's3:LifecycleTransition',
  's3:LifecycleExpiration:*',
  's3:LifecycleExpiration:Delete',
  's3:LifecycleExpiration:DeleteMarkerCreated',
  's3:IntelligentTiering',
];
const SDK_ONLY = [
  's3:ObjectAnnotation:*',
  's3:ObjectAnnotation:Put',
  's3:ObjectAnnotation:Delete',
  's3:ObjectRetention:Put',
];

it('holds 31 types, each once: the 27 of the CLI model and the 4 of the SDK', () => {
  const names = EVENT_TYPES.map((type) => type.name);
  expect(names).toHaveLength(31);
  expect(new Set(names).size).toBe(31);
  expect(CLI).toHaveLength(27);
  for (const name of [...CLI, ...SDK_ONLY]) expect(names).toContain(name);
  expect([...names].sort()).toEqual(Object.values(Event).sort());
});

it('gives each wildcard exactly the events of its group, the wildcards and a group of one event aside', () => {
  const wildcards = EVENT_TYPES.filter((type) => isWildcard(type.name));
  expect(wildcards.map((type) => type.group)).toEqual([
    'ObjectCreated',
    'ObjectRemoved',
    'ObjectRestore',
    'ObjectTagging',
    'ObjectAnnotation',
    'Replication',
    'LifecycleExpiration',
  ]);
  for (const { group, name } of wildcards) {
    expect(name).toBe(wildcardOf(group));
    const own = EVENT_TYPES.filter((type) => groupOf(type.name) === group && !isWildcard(type.name)).map(
      (type) => type.name,
    );
    expect(eventsOfGroup(group)).toEqual(own);
    expect(own.length).toBeGreaterThan(0);
  }
  expect(eventsOfGroup('ObjectCreated')).toEqual([
    's3:ObjectCreated:Put',
    's3:ObjectCreated:Post',
    's3:ObjectCreated:Copy',
    's3:ObjectCreated:CompleteMultipartUpload',
  ]);
});

it('drops the events a chosen wildcard covers and keeps every other', () => {
  expect(
    withoutCovered(['s3:ObjectCreated:Put', 's3:ObjectRemoved:Delete', 's3:ObjectCreated:*', 's3:ObjectCreated:Copy']),
  ).toEqual(['s3:ObjectRemoved:Delete', 's3:ObjectCreated:*']);
  expect(withoutCovered(['s3:ObjectCreated:Put'])).toEqual(['s3:ObjectCreated:Put']);
});

it('offers a covered event unavailable with its reason, and describes a wildcard by its group', async () => {
  const source = eventChoices('http://127.0.0.1:1', ['s3:ObjectCreated:*']);
  const page = await source.read('http://127.0.0.1:1', '', undefined, new AbortController().signal);
  expect(page.items).toHaveLength(31);
  expect(page.next).toBeUndefined();
  const option = (name: string) => {
    const type = page.items.find((each) => each.name === name);
    if (type === undefined) throw new Error(name);
    return source.optionOf(type);
  };
  expect(option('s3:ObjectCreated:*')).toMatchObject({
    description: 'Every ObjectCreated event. Its single events cannot be chosen with it.',
  });
  expect(option('s3:ObjectCreated:*')).not.toHaveProperty('tags');
  expect(option('s3:ObjectCreated:*')).toMatchObject({ group: 'ObjectCreated' });
  expect(option('s3:ObjectCreated:Put')).toMatchObject({ group: 'ObjectCreated' });
  expect(option('s3:ObjectCreated:Put')).toMatchObject({ description: 'ObjectCreated: Put', disabled: true });
  expect(option('s3:ObjectRemoved:Delete')).not.toHaveProperty('disabled');
  expect(option('s3:ObjectRemoved:Delete')).toMatchObject({ description: 'ObjectRemoved: Delete' });
  expect(option('s3:LifecycleTransition')).toMatchObject({ description: 'LifecycleTransition' });
  expect(option('s3:ReducedRedundancyLostObject')).toMatchObject({ description: 'ReducedRedundancyLostObject' });
});
