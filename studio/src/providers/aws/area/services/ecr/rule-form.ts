import type { PullThroughCacheRule, UpstreamRegistry } from '@aws-sdk/client-ecr';

import type { RoleChoice } from '../../components/role-choices';
import type { RuleSecretChoice } from './rule-choices';
import type { CreateRuleInput, UpdateRuleInput } from './rules-api';

export interface RuleAuthentication {
  credential: RuleSecretChoice | undefined;
  role: RoleChoice | undefined;
}

export interface RuleForm extends RuleAuthentication {
  prefix: string;
  host: string;
  registry: UpstreamRegistry | undefined;
  upstreamPrefix: string;
}

export const PREFIX_RULE =
  '2–30 characters. Use lowercase letters and digits separated by dots, one or two underscores, hyphens or slashes. ' +
  'Start and end each path segment with a letter or digit. A final slash is allowed. You can also enter ROOT.';

const PART = String.raw`[a-z0-9]+(?:(?:\.|_{1,2}|-+)[a-z0-9]+)*`;
const PREFIX = new RegExp(`^(?:ROOT|${PART}(?:/${PART})*/?)$`);

function prefixError(value: string): string | undefined {
  if (value.length < 2 || value.length > 30) return 'Use 2–30 characters.';
  if (!PREFIX.test(value)) {
    return 'Use lowercase path segments that start and end with a letter or digit, or enter ROOT.';
  }
  return undefined;
}

export function checkRuleForm({ prefix, host, upstreamPrefix }: RuleForm) {
  return {
    prefix: prefix === '' ? 'Enter an ECR repository prefix.' : prefixError(prefix),
    host: host.trim() === '' ? 'Enter an upstream registry URL.' : undefined,
    upstreamPrefix: upstreamPrefix === '' ? undefined : prefixError(upstreamPrefix),
  };
}

export const INITIAL_RULE_FORM: RuleForm = {
  prefix: '',
  host: '',
  registry: undefined,
  upstreamPrefix: '',
  credential: undefined,
  role: undefined,
};

export function ruleFormDiffers(form: RuleForm): boolean {
  return (
    form.prefix !== '' ||
    form.host !== '' ||
    form.registry !== undefined ||
    form.upstreamPrefix !== '' ||
    form.credential !== undefined ||
    form.role !== undefined
  );
}

export function createRuleInput(form: RuleForm): CreateRuleInput {
  return {
    ecrRepositoryPrefix: form.prefix,
    upstreamRegistryUrl: form.host,
    ...(form.registry === undefined ? {} : { upstreamRegistry: form.registry }),
    ...(form.upstreamPrefix === '' ? {} : { upstreamRepositoryPrefix: form.upstreamPrefix }),
    ...(form.credential === undefined ? {} : { credentialArn: form.credential.arn }),
    ...(form.role === undefined ? {} : { customRoleArn: form.role.arn }),
  };
}

export type StoredAuthentication = Pick<PullThroughCacheRule, 'credentialArn' | 'customRoleArn'>;

const SECRET_ARN = /^arn:[^:]+:secretsmanager:[^:]+:[^:]+:secret:(.+)$/;
const ROLE_ARN = /^arn:[^:]+:iam::[^:]+:role\/(?:.*\/)?([^/]+)$/;

export function startingRuleAuthentication({ credentialArn, customRoleArn }: StoredAuthentication): RuleAuthentication {
  const secretResource = credentialArn?.match(SECRET_ARN)?.[1];
  // Secrets Manager appends six characters to the name in the ARN.
  const secretName = secretResource?.replace(/-[A-Za-z0-9]{6}$/, '');
  const roleName = customRoleArn?.match(ROLE_ARN)?.[1];
  return {
    credential:
      credentialArn === undefined ? undefined : { name: secretName || 'Stored credential', arn: credentialArn },
    role:
      customRoleArn === undefined || customRoleArn === ''
        ? undefined
        : { name: roleName ?? 'Stored role', arn: customRoleArn },
  };
}

export function updateRuleInput(
  prefix: string,
  start: StoredAuthentication,
  { credential, role }: RuleAuthentication,
): UpdateRuleInput | undefined {
  const credentialArn = credential?.arn;
  const customRoleArn = role?.arn ?? (start.customRoleArn === undefined ? undefined : '');
  const changesCredential = credentialArn !== undefined && credentialArn !== start.credentialArn;
  const changesRole = customRoleArn !== start.customRoleArn;
  if (!changesCredential && !changesRole) return undefined;
  return {
    ecrRepositoryPrefix: prefix,
    ...(changesCredential ? { credentialArn } : {}),
    ...(changesRole ? { customRoleArn } : {}),
  };
}
