import type {
  AdditionalAuthenticationProvider,
  CognitoUserPoolConfig,
  GraphqlApi,
  UserPoolConfig,
} from '@aws-sdk/client-appsync';
import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { NameText } from '../../../components/name-text';
import { ApiName, ReadFields } from './read-value';

function Identity({ api }: { api: GraphqlApi }) {
  return (
    <Container header={<Header variant="h2">API details</Header>}>
      <SpaceBetween size="m">
        {!api.name && <KeyValuePairs columns={1} items={[{ label: 'API name', value: <ApiName name={api.name} /> }]} />}
        <ReadFields
          fields={[
            { label: 'ARN', value: api.arn, kind: 'address', copy: true },
            { label: 'API type', value: api.apiType },
            { label: 'Visibility', value: api.visibility },
            { label: 'Owner', value: api.owner, kind: 'name', copy: true },
            { label: 'Owner contact', value: api.ownerContact, kind: 'text' },
          ]}
        />
      </SpaceBetween>
    </Container>
  );
}

function Endpoints({ dns, uris }: Pick<GraphqlApi, 'dns' | 'uris'>) {
  const uriEntries = new Map(Object.entries(uris ?? {}));
  const dnsEntries = new Map(Object.entries(dns ?? {}));
  const returnedKinds = new Set([...uriEntries.keys(), ...dnsEntries.keys()]);
  const primaryKinds = ['GRAPHQL', 'REALTIME'];
  const kinds = [
    ...primaryKinds.filter((kind) => returnedKinds.has(kind)),
    ...[...returnedKinds].filter((kind) => !primaryKinds.includes(kind)).sort(),
  ];
  return (
    <Container header={<Header variant="h2">Endpoints</Header>}>
      {kinds.length === 0 ? (
        <KeyValuePairs
          columns={2}
          minColumnWidth={220}
          items={[
            { label: 'URIs', value: uris === undefined ? '-' : 'None' },
            { label: 'DNS records', value: dns === undefined ? '-' : 'None' },
          ]}
        />
      ) : (
        <SpaceBetween size="m">
          {kinds.map((kind) => (
            <div key={kind}>
              <Box variant="h3">
                <NameText name={kind} none="Empty" />
              </Box>
              <ReadFields
                fields={[
                  { label: `${kind} URI`, value: uriEntries.get(kind), kind: 'address', copy: true },
                  { label: `${kind} DNS`, value: dnsEntries.get(kind), kind: 'address', copy: true },
                ]}
              />
            </div>
          ))}
        </SpaceBetween>
      )}
    </Container>
  );
}

type Provider = Omit<AdditionalAuthenticationProvider, 'userPoolConfig'> & {
  userPoolConfig?: (CognitoUserPoolConfig & Pick<Partial<UserPoolConfig>, 'defaultAction'>) | undefined;
};

function AuthorizationProvider({ provider, primary = false }: { provider: Provider; primary?: boolean }) {
  const { authenticationType, userPoolConfig, openIDConnectConfig, lambdaAuthorizerConfig } = provider;
  return (
    <SpaceBetween size="s">
      <ReadFields fields={[{ label: 'Authentication type', value: authenticationType }]} />
      {userPoolConfig !== undefined && (
        <ReadFields
          fields={[
            { label: 'User pool ID', value: userPoolConfig.userPoolId, kind: 'name', copy: true },
            { label: 'User pool region', value: userPoolConfig.awsRegion },
            ...(primary ? [{ label: 'Default action', value: userPoolConfig.defaultAction }] : []),
            { label: 'App client ID regex', value: userPoolConfig.appIdClientRegex, kind: 'text' },
          ]}
        />
      )}
      {openIDConnectConfig !== undefined && (
        <ReadFields
          fields={[
            { label: 'OpenID Connect issuer', value: openIDConnectConfig.issuer, kind: 'address', copy: true },
            { label: 'Client ID', value: openIDConnectConfig.clientId, kind: 'name', copy: true },
            { label: 'Issued at TTL (ms)', value: openIDConnectConfig.iatTTL },
            { label: 'Authentication TTL (ms)', value: openIDConnectConfig.authTTL },
          ]}
        />
      )}
      {lambdaAuthorizerConfig !== undefined && (
        <ReadFields
          fields={[
            {
              label: 'Lambda authorizer ARN',
              value: lambdaAuthorizerConfig.authorizerUri,
              kind: 'address',
              copy: true,
            },
            {
              label: 'Identity validation expression',
              value: lambdaAuthorizerConfig.identityValidationExpression,
              kind: 'text',
            },
            { label: 'Authorizer result TTL (seconds)', value: lambdaAuthorizerConfig.authorizerResultTtlInSeconds },
          ]}
        />
      )}
    </SpaceBetween>
  );
}

function Authorization({ api }: { api: GraphqlApi }) {
  const providers = api.additionalAuthenticationProviders;
  return (
    <Container header={<Header variant="h2">Authorization</Header>}>
      <SpaceBetween size="m">
        <div>
          <Box variant="h3">Primary authorization</Box>
          <AuthorizationProvider provider={api} primary />
        </div>
        <SpaceBetween size="s">
          <Box variant="h3">Additional authentication providers</Box>
          {providers === undefined ? (
            '-'
          ) : providers.length === 0 ? (
            'None'
          ) : (
            <ol>
              {providers.map((provider, index) => (
                <li key={index}>
                  <AuthorizationProvider provider={provider} />
                </li>
              ))}
            </ol>
          )}
        </SpaceBetween>
      </SpaceBetween>
    </Container>
  );
}

function Settings({ api }: { api: GraphqlApi }) {
  const { logConfig, enhancedMetricsConfig } = api;
  return (
    <Container header={<Header variant="h2">Settings</Header>}>
      <SpaceBetween size="m">
        <ReadFields
          fields={[
            {
              label: 'Merged API execution role ARN',
              value: api.mergedApiExecutionRoleArn,
              kind: 'address',
              copy: true,
            },
            { label: 'X-Ray tracing', value: api.xrayEnabled },
            { label: 'Schema introspection', value: api.introspectionConfig },
            { label: 'Query depth limit', value: api.queryDepthLimit },
            { label: 'Resolver count limit', value: api.resolverCountLimit },
          ]}
        />
        <div>
          <Box variant="h3">Logging</Box>
          <ReadFields
            fields={[
              { label: 'Field log level', value: logConfig?.fieldLogLevel },
              {
                label: 'CloudWatch Logs role ARN',
                value: logConfig?.cloudWatchLogsRoleArn,
                kind: 'address',
                copy: true,
              },
              { label: 'Exclude verbose content', value: logConfig?.excludeVerboseContent },
            ]}
          />
        </div>
        <div>
          <Box variant="h3">Enhanced metrics</Box>
          <ReadFields
            fields={[
              { label: 'Resolver metrics', value: enhancedMetricsConfig?.resolverLevelMetricsBehavior },
              { label: 'Data source metrics', value: enhancedMetricsConfig?.dataSourceLevelMetricsBehavior },
              { label: 'Operation metrics', value: enhancedMetricsConfig?.operationLevelMetricsConfig },
            ]}
          />
        </div>
      </SpaceBetween>
    </Container>
  );
}

export function GraphqlApiDetails({ api }: { api: GraphqlApi }) {
  return (
    <SpaceBetween size="l">
      <Identity api={api} />
      <Endpoints dns={api.dns} uris={api.uris} />
      <Authorization api={api} />
      <Settings api={api} />
    </SpaceBetween>
  );
}
