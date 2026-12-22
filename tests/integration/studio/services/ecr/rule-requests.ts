import type {
  CreatePullThroughCacheRuleCommandInput,
  CreatePullThroughCacheRuleCommandOutput,
  PullThroughCacheRule,
  UpdatePullThroughCacheRuleCommandInput,
} from '@aws-sdk/client-ecr';
import type { StudioCode } from '../../support/request-check';
import type { Page } from './ecr-requests';

type Call<I, O> = (endpoint: string, input: I, signal: AbortSignal) => Promise<O>;
type Result = { kind: string };

const source = 'providers/aws/area/services/ecr';
export function rulesApi(studio: StudioCode) {
  return studio.load<{
    listRules: Call<string | undefined, Page<PullThroughCacheRule>>;
    readRule: Call<string, Result & { rule?: PullThroughCacheRule }>;
    createRule: Call<CreatePullThroughCacheRuleCommandInput, CreatePullThroughCacheRuleCommandOutput>;
    updateRule: Call<UpdatePullThroughCacheRuleCommandInput, Result>;
    validateRule: Call<string, Result>;
    deleteRule: Call<string, Result>;
  }>(source + '/rules-api.ts');
}

export function choicesApi(studio: StudioCode) {
  return studio.load<{
    readRuleSecretPage: Call<string | undefined, Page<{ name: string; arn: string }>>;
  }>(source + '/rule-choices.ts');
}
