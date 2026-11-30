import { checkTagRows, type TagRow, type TagRowOptions } from '../../lib/tag-rows';

export { MAX_TAGS, TAG_LIMIT_MESSAGE, tagChanges, tagsToRecord } from '../../components/tags';
export type { Tag as LogGroupTag } from '../../components/tags';

/**
 * What a tag may be in the emulator's log groups: `TagLogGroup` refuses a key that begins `aws:` (`CreateLogGroup`
 * takes it, and the form refuses it there too), and the lengths are the API model's (a key of up to 128 characters,
 * a value of up to 256). A blank row is refused with "Enter a key.".
 */
export const LOG_GROUP_TAG_RULES: TagRowOptions = { awsPrefix: true, blankRows: true, lengths: true };

export const MAX_TAGS_REASON = 'A log group can have up to 50 tags.';

export function checkLogGroupTags(rows: readonly TagRow[]) {
  return checkTagRows(rows, undefined, LOG_GROUP_TAG_RULES);
}
