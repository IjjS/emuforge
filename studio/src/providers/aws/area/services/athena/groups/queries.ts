import type { RequestFailure } from '../../../../../../lib/aws/request';
import { useAthenaListing, useAthenaRead, useAthenaWrite, WORK_GROUP_LISTS, workGroupRead } from '../queries';
import { findScopeGroup } from '../shared/work-groups';
import {
  DELETE_WORK_GROUP,
  deleteWorkGroup,
  GET_CALLER_IDENTITY,
  LIST_TAGS_FOR_RESOURCE,
  listTagsForResource,
  TAG_RESOURCE,
  tagResource,
  UNTAG_RESOURCE,
  untagResource,
  workGroupArn,
} from './requests';

/**
 * Whether the group is known to be gone. A refused read of it does not tell, whatever it says, so the whole list is
 * read after one. `false` while that is not settled, and when the list cannot be read.
 */
export function useIsWorkGroupAbsent(name: string, failure: RequestFailure | undefined): boolean {
  const refused = failure?.kind === 'other';
  const listed = useAthenaRead({
    key: [...WORK_GROUP_LISTS, 'scope', name],
    enabled: refused,
    read: (endpoint, signal) => findScopeGroup(endpoint, name, signal),
  });
  return refused && !listed.loading && !listed.reading && listed.failure === undefined && listed.value === undefined;
}

/** The group's ARN, from the account the engine signs for. */
export function useWorkGroupArn(name: string) {
  return useAthenaRead({
    key: [GET_CALLER_IDENTITY, name],
    read: (endpoint, signal) => workGroupArn(endpoint, name, signal),
  });
}

/** The tags of `arn`. Nothing is read until it is known. */
export function useTagListing(arn: string | undefined) {
  return useAthenaListing({
    key: [LIST_TAGS_FOR_RESOURCE, arn ?? null],
    enabled: arn !== undefined,
    read: async (endpoint, token, signal) =>
      arn === undefined ? { items: [] } : listTagsForResource(endpoint, arn, token, signal),
  });
}

export function useTagResource() {
  return useAthenaWrite({
    operation: TAG_RESOURCE,
    send: tagResource,
    affected: ({ arn }) => [[LIST_TAGS_FOR_RESOURCE, arn]],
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
