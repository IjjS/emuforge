import {
  MAX_ALIASES,
  MAX_COMMENT,
  MAX_ROOT_OBJECT,
  type ErrorResponseDraft,
  type SettingsDraft,
} from './settings-draft';

type ErrorResponseErrors = Partial<Record<Exclude<keyof ErrorResponseDraft, 'starting'>, string>>;

export interface SettingsErrors {
  Enabled?: string;
  Comment?: string;
  DefaultRootObject?: string;
  PriceClass?: string;
  HeaderName?: string;
  Locations?: string;
  Certificate?: string;
  Aliases?: string;
  TrustStoreId?: string;
  locations?: Record<string, string>;
  customErrors?: Record<string, ErrorResponseErrors>;
}

function errorResponseErrors({ errorCode, path, responseCode, ttl }: ErrorResponseDraft): ErrorResponseErrors {
  const errors: ErrorResponseErrors = {};
  if (errorCode.trim() === '') errors.errorCode = 'Enter an error code.';
  else if (!Number.isInteger(Number(errorCode))) errors.errorCode = 'Enter a whole number for the error code.';
  if (path && !path.startsWith('/')) errors.path = 'Start the response page path with /.';
  if (responseCode && !/^\d+$/.test(responseCode)) errors.responseCode = 'Enter a numeric response code.';
  if (ttl !== '' && (ttl.trim() === '' || !Number.isInteger(Number(ttl)) || Number(ttl) < 0)) {
    errors.ttl = 'Enter a whole number of seconds, 0 or greater.';
  }
  return errors;
}

function validateGeo(draft: SettingsDraft, errors: SettingsErrors) {
  if (draft.geoType !== 'whitelist' && draft.geoType !== 'blacklist') return;
  if (draft.locations.length === 0) errors.Locations = 'Add at least one location.';
  for (const { key, value } of draft.locations) {
    if (!/^[A-Z]{2}$/.test(value)) (errors.locations ??= {})[key] = 'Enter a two-letter uppercase location code.';
  }
}

function validateCertificate(draft: SettingsDraft, errors: SettingsErrors) {
  const viewer = draft.fields.ViewerCertificate;
  if (draft.certificateSource === 'acm' && !viewer?.ACMCertificateArn) {
    errors.Certificate = 'Choose an ACM certificate for ACM.';
  }
  if (draft.certificateSource === 'iam' && !viewer?.IAMCertificateId) {
    errors.Certificate = 'Choose an IAM certificate for IAM.';
  }

  const startingAliases = draft.starting?.Aliases?.Items ?? [];
  const keptExternalAliases =
    viewer === draft.starting?.ViewerCertificate &&
    startingAliases.length === draft.aliases.length &&
    draft.aliases.every(({ value }, index) => startingAliases[index] === value);
  if (keptExternalAliases) return;
  if (draft.aliases.length > MAX_ALIASES) errors.Aliases = `Use at most ${MAX_ALIASES} aliases.`;
  if (draft.aliases.length > 0 && (draft.certificateSource === 'cloudfront' || draft.certificateSource === undefined)) {
    errors.Aliases = 'Clear the aliases before using the default certificate.';
  }
}

export function validateSettings(draft: SettingsDraft): SettingsErrors {
  const { fields, starting } = draft;
  const errors: SettingsErrors = {};
  if (starting && starting.Enabled === undefined) {
    errors.Enabled = 'Missing required value: Enabled.';
  } else if (fields.Enabled === undefined) {
    errors.Enabled = 'Choose whether to enable the distribution.';
  }
  if (fields.Comment === undefined || (starting && starting.Comment === undefined)) {
    errors.Comment = 'Missing required value: Comment.';
  } else if (Array.from(fields.Comment).length > MAX_COMMENT) errors.Comment = `Use at most ${MAX_COMMENT} characters.`;
  if (Array.from(fields.DefaultRootObject ?? '').length > MAX_ROOT_OBJECT) {
    errors.DefaultRootObject = `Use at most ${MAX_ROOT_OBJECT} characters.`;
  }
  if (starting) {
    if (starting.PriceClass === undefined) errors.PriceClass = 'Missing required value: PriceClass.';
    else if (fields.PriceClass === undefined) errors.PriceClass = 'Choose a price class.';
  }
  if (fields.CacheTagConfig && !fields.CacheTagConfig.HeaderName) errors.HeaderName = 'Enter a cache tag header name.';
  if (fields.ViewerMtlsConfig?.TrustStoreConfig && !fields.ViewerMtlsConfig.TrustStoreConfig.TrustStoreId) {
    errors.TrustStoreId = 'Choose a trust store.';
  }

  validateGeo(draft, errors);
  validateCertificate(draft, errors);
  for (const { key, value } of draft.customErrors) {
    const rowErrors = errorResponseErrors(value);
    if (Object.keys(rowErrors).length > 0) (errors.customErrors ??= {})[key] = rowErrors;
  }
  return errors;
}

export function hasSettingsErrors(errors: SettingsErrors): boolean {
  return Object.keys(errors).length > 0;
}
