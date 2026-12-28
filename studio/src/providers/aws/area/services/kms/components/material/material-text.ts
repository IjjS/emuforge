import { creationDateText } from '../../../../components/format-date';
import type { KeyMaterial } from '../../material-api';

export const IMPORT_MATERIAL = 'Import key material';

/** What was returned of a version, beside its ID. */
export function materialDescription({
  KeyMaterialState,
  KeyMaterialDescription,
  ExpirationModel,
  ValidTo,
}: KeyMaterial): string {
  const expiry = ValidTo === undefined ? undefined : `valid to ${creationDateText(ValidTo)}`;
  return [KeyMaterialState, KeyMaterialDescription, ExpirationModel, expiry].filter(Boolean).join(' · ');
}
