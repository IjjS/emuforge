import { checkTagRows, type TagRow, type TagRowsCheck } from '../../../../lib/tag-rows';
import type { InitialSettings } from '../../api';

/** The most characters of a description a new key or replica takes. */
export const DESCRIPTION_LIMIT = 8192;

/** The initial settings as a form holds them, for a new key and for a new replica alike. */
export interface InitialSettingsDraft {
  description: string;
  tags: TagRow[];
  policyMode: 'default' | 'custom';
  policyDocument: string;
  bypassLockoutCheck: boolean;
}

export const EMPTY_INITIAL_SETTINGS: InitialSettingsDraft = {
  description: '',
  tags: [],
  policyMode: 'default',
  policyDocument: '',
  bypassLockoutCheck: false,
};

/** Whether the form shows anything other than what it opened with. */
export function hasInitialSettings({ description, tags, policyMode }: InitialSettingsDraft): boolean {
  return description !== '' || tags.length > 0 || policyMode !== 'default';
}

type InvalidPlace = { field: 'description' } | { field: 'tag'; index: number } | { field: 'policy' };

export interface InitialSettingsCheck {
  descriptionError: string | undefined;
  tagErrors: TagRowsCheck['errors'];
  policyError: string | undefined;
  /** The first field that keeps the settings from being sent, in the order the form shows them. */
  firstInvalid: InvalidPlace | undefined;
  /** What is sent when nothing is invalid. */
  settings: InitialSettings;
}

function documentError(text: string): string | undefined {
  if (text.trim() === '') return 'Enter a policy document.';
  try {
    JSON.parse(text);
    return undefined;
  } catch (error) {
    return error instanceof SyntaxError ? `Invalid JSON. ${error.message}` : 'Enter valid JSON.';
  }
}

export function checkInitialSettings(draft: InitialSettingsDraft): InitialSettingsCheck {
  const { description, policyMode, policyDocument, bypassLockoutCheck } = draft;
  const custom = policyMode === 'custom';
  // The limit counts characters, not UTF-16 units.
  const descriptionError =
    [...description].length > DESCRIPTION_LIMIT
      ? `The description can have up to ${String(DESCRIPTION_LIMIT)} characters.`
      : undefined;
  const tags = checkTagRows(draft.tags, undefined, { awsPrefix: true });
  const policyError = custom ? documentError(policyDocument) : undefined;
  const firstInvalid: InvalidPlace | undefined =
    descriptionError !== undefined
      ? { field: 'description' }
      : tags.firstInvalid !== undefined
        ? { field: 'tag', index: tags.firstInvalid }
        : policyError !== undefined
          ? { field: 'policy' }
          : undefined;
  return {
    descriptionError,
    tagErrors: tags.errors,
    policyError,
    firstInvalid,
    settings: {
      description,
      tags: tags.tags,
      ...(custom ? { policy: { document: policyDocument, bypassLockoutCheck } } : {}),
    },
  };
}
