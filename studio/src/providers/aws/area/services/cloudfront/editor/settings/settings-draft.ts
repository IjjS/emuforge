import type {
  CustomErrorResponse,
  DistributionConfig,
  GeoRestriction,
  GeoRestrictionType,
  ViewerCertificate,
} from '@aws-sdk/client-cloudfront';

import { counted, type Row } from '../behaviors/behavior-draft';
import { withField } from '../origins/origins-draft';

const FIELDS = [
  'Comment',
  'Enabled',
  'DefaultRootObject',
  'PriceClass',
  'HttpVersion',
  'IsIPV6Enabled',
  'Logging',
  'ViewerCertificate',
  'CacheTagConfig',
  'ContinuousDeploymentPolicyId',
  'ConnectionFunctionAssociation',
  'ViewerMtlsConfig',
] as const;

const LISTS = ['Aliases', 'Restrictions', 'CustomErrorResponses'] as const;
type SettingsFields = Pick<DistributionConfig, (typeof FIELDS)[number]>;
type SettingsOutput = SettingsFields & Pick<DistributionConfig, (typeof LISTS)[number]>;
type SettingsSnapshot = Partial<SettingsOutput>;

export type CertificateSource = 'cloudfront' | 'acm' | 'iam';
export const MAX_ALIASES = 100;
export const MAX_COMMENT = 128;
export const MAX_ROOT_OBJECT = 255;

export interface ErrorResponseDraft {
  starting?: CustomErrorResponse | undefined;
  errorCode: string;
  path: string | undefined;
  responseCode: string | undefined;
  ttl: string;
}

export interface SettingsDraft {
  starting: SettingsSnapshot | undefined;
  fields: SettingsFields;
  certificateSource: CertificateSource | undefined;
  aliases: Row<string>[];
  geoType: GeoRestrictionType | undefined;
  locations: Row<string>[];
  customErrors: Row<ErrorResponseDraft>[];
}

function startingRows<T>(values: T[] | undefined): Row<T>[] {
  return (values ?? []).map((value, index) => ({ key: String(index), value }));
}

function certificateSource(certificate: ViewerCertificate | undefined): CertificateSource | undefined {
  if (certificate?.CloudFrontDefaultCertificate === true) return 'cloudfront';
  if (certificate?.ACMCertificateArn) return 'acm';
  if (certificate?.IAMCertificateId) return 'iam';
  return undefined;
}

function errorResponseDraft(response: CustomErrorResponse): ErrorResponseDraft {
  return {
    starting: response,
    errorCode: response.ErrorCode === undefined ? '' : String(response.ErrorCode),
    path: response.ResponsePagePath,
    responseCode: response.ResponseCode,
    ttl: response.ErrorCachingMinTTL === undefined ? '' : String(response.ErrorCachingMinTTL),
  };
}

export function createSettingsDraft(starting?: SettingsSnapshot): SettingsDraft {
  const fields: SettingsFields = {
    Comment: starting === undefined ? '' : starting.Comment,
    Enabled: starting?.Enabled,
  };
  for (const field of FIELDS) {
    Object.assign(fields, starting?.[field] === undefined ? {} : { [field]: starting[field] });
  }
  return {
    starting,
    fields,
    certificateSource: certificateSource(starting?.ViewerCertificate),
    aliases: startingRows(starting?.Aliases?.Items),
    geoType: starting?.Restrictions?.GeoRestriction?.RestrictionType,
    locations: startingRows(starting?.Restrictions?.GeoRestriction?.Items),
    customErrors: startingRows(starting?.CustomErrorResponses?.Items?.map(errorResponseDraft)),
  };
}

export function withSettingsField<K extends keyof SettingsFields>(
  draft: SettingsDraft,
  field: K,
  value: SettingsFields[K],
): SettingsDraft {
  return { ...draft, fields: withField(draft.fields, field, value) };
}

export function preserveStartingEmpty(value: string | undefined, starting: string | undefined): string | undefined {
  return value || (starting === '' ? '' : undefined);
}

export function chooseCertificateSource(draft: SettingsDraft, source: CertificateSource | undefined): SettingsDraft {
  if (source !== undefined && source === draft.certificateSource) return draft;

  const current = draft.fields.ViewerCertificate;
  const original = draft.starting?.ViewerCertificate;
  let next: ViewerCertificate | undefined;
  if (source === certificateSource(original)) {
    next = source === undefined ? undefined : original;
    if (source === 'acm' || source === 'iam') {
      // The starting choice belongs to this source, while the TLS selections are shared by custom sources.
      const shared = draft.certificateSource === 'acm' || draft.certificateSource === 'iam' ? current : original;
      next = withField({ ...next }, 'SSLSupportMethod', shared?.SSLSupportMethod);
      next = withField(next, 'MinimumProtocolVersion', shared?.MinimumProtocolVersion);
    }
  } else if (source === 'cloudfront') {
    next = { CloudFrontDefaultCertificate: true };
  } else if (source !== undefined) {
    next = { CloudFrontDefaultCertificate: false };
    next = withField(
      next,
      'SSLSupportMethod',
      current?.CloudFrontDefaultCertificate ? undefined : current?.SSLSupportMethod,
    );
    next = withField(
      next,
      'MinimumProtocolVersion',
      current?.CloudFrontDefaultCertificate ? undefined : current?.MinimumProtocolVersion,
    );
  }
  return { ...withSettingsField(draft, 'ViewerCertificate', next), certificateSource: source };
}

export function chooseCertificate(draft: SettingsDraft, id: string | undefined): SettingsDraft {
  const field = draft.certificateSource === 'acm' ? 'ACMCertificateArn' : 'IAMCertificateId';
  const current = draft.fields.ViewerCertificate;
  if (id === current?.[field]) return draft;

  const next = withField({ ...current }, field, id);
  delete next.Certificate;
  delete next.CertificateSource;
  return withSettingsField(draft, 'ViewerCertificate', next);
}

type Collection<T> = { Quantity: number | undefined; Items?: T[] | undefined };

function sameItems<T>(
  items: T[],
  previous: T[] | undefined,
  same: (item: T, starting: T) => boolean = Object.is,
): boolean {
  return (
    items.length === (previous?.length ?? 0) &&
    items.every((item, index) => {
      const original = previous?.[index];
      return original !== undefined && same(item, original);
    })
  );
}

function collectionOutput<T>(
  items: T[],
  original: Collection<T> | undefined,
  same?: (item: T, starting: T) => boolean,
): Collection<T> | undefined {
  if (sameItems(items, original?.Items, same)) return original;
  return items.length === 0 ? undefined : { ...original, ...counted(items) };
}

function geoOutput(draft: SettingsDraft): SettingsOutput['Restrictions'] {
  const original = draft.starting?.Restrictions;
  const geo = original?.GeoRestriction;
  const items = draft.locations.map(({ value }) => value);
  if (draft.geoType === geo?.RestrictionType && sameItems(items, geo?.Items)) return original;
  if (draft.geoType === undefined) return undefined;
  const selection: GeoRestriction = { ...geo, RestrictionType: draft.geoType, ...counted(items) };
  if (draft.geoType === 'none') {
    selection.Quantity = 0;
    return { ...original, GeoRestriction: withField(selection, 'Items', undefined) };
  }
  return {
    ...original,
    GeoRestriction: selection,
  };
}

function errorResponseOutput({
  starting,
  errorCode,
  path,
  responseCode,
  ttl,
}: ErrorResponseDraft): CustomErrorResponse {
  let response: CustomErrorResponse = { ...starting, ErrorCode: errorCode === '' ? undefined : Number(errorCode) };
  response = withField(response, 'ResponsePagePath', path);
  response = withField(response, 'ResponseCode', responseCode);
  return withField(response, 'ErrorCachingMinTTL', ttl === '' ? undefined : Number(ttl));
}

function sameErrorResponse(a: CustomErrorResponse, b: CustomErrorResponse): boolean {
  return (
    a.ErrorCode === b.ErrorCode &&
    a.ResponsePagePath === b.ResponsePagePath &&
    a.ResponseCode === b.ResponseCode &&
    a.ErrorCachingMinTTL === b.ErrorCachingMinTTL
  );
}

export function settingsOutput(draft: SettingsDraft): SettingsOutput {
  const { ViewerMtlsConfig: mtls, ...fields } = draft.fields;
  // Keep an empty structure saved externally when the edit restores its original contents.
  const includeMtls =
    mtls !== undefined &&
    (mtls.Mode !== undefined ||
      mtls.TrustStoreConfig !== undefined ||
      JSON.stringify(mtls) === JSON.stringify(draft.starting?.ViewerMtlsConfig));
  const aliases = collectionOutput(
    draft.aliases.map(({ value }) => value),
    draft.starting?.Aliases,
  );
  const restrictions = geoOutput(draft);
  const customErrors = collectionOutput(
    draft.customErrors.map(({ value }) => errorResponseOutput(value)),
    draft.starting?.CustomErrorResponses,
    sameErrorResponse,
  );
  return {
    ...fields,
    ...(includeMtls ? { ViewerMtlsConfig: mtls } : {}),
    ...(aliases === undefined ? {} : { Aliases: aliases }),
    ...(restrictions === undefined ? {} : { Restrictions: restrictions }),
    ...(customErrors === undefined ? {} : { CustomErrorResponses: customErrors }),
  };
}

export function applySettings(config: DistributionConfig, draft: SettingsDraft): DistributionConfig {
  const retained = { ...config };
  for (const field of [...FIELDS, ...LISTS]) Reflect.deleteProperty(retained, field);
  return { ...retained, ...settingsOutput(draft) };
}
