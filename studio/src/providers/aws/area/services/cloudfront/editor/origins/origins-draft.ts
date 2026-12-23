import type {
  CustomOriginConfig,
  Origin,
  OriginCustomHeader,
  Origins,
  S3OriginConfig,
  VpcOriginConfig,
} from '@aws-sdk/client-cloudfront';

import type { UnavailableReferences } from './local-references';

export const MAX_ORIGINS = 100;
export const MAX_HEADERS = 10;
const IDENTITY_PREFIX = 'origin-access-identity/cloudfront/';

export type OriginKind = 'custom' | 's3' | 'vpc';
export type S3Access = 'none' | 'identity' | 'control';

export interface OriginRow {
  key: string;
  origin: Origin;
  kind: OriginKind | undefined;
  access: S3Access;
  starting: Origin | undefined;
  headerKeys: string[];
}

export interface OriginsDraft {
  rows: OriginRow[];
  starting: Origins | undefined;
  unavailableIds: UnavailableReferences;
}

function kindOf(origin: Origin): OriginKind | undefined {
  if (origin.VpcOriginConfig) return 'vpc';
  if (origin.S3OriginConfig) return 's3';
  if (origin.CustomOriginConfig) return 'custom';
  if (origin.OriginAccessControlId && s3Bucket(origin.DomainName)) return 's3';
}

export function createOriginsDraft(starting?: Origins): OriginsDraft {
  return {
    starting,
    unavailableIds: new Map(),
    rows: (starting?.Items ?? []).map((origin, index) => ({
      key: String(index),
      origin,
      starting: origin,
      kind: kindOf(origin),
      access: s3Access(origin),
      headerKeys: (origin.CustomHeaders?.Items ?? []).map((_, index) => String(index)),
    })),
  };
}

export function newOrigin(): OriginRow {
  return {
    key: crypto.randomUUID(),
    origin: { Id: undefined, DomainName: undefined },
    kind: undefined,
    access: 'none',
    starting: undefined,
    headerKeys: [],
  };
}

export function withField<T, K extends keyof T>(value: T, field: K, next: T[K]): T {
  const { [field]: previous, ...rest } = value;
  if (next === previous) return value;
  return next === undefined ? (rest as T) : { ...value, [field]: next };
}

export function updateOrigin(row: OriginRow, origin: Origin): OriginRow {
  return { ...row, origin };
}

export function chooseOriginKind(row: OriginRow, kind: OriginKind | undefined): OriginRow {
  if (row.kind === kind) return row;

  let origin = { ...row.origin };
  delete origin.CustomOriginConfig;
  delete origin.S3OriginConfig;
  delete origin.VpcOriginConfig;
  delete origin.OriginAccessControlId;

  const startingKind = row.starting && kindOf(row.starting);
  // Returning to the opening kind should restore its choices without overwriting common edits.
  const starting = startingKind === kind ? row.starting : undefined;
  if (starting) {
    for (const field of ['CustomOriginConfig', 'S3OriginConfig', 'VpcOriginConfig', 'OriginAccessControlId'] as const) {
      origin = withField(origin, field, starting[field]);
    }
    if (kind === 's3') origin.DomainName = starting.DomainName;
    return { ...row, kind, origin, access: s3Access(starting) };
  }
  switch (kind) {
    case 'custom':
      origin.CustomOriginConfig = {
        HTTPPort: undefined,
        HTTPSPort: undefined,
        OriginProtocolPolicy: undefined,
      };
      break;
    case 's3':
      origin.S3OriginConfig = { OriginAccessIdentity: '' };
      origin.DomainName = undefined;
      break;
    case 'vpc':
      origin.VpcOriginConfig = { VpcOriginId: undefined };
      break;
  }
  return { ...row, kind, origin, access: 'none' };
}

export function s3Bucket(domain: string | undefined): string | undefined {
  if (!domain) return undefined;
  // Only derive a bucket name from a recognized S3 address. Other external domains stay exact.
  return /^([a-zA-Z0-9._-]+)\.s3(?:[.-][a-z0-9-]+)*\.amazonaws\.com(?:\.cn)?$/.exec(domain)?.[1] ?? domain;
}

export function chooseS3Bucket(origin: Origin, bucket: string): Origin {
  return bucket === s3Bucket(origin.DomainName) ? origin : { ...origin, DomainName: `${bucket}.s3.amazonaws.com` };
}

export function s3Access(origin: Origin): S3Access {
  if (origin.OriginAccessControlId) return 'control';
  return origin.S3OriginConfig?.OriginAccessIdentity ? 'identity' : 'none';
}

export function identityId(origin: Origin): string | undefined {
  const identity = origin.S3OriginConfig?.OriginAccessIdentity;
  return identity?.startsWith(IDENTITY_PREFIX) ? identity.slice(IDENTITY_PREFIX.length) : identity || undefined;
}

export function chooseS3Access(row: OriginRow, access: S3Access): OriginRow {
  const { origin, starting } = row;
  if (row.access === access) return row;
  const initial = starting && s3Access(starting) === access ? starting : undefined;
  const startingEmptyControl = starting?.OriginAccessControlId === '' && kindOf(starting) === 's3' ? '' : undefined;
  const control = access === 'control' ? initial?.OriginAccessControlId : startingEmptyControl;
  return {
    ...row,
    access,
    origin: {
      ...withField(origin, 'OriginAccessControlId', control),
      S3OriginConfig: {
        ...origin.S3OriginConfig,
        OriginAccessIdentity: access === 'identity' ? initial?.S3OriginConfig?.OriginAccessIdentity : '',
      },
    },
  };
}

export function chooseIdentity(origin: Origin, id: string): Origin {
  return {
    ...origin,
    S3OriginConfig: {
      ...origin.S3OriginConfig,
      OriginAccessIdentity:
        id === identityId(origin) ? origin.S3OriginConfig?.OriginAccessIdentity : `${IDENTITY_PREFIX}${id}`,
    },
  };
}

export function setHeaders(row: OriginRow, headers: OriginCustomHeader[] | undefined, headerKeys: string[]): OriginRow {
  return {
    ...row,
    origin: withField(
      row.origin,
      'CustomHeaders',
      headers === undefined ? undefined : { ...row.origin.CustomHeaders, Quantity: headers.length, Items: headers },
    ),
    headerKeys,
  };
}

export function originsOutput({ rows, starting }: OriginsDraft): Origins {
  if (
    starting &&
    rows.length === starting.Items?.length &&
    rows.every(({ origin }, index) => origin === starting.Items?.[index])
  ) {
    return starting;
  }
  return { ...starting, Quantity: rows.length, Items: rows.map(({ origin }) => origin) };
}

export interface OriginErrors {
  id?: string;
  domain?: string;
  attempts?: string;
  connectionTimeout?: string;
  responseTimeout?: string;
  shield?: string;
  shieldRegion?: string;
  headers?: string;
  headerRows?: { name: string | undefined; value: string | undefined }[];
  custom?: ReturnType<typeof validateCustom>;
  s3?: ReturnType<typeof validateS3>;
  vpc?: ReturnType<typeof validateVpc>;
}

export interface OriginsErrors {
  list: string | undefined;
  rows: Record<string, OriginErrors>;
}

export interface NumberLimits {
  min?: number;
  max?: number;
}

export const attemptLimits = { min: 1, max: 3 };
export const connectionLimits = { min: 1, max: 10 };
export const portLimits = { min: 1, max: 65535 };

export function numberRule({ min, max }: NumberLimits): string {
  if (min === undefined) return 'Enter a whole number.';
  if (max === undefined) return `Enter a whole number of at least ${min}.`;
  return `Enter a whole number from ${min} to ${max}.`;
}

function numberError(value: number | undefined, limits: NumberLimits, required?: string) {
  if (value === undefined) return required;
  const { min = -Infinity, max = Infinity } = limits;
  if (!Number.isInteger(value) || value < min || value > max) return numberRule(limits);
}

function validateCustom(config: CustomOriginConfig) {
  return {
    httpPort: numberError(config.HTTPPort, portLimits, 'Enter an HTTP port.'),
    httpsPort: numberError(config.HTTPSPort, portLimits, 'Enter an HTTPS port.'),
    protocol: config.OriginProtocolPolicy === undefined ? 'Choose an origin protocol policy.' : undefined,
    readTimeout: numberError(config.OriginReadTimeout, {}),
    keepaliveTimeout: numberError(config.OriginKeepaliveTimeout, {}),
    certificate:
      config.OriginMtlsConfig?.ClientCertificateArn === undefined && config.OriginMtlsConfig
        ? 'Choose a client certificate.'
        : undefined,
  };
}

function validateS3(config: S3OriginConfig | undefined, access: S3Access, origin: Origin) {
  return {
    identity: access === 'identity' && !config?.OriginAccessIdentity ? 'Choose an origin access identity.' : undefined,
    control: access === 'control' && !origin.OriginAccessControlId ? 'Choose an S3 origin access control.' : undefined,
    readTimeout: numberError(config?.OriginReadTimeout, {}),
  };
}

function validateVpc(config: VpcOriginConfig) {
  return {
    id: config.VpcOriginId === undefined ? 'Choose a VPC origin.' : undefined,
    readTimeout: numberError(config.OriginReadTimeout, {}),
    keepaliveTimeout: numberError(config.OriginKeepaliveTimeout, {}),
  };
}

export const SHIELD_REGION_RULE = 'Use 1–32 characters in the form us-east-1.';

export function validateOrigins(draft: OriginsDraft): OriginsErrors {
  const rows: Record<string, OriginErrors> = {};
  for (const { key, origin, kind, access } of draft.rows) {
    const headers = origin.CustomHeaders?.Items ?? [];
    const errors: OriginErrors = {};
    if (origin.Id === undefined) errors.id = 'Enter an origin ID.';
    if (origin.DomainName === undefined) {
      errors.domain = kind === 's3' ? 'Choose an S3 bucket.' : 'Enter an origin domain.';
    }
    const attempts = numberError(origin.ConnectionAttempts, attemptLimits);
    const connection = numberError(origin.ConnectionTimeout, connectionLimits);
    const response = numberError(origin.ResponseCompletionTimeout, {});
    if (attempts) errors.attempts = attempts;
    if (connection) errors.connectionTimeout = connection;
    if (response) errors.responseTimeout = response;
    const shield = origin.OriginShield;
    if (shield && shield.Enabled === undefined) errors.shield = 'Choose whether to enable Origin Shield.';
    if (
      shield?.OriginShieldRegion !== undefined &&
      (shield.OriginShieldRegion.length > 32 || !/^[a-z]{2}-[a-z]+-\d$/.test(shield.OriginShieldRegion))
    ) {
      errors.shieldRegion = SHIELD_REGION_RULE;
    }
    if (headers.length > MAX_HEADERS) errors.headers = 'Use up to 10 custom headers.';
    const headerRows = headers.map(({ HeaderName, HeaderValue }) => ({
      name: HeaderName === undefined ? 'Enter a header name.' : undefined,
      value: HeaderValue === undefined ? 'Enter a header value.' : undefined,
    }));
    if (headerRows.some(({ name, value }) => name || value)) errors.headerRows = headerRows;
    if (origin.CustomOriginConfig) {
      const custom = validateCustom(origin.CustomOriginConfig);
      if (Object.values(custom).some(Boolean)) errors.custom = custom;
    }
    if (kind === 's3') {
      const s3 = validateS3(origin.S3OriginConfig, access, origin);
      if (Object.values(s3).some(Boolean)) errors.s3 = s3;
    }
    if (origin.VpcOriginConfig) {
      const vpc = validateVpc(origin.VpcOriginConfig);
      if (Object.values(vpc).some(Boolean)) errors.vpc = vpc;
    }
    if (Object.keys(errors).length > 0) rows[key] = errors;
  }
  const list = draft.rows.length < 1 || draft.rows.length > MAX_ORIGINS ? 'Use 1 to 100 origins.' : undefined;
  return { list, rows };
}

export function hasOriginErrors(errors: OriginsErrors): boolean {
  return errors.list !== undefined || Object.keys(errors.rows).length > 0;
}
