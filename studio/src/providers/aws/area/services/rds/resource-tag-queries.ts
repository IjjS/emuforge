import { useQueryClient, type Query } from '@tanstack/react-query';

import { RequestError } from '../../../../../lib/aws/request';
import { noEndpoint } from '../../components/use-token-listing';
import { RDS_KEY, RDS_KEYS, useRdsRead, type RdsRead } from './queries';
import {
  listResourceTags,
  removeResourceTag,
  RESOURCE_TAG_OPERATIONS,
  saveResourceTag,
  type ResourceTag,
} from './resource-tag-api';
import type { TaggedKind, TaggedResource } from './resource-tag-target';

/** The tags of `resource`; without an ARN nothing is read. */
export function useResourceTags(endpoint: string | undefined, { kind, arn }: TaggedResource): RdsRead<ResourceTag[]> {
  return useRdsRead({
    key: [...RDS_KEY, 'resource-tags', kind, arn],
    endpoint,
    operation: RESOURCE_TAG_OPERATIONS.list,
    read: (at, signal) => (arn === undefined ? Promise.resolve([]) : listResourceTags(at, arn, signal)),
    enabled: arn !== undefined,
  });
}

/** The reads that hold a resource of each kind: its lists and its own page, whatever case its address was typed in. */
const HOLDERS: Readonly<Record<TaggedKind, readonly (readonly unknown[])[]>> = {
  instance: [RDS_KEYS.instances(), RDS_KEYS.instance()],
  cluster: [RDS_KEYS.clusters(), RDS_KEYS.cluster()],
  'db-snapshot': [RDS_KEYS.snapshots()],
  'cluster-snapshot': [[...RDS_KEY, 'cluster-snapshots']],
};

/** A read the emulator answered 501 is not sent again by a write. */
const canReadAgain = ({ state: { error } }: Query) =>
  !(error instanceof RequestError && error.failure.kind === 'not-implemented');

/**
 * The writes of one tag. Once one is accepted, the reads that hold the resource are made again where they can be, and
 * one that started before it is dropped; a refusal changes nothing, so nothing is read again. The tags themselves are
 * read again by the section that shows them.
 */
export function useResourceTagActions(endpoint: string | undefined, kind: TaggedKind) {
  const client = useQueryClient();
  const refreshHolders = () => {
    for (const queryKey of HOLDERS[kind]) {
      void client
        .cancelQueries({ queryKey })
        .then(() => client.invalidateQueries({ queryKey, predicate: canReadAgain }));
    }
  };
  return {
    save: async (arn: string, tag: Required<ResourceTag>, signal: AbortSignal) => {
      await saveResourceTag(endpoint ?? noEndpoint(), arn, tag, signal);
      refreshHolders();
    },
    remove: async (arn: string, key: string, signal: AbortSignal) => {
      await removeResourceTag(endpoint ?? noEndpoint(), arn, key, signal);
      refreshHolders();
    },
  };
}
