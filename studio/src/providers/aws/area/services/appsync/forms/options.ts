import {
  AuthenticationType,
  DataSourceLevelMetricsBehavior,
  DefaultAction,
  FieldLogLevel,
  GraphQLApiIntrospectionConfig,
  GraphQLApiType,
  GraphQLApiVisibility,
  OperationLevelMetricsConfig,
  ResolverLevelMetricsBehavior,
} from '@aws-sdk/client-appsync';

export interface FixedOption<T> {
  value: T;
  label: string;
  description: string;
}

export const OMIT_EMPTY_SETTINGS = 'Optional settings you leave blank are omitted.';

export function notSetOption(defaultValue?: string): FixedOption<''> {
  return {
    value: '',
    label: defaultValue === undefined ? 'Not set' : `Not set (default: ${defaultValue})`,
    description: 'Leave this setting out of the request.',
  };
}

function options<T extends string>(descriptions: Record<T, string>): FixedOption<T>[] {
  return (Object.keys(descriptions) as T[]).map((value) => ({ value, label: value, description: descriptions[value] }));
}

export const API_TYPES = options({
  [GraphQLApiType.GRAPHQL]: 'Create a standalone GraphQL API.',
  [GraphQLApiType.MERGED]: 'Create an API for combining source APIs.',
});

export const VISIBILITIES = options({
  [GraphQLApiVisibility.GLOBAL]: 'Store global visibility.',
  [GraphQLApiVisibility.PRIVATE]: 'Store private visibility.',
});

export const MODES = options({
  [AuthenticationType.API_KEY]: 'Use API key authorization. Creating the API does not create a key.',
  [AuthenticationType.AWS_IAM]: 'Use IAM authorization.',
  [AuthenticationType.AMAZON_COGNITO_USER_POOLS]: 'Choose a Cognito user pool.',
  [AuthenticationType.OPENID_CONNECT]: 'Provide an OpenID Connect issuer.',
  [AuthenticationType.AWS_LAMBDA]: 'Choose a Lambda authorizer.',
});

export const POOL_ACTIONS = options({
  [DefaultAction.ALLOW]: 'Set the default action to allow.',
  [DefaultAction.DENY]: 'Set the default action to deny.',
});

export const LOG_LEVELS = options(
  Object.fromEntries(
    ['NONE', 'ERROR', 'ALL', 'INFO', 'DEBUG'].map((level) => [level, `Set the field log level to ${level}.`]),
  ) as Record<FieldLogLevel, string>,
);

export const INTROSPECTION = options({
  [GraphQLApiIntrospectionConfig.ENABLED]: 'Enable schema introspection.',
  [GraphQLApiIntrospectionConfig.DISABLED]: 'Disable schema introspection.',
});

export const RESOLVER_METRICS = options({
  [ResolverLevelMetricsBehavior.FULL_REQUEST_RESOLVER_METRICS]: 'Set metrics for the full request.',
  [ResolverLevelMetricsBehavior.PER_RESOLVER_METRICS]: 'Set metrics per resolver.',
});

export const DATA_SOURCE_METRICS = options({
  [DataSourceLevelMetricsBehavior.FULL_REQUEST_DATA_SOURCE_METRICS]: 'Set metrics for the full request.',
  [DataSourceLevelMetricsBehavior.PER_DATA_SOURCE_METRICS]: 'Set metrics per data source.',
});

export const OPERATION_METRICS = options({
  [OperationLevelMetricsConfig.ENABLED]: 'Enable operation metrics.',
  [OperationLevelMetricsConfig.DISABLED]: 'Disable operation metrics.',
});

export const XRAY = options({
  true: 'Enable X-Ray tracing.',
  false: 'Disable X-Ray tracing.',
});

export const EXCLUDE_VERBOSE = options({
  true: 'Exclude verbose content.',
  false: 'Include verbose content.',
});
