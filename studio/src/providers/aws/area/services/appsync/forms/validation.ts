import { checkTagRows } from '../../../lib/tag-rows';
import type { AppSyncDraft, ProviderDraft } from './draft';

export const DEPTH = 'Enter a depth from 0 to 75.';
export const RESOLVERS = 'Enter a resolver count from 0 to 10000.';
export const LAMBDA_TTL = 'Enter 0 to 3600 seconds.';
export const OPENID_TTL = 'Enter an integer in milliseconds.';
export const TAG_LIMIT = 50;

export const DUPLICATE_MODE = 'Use API key and IAM authorization at most once each.';

export function providerPath(id: number) {
  return `additional.${id}`;
}

function integerError(text: string | undefined, max?: number, range?: string): string | undefined {
  if (text === undefined) return undefined;
  const value = Number(text);
  if (!/^[+-]?\d+$/.test(text) || !Number.isInteger(value)) return 'Enter an integer.';
  return max !== undefined && (value < 0 || value > max) ? range : undefined;
}

export function validateDraft(draft: AppSyncDraft, initial: AppSyncDraft, mode: 'create' | 'edit') {
  const fields: Record<string, string> = {};
  const add = (field: string, message: string | undefined) => {
    if (message !== undefined) fields[field] = message;
  };
  const required = (field: string, value: string | undefined, message: string) => {
    if (value === undefined || value === '') add(field, message);
  };

  const used = new Set<string>();
  const provider = (path: string, value: ProviderDraft, primary: boolean, keptEmpty = false) => {
    const type = value.authenticationType;
    if (!keptEmpty) required(`${path}.authenticationType`, type, 'Choose authentication mode.');
    if (type === 'API_KEY' || type === 'AWS_IAM') {
      if (used.has(type)) add(`${path}.authenticationType`, DUPLICATE_MODE);
      used.add(type);
    }
    switch (type) {
      case 'AMAZON_COGNITO_USER_POOLS':
        required(`${path}.userPoolId`, value.userPoolId, 'Choose user pool.');
        if (value.userPoolId) required(`${path}.userPoolId`, value.awsRegion, 'Choose a user pool with a region.');
        if (primary) required(`${path}.defaultAction`, value.defaultAction, 'Choose default action.');
        break;
      case 'OPENID_CONNECT':
        required(`${path}.issuer`, value.issuer, 'Enter issuer.');
        add(`${path}.iatTTL`, integerError(value.iatTTL));
        add(`${path}.authTTL`, integerError(value.authTTL));
        break;
      case 'AWS_LAMBDA':
        required(`${path}.authorizerUri`, value.authorizerUri, 'Choose Lambda authorizer.');
        add(`${path}.authorizerResultTtlInSeconds`, integerError(value.authorizerResultTtlInSeconds, 3600, LAMBDA_TTL));
        break;
    }
  };

  if (mode === 'create' || initial.name !== '') required('name', draft.name, 'Enter name.');
  provider('primary', draft.primary, true);
  const emptyRows = new Set(
    initial.additional.filter(({ fields: value }) => value.authenticationType === undefined).map(({ id }) => id),
  );
  for (const { id, fields: value } of draft.additional) provider(providerPath(id), value, false, emptyRows.has(id));
  add('queryDepthLimit', integerError(draft.queryDepthLimit, 75, DEPTH));
  add('resolverCountLimit', integerError(draft.resolverCountLimit, 10000, RESOLVERS));

  if (draft.logConfig) {
    required('fieldLogLevel', draft.logConfig.fieldLogLevel, 'Choose field log level.');
    required('cloudWatchLogsRoleArn', draft.logConfig.cloudWatchLogsRoleArn, 'Choose CloudWatch Logs role.');
  }
  if (draft.enhancedMetricsConfig) {
    required(
      'resolverLevelMetricsBehavior',
      draft.enhancedMetricsConfig.resolverLevelMetricsBehavior,
      'Choose resolver metrics.',
    );
    required(
      'dataSourceLevelMetricsBehavior',
      draft.enhancedMetricsConfig.dataSourceLevelMetricsBehavior,
      'Choose data source metrics.',
    );
    required(
      'operationLevelMetricsConfig',
      draft.enhancedMetricsConfig.operationLevelMetricsConfig,
      'Choose operation metrics.',
    );
  }

  const tags = checkTagRows(mode === 'create' ? draft.tags : [], undefined, {
    awsPrefix: true,
    blankRows: true,
    lengths: true,
  });
  const firstInvalid =
    Object.keys(fields)[0] ??
    (tags.firstInvalid === undefined
      ? undefined
      : `tags.${tags.firstInvalid}.${tags.errors[tags.firstInvalid] === undefined ? 'value' : 'key'}`);
  return { fields, tags, firstInvalid };
}

export type DraftValidation = ReturnType<typeof validateDraft>;
