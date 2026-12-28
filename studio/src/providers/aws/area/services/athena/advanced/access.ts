import type {
  AuthenticationType,
  IdentityCenterConfiguration,
  QueryResultsS3AccessGrantsConfiguration,
} from '@aws-sdk/client-athena';

import type { FixedOption } from '../results/settings';
import { orNothing, replacement } from './collections';

// Identity Center, on a create alone, and S3 access grants.

export interface IdentityDraft {
  enabled: boolean | undefined;
  instance: string | undefined;
}

export const identityDraft = (): IdentityDraft => ({ enabled: undefined, instance: undefined });

export function identityConfiguration({ enabled, instance }: IdentityDraft): IdentityCenterConfiguration | undefined {
  return orNothing({
    ...(enabled !== undefined && { EnableIdentityCenter: enabled }),
    ...(instance !== undefined && { IdentityCenterInstanceArn: instance }),
  });
}

export const AUTHENTICATION_TYPES: readonly FixedOption<AuthenticationType>[] = [
  { value: 'DIRECTORY_IDENTITY', description: 'Send directory identity authentication for access grants.' },
];

/** `enabled` is the block itself: without it the other two are not sent. */
export interface GrantsDraft {
  enabled: boolean | undefined;
  authentication: AuthenticationType | undefined;
  userPrefix: boolean | undefined;
}

export const grantsDraft = (saved?: QueryResultsS3AccessGrantsConfiguration): GrantsDraft => ({
  enabled: saved?.EnableS3AccessGrants,
  authentication: saved?.AuthenticationType,
  userPrefix: saved?.CreateUserLevelPrefix,
});

export interface GrantsErrors {
  authentication?: string;
}

/** The emulator takes the switch only with its authentication type, also to turn it off. */
export function grantsErrors({ enabled, authentication }: GrantsDraft): GrantsErrors {
  return enabled !== undefined && authentication === undefined
    ? { authentication: 'Choose an authentication type.' }
    : {};
}

export function grantsConfiguration(draft: GrantsDraft): QueryResultsS3AccessGrantsConfiguration | undefined {
  const { enabled, authentication, userPrefix } = draft;
  if (enabled === undefined) return undefined;
  return {
    EnableS3AccessGrants: enabled,
    AuthenticationType: authentication,
    ...(userPrefix !== undefined && { CreateUserLevelPrefix: userPrefix }),
  };
}

export function grantsUpdates(
  draft: GrantsDraft,
  saved?: QueryResultsS3AccessGrantsConfiguration,
): QueryResultsS3AccessGrantsConfiguration | undefined {
  const grants = grantsConfiguration(draft);
  return grants && replacement(grants, grantsConfiguration(grantsDraft(saved)));
}
