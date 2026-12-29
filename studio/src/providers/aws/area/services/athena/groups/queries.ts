import { useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { TokenListing } from '../../../components/use-token-listing';
import type { TagRow } from '../../../lib/tag-rows';
import { useAthenaListing, useAthenaRead, useAthenaWrite, WORK_GROUP_LISTS, workGroupRead } from '../queries';
import { useAthenaPage } from '../shared/visit';
import { findScopeGroup } from '../shared/work-groups';
import {
  DELETE_WORK_GROUP,
  deleteWorkGroup,
  GET_CALLER_IDENTITY,
  LIST_TAGS_FOR_RESOURCE,
  listTagsForResource,
  saveTags,
  TAG_RESOURCE,
  type TagSave,
  UNTAG_RESOURCE,
  untagResource,
  workGroupArn,
} from './requests';

/**
 * Whether the group is known to be gone. A refused read of it does not tell, whatever it says, so the whole list is
 * read after one. `false` while that is not settled, and when the list cannot be read. A list that the emulator does
 * not implement is asked for once.
 */
export function useIsWorkGroupAbsent(name: string, failure: RequestFailure | undefined): boolean {
  const refused = failure?.kind === 'other';
  const [isUnsupported, setIsUnsupported] = useState(false);
  const listed = useAthenaRead({
    key: [...WORK_GROUP_LISTS, 'scope', name],
    enabled: refused && !isUnsupported,
    read: (endpoint, signal) => findScopeGroup(endpoint, name, signal),
  });
  if (!isUnsupported && listed.failure?.kind === 'not-implemented') setIsUnsupported(true);
  return (
    refused &&
    !isUnsupported &&
    !listed.loading &&
    !listed.reading &&
    listed.failure === undefined &&
    listed.value === undefined
  );
}

/** The group's ARN, from the account the engine signs for. */
export function useWorkGroupArn(name: string) {
  return useAthenaRead({
    key: [GET_CALLER_IDENTITY, name],
    read: (endpoint, signal) => workGroupArn(endpoint, name, signal),
  });
}

/**
 * The tags of `arn`. Nothing is read until it is known. Once the emulator said that it does not implement the read, it
 * is not sent again, also when the ARN is read anew. A save reads the tags too, so its failure can say the same.
 */
export function useTagListing(arn: string | undefined, saveFailure: RequestFailure | undefined): TokenListing<TagRow> {
  const [unsupported, setUnsupported] = useState<RequestFailure>();
  const listing = useAthenaListing({
    key: [LIST_TAGS_FOR_RESOURCE, arn ?? null],
    enabled: arn !== undefined && unsupported === undefined,
    read: async (endpoint, token, signal) =>
      arn === undefined ? { items: [] } : listTagsForResource(endpoint, arn, token, signal),
  });
  const refusal = [listing.failure, saveFailure].find(
    (failure) => failure?.kind === 'not-implemented' && failure.operation === LIST_TAGS_FOR_RESOURCE,
  );
  if (unsupported === undefined && refusal !== undefined) setUnsupported(refusal);
  return unsupported === undefined ? listing : { ...listing, items: undefined, failure: unsupported, loading: false };
}

/** Saves entered tags. Its failure names the operation that failed, which can be the read before the write. */
export function useSaveTags() {
  const { visit } = useAthenaPage();
  return useAthenaWrite({
    operation: TAG_RESOURCE,
    send: (endpoint, input: TagSave, signal) => saveTags(endpoint, input, visit.isCurrent, signal),
    affected: ({ arn }, { kind }) => (kind === 'sent' ? [[LIST_TAGS_FOR_RESOURCE, arn]] : []),
  });
}

export function useUntagResource() {
  return useAthenaWrite({
    operation: UNTAG_RESOURCE,
    send: untagResource,
    affected: ({ arn }) => [[LIST_TAGS_FOR_RESOURCE, arn]],
  });
}

export function useDeleteWorkGroup() {
  return useAthenaWrite({
    operation: DELETE_WORK_GROUP,
    send: deleteWorkGroup,
    affected: ({ name }) => [WORK_GROUP_LISTS, workGroupRead(name)],
  });
}
