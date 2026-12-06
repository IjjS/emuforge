import { checkTagRows } from '../../lib/tag-rows';
import type { ZoneTag } from './tags-api';

export function checkZoneTagRows(original: readonly ZoneTag[], rows: readonly ZoneTag[]) {
  const emptyKeyTag = original.find(({ key }) => key === '');
  // A tag already held by the emulator may keep its empty key and original value.
  const retained = rows.findIndex(({ key, value }) => key === '' && value === emptyKeyTag?.value);
  const rowsToCheck = rows.filter((_, index) => index !== retained);
  const { errors, valueErrors, firstInvalid } = checkTagRows(rowsToCheck, undefined, {
    blankRows: true,
    lengths: true,
  });
  if (retained === -1) return { errors, valueErrors, firstInvalid };

  errors.splice(retained, 0, undefined);
  valueErrors.splice(retained, 0, undefined);
  return {
    errors,
    valueErrors,
    firstInvalid: firstInvalid !== undefined && firstInvalid >= retained ? firstInvalid + 1 : firstInvalid,
  };
}

export function zoneTagChanges(original: readonly ZoneTag[], rows: readonly ZoneTag[]) {
  const originalValues = new Map(original.map(({ key, value }) => [key, value]));
  const currentKeys = new Set(rows.map(({ key }) => key));
  return {
    addTags: rows.filter(({ key, value }) => originalValues.get(key) !== value),
    removeKeys: original.filter(({ key }) => !currentKeys.has(key)).map(({ key }) => key),
  };
}
