import type { AreaConnection } from '../../../../components/emulator-line';
import { useResourceRead } from '../../shared/queries';
import type { TagOperations } from '../../shared/tags/tag-dialogs';
import { TagsSection } from '../../shared/tags/tags-section';
import { listTagsForResource, RESOURCE_TAG_OPERATIONS, tagResource, untagResource } from './tags-api';

const OPERATIONS: TagOperations = {
  read: { operation: RESOURCE_TAG_OPERATIONS.read, send: listTagsForResource },
  save: { operation: RESOURCE_TAG_OPERATIONS.save, send: tagResource },
  remove: { operation: RESOURCE_TAG_OPERATIONS.remove, send: untagResource },
};

// eslint-disable-next-line react-refresh/only-export-components -- the read is the section's own, held by the page so its Refresh reaches it
export function useResourceTags(endpoint: string | undefined, arn: string) {
  return useResourceRead(endpoint, arn, OPERATIONS.read.operation, OPERATIONS.read.send);
}

interface ResourceTagsProps {
  /** The endpoint, domain validation or external account binding the tags belong to. */
  arn: string;
  /** The kind of resource, as in "No tags for this ACME endpoint." */
  kind: string;
  read: ReturnType<typeof useResourceTags>;
  connection: AreaConnection;
  /** Read the page's resource and its tags again. */
  onChanged: () => void;
}

/** The resource tags of one ACME resource, which are not the tags its certificates get. */
export function ResourceTags({ arn, kind, read, connection, onChanged }: ResourceTagsProps) {
  return (
    <TagsSection read={read} connection={connection} kind={kind} editing={{ arn, operations: OPERATIONS, onChanged }} />
  );
}
