import {
  CreatePullThroughCacheRuleCommand,
  DeletePullThroughCacheRuleCommand,
  DescribePullThroughCacheRulesCommand,
  UpdatePullThroughCacheRuleCommand,
  ValidatePullThroughCacheRuleCommand,
  type CreatePullThroughCacheRuleCommandInput,
  type PullThroughCacheRule,
  type UpdatePullThroughCacheRuleCommandInput,
} from '@aws-sdk/client-ecr';

import { RequestError, type RequestFailure } from '../../../../../lib/aws/request';
import type { TokenPage } from '../../components/use-token-listing';
import { sendEcr } from './client';

export const RULES_PAGE_SIZE = 25;
export const DESCRIBE_RULES = 'DescribePullThroughCacheRules';
export const CREATE_RULE = 'CreatePullThroughCacheRule';
export const UPDATE_RULE = 'UpdatePullThroughCacheRule';
export const VALIDATE_RULE = 'ValidatePullThroughCacheRule';
export const DELETE_RULE = 'DeletePullThroughCacheRule';

const RULE_NOT_FOUND = 'PullThroughCacheRuleNotFoundException';
const SECRET_NOT_FOUND = 'SecretNotFoundException';

type RuleNotFound = { kind: 'not-found' };
type ServiceFailure = Extract<RequestFailure, { kind: 'other' }>;

export type RuleRead = { kind: 'found'; rule: PullThroughCacheRule } | RuleNotFound;
export type CreateRuleInput = Omit<CreatePullThroughCacheRuleCommandInput, 'registryId'>;
export type UpdateRuleInput = Omit<UpdatePullThroughCacheRuleCommandInput, 'registryId'>;
export type RuleUpdate = { kind: 'updated' } | { kind: 'credential-not-found'; failure: ServiceFailure } | RuleNotFound;
export type RuleDelete = { kind: 'deleted' } | RuleNotFound;
type InvalidRule = { kind: 'invalid'; failureCode?: string; failureReason?: string; failureText?: string };
export type RuleValidation = { kind: 'valid' } | InvalidRule | { kind: 'no-result' } | RuleNotFound;

function serviceFailure(error: unknown, signal: AbortSignal): ServiceFailure | undefined {
  if (
    !signal.aborted &&
    error instanceof RequestError &&
    error.failure.kind === 'other' &&
    error.failure.sessionRefused !== true
  ) {
    return error.failure;
  }
  return undefined;
}

function missingRule(error: unknown, signal: AbortSignal): RuleNotFound {
  if (serviceFailure(error, signal)?.code === RULE_NOT_FOUND) return { kind: 'not-found' };
  throw error;
}

export async function listRules(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<PullThroughCacheRule>> {
  const output = await sendEcr(
    endpoint,
    DESCRIBE_RULES,
    (client, abortSignal) =>
      client.send(
        new DescribePullThroughCacheRulesCommand({
          maxResults: RULES_PAGE_SIZE,
          ...(token === undefined ? {} : { nextToken: token }),
        }),
        { abortSignal },
      ),
    signal,
  );
  return {
    items: output.pullThroughCacheRules ?? [],
    ...(output.nextToken === undefined ? {} : { next: output.nextToken }),
  };
}

export async function readRule(endpoint: string, prefix: string, signal: AbortSignal): Promise<RuleRead> {
  try {
    const output = await sendEcr(
      endpoint,
      DESCRIBE_RULES,
      (client, abortSignal) =>
        client.send(new DescribePullThroughCacheRulesCommand({ ecrRepositoryPrefixes: [prefix] }), { abortSignal }),
      signal,
    );
    const rule = output.pullThroughCacheRules?.find((item) => item.ecrRepositoryPrefix === prefix);
    return rule === undefined ? { kind: 'not-found' } : { kind: 'found', rule };
  } catch (error) {
    return missingRule(error, signal);
  }
}

export function createRule(endpoint: string, input: CreateRuleInput, signal: AbortSignal) {
  const {
    ecrRepositoryPrefix,
    upstreamRegistryUrl,
    upstreamRegistry,
    upstreamRepositoryPrefix,
    credentialArn,
    customRoleArn,
  } = input;
  return sendEcr(
    endpoint,
    CREATE_RULE,
    (client, abortSignal) =>
      client.send(
        new CreatePullThroughCacheRuleCommand({
          ecrRepositoryPrefix,
          upstreamRegistryUrl,
          ...(upstreamRegistry === undefined ? {} : { upstreamRegistry }),
          ...(upstreamRepositoryPrefix === undefined ? {} : { upstreamRepositoryPrefix }),
          ...(credentialArn === undefined ? {} : { credentialArn }),
          ...(customRoleArn === undefined ? {} : { customRoleArn }),
        }),
        { abortSignal },
      ),
    signal,
  );
}

export async function updateRule(endpoint: string, input: UpdateRuleInput, signal: AbortSignal): Promise<RuleUpdate> {
  const { ecrRepositoryPrefix, credentialArn, customRoleArn } = input;
  try {
    await sendEcr(
      endpoint,
      UPDATE_RULE,
      (client, abortSignal) =>
        client.send(
          new UpdatePullThroughCacheRuleCommand({
            ecrRepositoryPrefix,
            ...(credentialArn === undefined ? {} : { credentialArn }),
            ...(customRoleArn === undefined ? {} : { customRoleArn }),
          }),
          { abortSignal },
        ),
      signal,
    );
    return { kind: 'updated' };
  } catch (error) {
    const failure = serviceFailure(error, signal);
    if (failure?.code === SECRET_NOT_FOUND) return { kind: 'credential-not-found', failure };
    return missingRule(error, signal);
  }
}

export async function deleteRule(endpoint: string, prefix: string, signal: AbortSignal): Promise<RuleDelete> {
  try {
    await sendEcr(
      endpoint,
      DELETE_RULE,
      (client, abortSignal) =>
        client.send(new DeletePullThroughCacheRuleCommand({ ecrRepositoryPrefix: prefix }), { abortSignal }),
      signal,
    );
    return { kind: 'deleted' };
  } catch (error) {
    return missingRule(error, signal);
  }
}

function invalidRule(failure: string | undefined): InvalidRule {
  if (failure === undefined || failure === '') return { kind: 'invalid' };
  try {
    const details: unknown = JSON.parse(failure);
    if (typeof details === 'object' && details !== null) {
      const { failureCode, failureReason } = details as Record<string, unknown>;
      if (typeof failureCode === 'string' || typeof failureReason === 'string') {
        return {
          kind: 'invalid',
          ...(typeof failureCode === 'string' ? { failureCode } : {}),
          ...(typeof failureReason === 'string' ? { failureReason } : {}),
        };
      }
    }
  } catch {
    // The emulator may return literal text in place of JSON.
  }
  return { kind: 'invalid', failureText: failure };
}

export async function validateRule(endpoint: string, prefix: string, signal: AbortSignal): Promise<RuleValidation> {
  try {
    const output = await sendEcr(
      endpoint,
      VALIDATE_RULE,
      (client, abortSignal) =>
        client.send(new ValidatePullThroughCacheRuleCommand({ ecrRepositoryPrefix: prefix }), { abortSignal }),
      signal,
    );
    if (output.isValid === true) return { kind: 'valid' };
    if (output.isValid === false) return invalidRule(output.failure);
    return { kind: 'no-result' };
  } catch (error) {
    return missingRule(error, signal);
  }
}
