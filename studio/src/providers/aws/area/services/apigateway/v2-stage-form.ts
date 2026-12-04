import { checkTagRows, type TagRow } from '../../lib/tag-rows';

export const V2_STAGE_NAME_RULE = 'Use letters, digits, hyphens and underscores, or enter $default.';

export function v2StageNameError(name: string): string | undefined {
  return name === '$default' || /^[A-Za-z0-9_-]+$/.test(name) ? undefined : V2_STAGE_NAME_RULE;
}

export function checkV2StageTags(rows: readonly TagRow[]) {
  return checkTagRows(rows, undefined, { awsPrefix: true, blankRows: true, lengths: true });
}
