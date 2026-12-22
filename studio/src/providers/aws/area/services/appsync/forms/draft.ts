import type {
  AdditionalAuthenticationProvider,
  CreateGraphqlApiRequest,
  DefaultAction,
  EnhancedMetricsConfig,
  GraphqlApi,
  LogConfig,
  UpdateGraphqlApiRequest,
} from '@aws-sdk/client-appsync';

import type { TagRow } from '../../../lib/tag-rows';
import { providerFields, type ProviderMode } from './fields-api';

export interface ProviderDraft {
  authenticationType?: ProviderMode | undefined;
  userPoolId?: string | undefined;
  awsRegion?: string | undefined;
  defaultAction?: DefaultAction | undefined;
  appIdClientRegex?: string | undefined;
  issuer?: string | undefined;
  clientId?: string | undefined;
  iatTTL?: string | undefined;
  authTTL?: string | undefined;
  authorizerUri?: string | undefined;
  identityValidationExpression?: string | undefined;
  authorizerResultTtlInSeconds?: string | undefined;
}

export interface ProviderRow {
  id: number;
  fields: ProviderDraft;
}

export interface AppSyncDraft {
  name: string;
  apiType?: GraphqlApi['apiType'];
  visibility?: GraphqlApi['visibility'];
  ownerContact?: string | undefined;
  primary: ProviderDraft;
  additional: ProviderRow[];
  mergedApiExecutionRoleArn?: string | undefined;
  xrayEnabled?: boolean | undefined;
  introspectionConfig?: GraphqlApi['introspectionConfig'];
  queryDepthLimit?: string | undefined;
  resolverCountLimit?: string | undefined;
  logConfig?: Partial<LogConfig> | undefined;
  enhancedMetricsConfig?: Partial<EnhancedMetricsConfig> | undefined;
  tags: TagRow[];
}

export function createDraft(): AppSyncDraft {
  return { name: '', primary: { authenticationType: 'API_KEY' }, additional: [], tags: [] };
}

function numericText(value: number | null | undefined): string | undefined {
  return value == null ? undefined : String(value);
}

function readProvider(
  provider: GraphqlApi | AdditionalAuthenticationProvider,
  defaultAction?: DefaultAction,
): ProviderDraft {
  const { authenticationType, userPoolConfig, openIDConnectConfig, lambdaAuthorizerConfig } = providerFields(provider);
  return {
    authenticationType,
    userPoolId: userPoolConfig?.userPoolId ?? undefined,
    awsRegion: userPoolConfig?.awsRegion ?? undefined,
    defaultAction: userPoolConfig === undefined ? undefined : defaultAction,
    appIdClientRegex: userPoolConfig?.appIdClientRegex ?? undefined,
    issuer: openIDConnectConfig?.issuer ?? undefined,
    clientId: openIDConnectConfig?.clientId ?? undefined,
    iatTTL: numericText(openIDConnectConfig?.iatTTL),
    authTTL: numericText(openIDConnectConfig?.authTTL),
    authorizerUri: lambdaAuthorizerConfig?.authorizerUri ?? undefined,
    identityValidationExpression: lambdaAuthorizerConfig?.identityValidationExpression ?? undefined,
    authorizerResultTtlInSeconds: numericText(lambdaAuthorizerConfig?.authorizerResultTtlInSeconds),
  };
}

export function editDraft(api: GraphqlApi): AppSyncDraft {
  return {
    name: api.name ?? '',
    apiType: api.apiType ?? undefined,
    visibility: api.visibility ?? undefined,
    ownerContact: api.ownerContact ?? undefined,
    primary: readProvider(api, api.userPoolConfig?.defaultAction ?? undefined),
    additional: (api.additionalAuthenticationProviders ?? []).map((provider, id) => ({
      id,
      fields: readProvider(provider),
    })),
    mergedApiExecutionRoleArn: api.mergedApiExecutionRoleArn ?? undefined,
    xrayEnabled: api.xrayEnabled ?? undefined,
    introspectionConfig: api.introspectionConfig ?? undefined,
    queryDepthLimit: numericText(api.queryDepthLimit),
    resolverCountLimit: numericText(api.resolverCountLimit),
    logConfig: api.logConfig
      ? {
          fieldLogLevel: api.logConfig.fieldLogLevel ?? undefined,
          cloudWatchLogsRoleArn: api.logConfig.cloudWatchLogsRoleArn ?? undefined,
          excludeVerboseContent: api.logConfig.excludeVerboseContent ?? undefined,
        }
      : undefined,
    enhancedMetricsConfig: api.enhancedMetricsConfig
      ? {
          resolverLevelMetricsBehavior: api.enhancedMetricsConfig.resolverLevelMetricsBehavior ?? undefined,
          dataSourceLevelMetricsBehavior: api.enhancedMetricsConfig.dataSourceLevelMetricsBehavior ?? undefined,
          operationLevelMetricsConfig: api.enhancedMetricsConfig.operationLevelMetricsConfig ?? undefined,
        }
      : undefined,
    tags: [],
  };
}

export function changeProviderMode(mode: ProviderMode, starting: ProviderDraft | undefined): ProviderDraft {
  return starting?.authenticationType === mode ? starting : { authenticationType: mode };
}

export function optionalText(value: string, starting: string | undefined): string | undefined {
  return value === '' && starting !== '' ? undefined : value;
}

function supplied<T extends object>(members: T): Partial<T> {
  return Object.fromEntries(Object.entries(members).filter(([, value]) => value !== undefined)) as Partial<T>;
}

function numberValue(text: string | undefined): number | undefined {
  return text === undefined ? undefined : Number(text);
}

function providerInput(draft: ProviderDraft): AdditionalAuthenticationProvider {
  const { authenticationType } = draft;
  if (authenticationType === undefined) return {};
  switch (authenticationType) {
    case 'AMAZON_COGNITO_USER_POOLS':
      return {
        authenticationType,
        userPoolConfig: {
          userPoolId: draft.userPoolId,
          awsRegion: draft.awsRegion,
          ...supplied({ appIdClientRegex: draft.appIdClientRegex }),
        },
      };
    case 'OPENID_CONNECT':
      return {
        authenticationType,
        openIDConnectConfig: {
          issuer: draft.issuer,
          ...supplied({
            clientId: draft.clientId,
            iatTTL: numberValue(draft.iatTTL),
            authTTL: numberValue(draft.authTTL),
          }),
        },
      };
    case 'AWS_LAMBDA':
      return {
        authenticationType,
        lambdaAuthorizerConfig: {
          authorizerUri: draft.authorizerUri,
          ...supplied({
            identityValidationExpression: draft.identityValidationExpression,
            authorizerResultTtlInSeconds: numberValue(draft.authorizerResultTtlInSeconds),
          }),
        },
      };
    default:
      return { authenticationType };
  }
}

function commonInput(draft: AppSyncDraft): Omit<UpdateGraphqlApiRequest, 'apiId'> {
  const { authenticationType, userPoolConfig, ...provider } = providerInput(draft.primary);
  const { additional, logConfig, enhancedMetricsConfig } = draft;
  return {
    name: draft.name,
    authenticationType,
    ...provider,
    ...(userPoolConfig === undefined
      ? {}
      : { userPoolConfig: { ...userPoolConfig, defaultAction: draft.primary.defaultAction } }),
    ...supplied({
      ownerContact: draft.ownerContact,
      mergedApiExecutionRoleArn: draft.mergedApiExecutionRoleArn,
      xrayEnabled: draft.xrayEnabled,
      introspectionConfig: draft.introspectionConfig,
      queryDepthLimit: numberValue(draft.queryDepthLimit),
      resolverCountLimit: numberValue(draft.resolverCountLimit),
      additionalAuthenticationProviders:
        additional.length === 0 ? undefined : additional.map(({ fields }) => providerInput(fields)),
      logConfig:
        logConfig === undefined
          ? undefined
          : {
              fieldLogLevel: logConfig.fieldLogLevel,
              cloudWatchLogsRoleArn: logConfig.cloudWatchLogsRoleArn,
              ...supplied({ excludeVerboseContent: logConfig.excludeVerboseContent }),
            },
      enhancedMetricsConfig:
        enhancedMetricsConfig === undefined
          ? undefined
          : {
              resolverLevelMetricsBehavior: enhancedMetricsConfig.resolverLevelMetricsBehavior,
              dataSourceLevelMetricsBehavior: enhancedMetricsConfig.dataSourceLevelMetricsBehavior,
              operationLevelMetricsConfig: enhancedMetricsConfig.operationLevelMetricsConfig,
            },
    }),
  };
}

/** Project a validated create draft to the writable members. */
export function createGraphqlApiInput(draft: AppSyncDraft): CreateGraphqlApiRequest {
  return {
    ...commonInput(draft),
    ...supplied({
      apiType: draft.apiType,
      visibility: draft.visibility,
      tags: draft.tags.length === 0 ? undefined : Object.fromEntries(draft.tags.map(({ key, value }) => [key, value])),
    }),
  };
}

/** UpdateGraphqlApi replaces the writable settings, including values retained from GetGraphqlApi. */
export function updateGraphqlApiInput(apiId: string, draft: AppSyncDraft): UpdateGraphqlApiRequest {
  return { apiId, ...commonInput(draft) };
}

function comparableDraft(draft: AppSyncDraft) {
  return { ...draft, additional: draft.additional.map(({ fields }) => fields) };
}

export function draftChanged(draft: AppSyncDraft, initial: AppSyncDraft): boolean {
  const stableKeys = (_key: string, value: unknown) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)));
  };
  return JSON.stringify(comparableDraft(draft), stableKeys) !== JSON.stringify(comparableDraft(initial), stableKeys);
}
