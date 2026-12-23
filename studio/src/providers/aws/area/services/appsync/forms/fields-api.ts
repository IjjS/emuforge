import type { AdditionalAuthenticationProvider, AuthenticationType, GraphqlApi } from '@aws-sdk/client-appsync';

type Provider =
  | Pick<GraphqlApi, 'authenticationType' | 'userPoolConfig' | 'openIDConnectConfig' | 'lambdaAuthorizerConfig'>
  | AdditionalAuthenticationProvider;

/** The configuration associated with the mode reported by AppSync. */
export function providerFields(provider: Provider) {
  const authenticationType = provider.authenticationType ?? undefined;
  const pool = authenticationType === 'AMAZON_COGNITO_USER_POOLS' ? provider.userPoolConfig : undefined;
  return {
    authenticationType,
    userPoolConfig: pool ?? undefined,
    openIDConnectConfig:
      authenticationType === 'OPENID_CONNECT' ? (provider.openIDConnectConfig ?? undefined) : undefined,
    lambdaAuthorizerConfig:
      authenticationType === 'AWS_LAMBDA' ? (provider.lambdaAuthorizerConfig ?? undefined) : undefined,
  };
}

export function poolRegion(id: string): string | undefined {
  const separator = id.indexOf('_');
  return separator > 0 ? id.slice(0, separator) : undefined;
}

export type ProviderMode = AuthenticationType;
