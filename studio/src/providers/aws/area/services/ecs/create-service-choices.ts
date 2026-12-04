import type { ChoiceSource } from '../../components/use-paged-choices';
import type { TokenPage } from '../../components/use-token-listing';
import {
  describeRevision,
  listRevisionChoices,
  revisionChoices,
  withRevisionDescription,
  type RevisionChoice,
} from './definition-choices';

/** Skip raw pages with no eligible revisions, keeping the emulator's order and continuation. */
export async function listFargateRevisions(
  endpoint: string,
  family: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<RevisionChoice>> {
  return readFargateRevisions(endpoint, family, token, signal, false);
}

async function readFargateRevisions(
  endpoint: string,
  family: string,
  token: string | undefined,
  signal: AbortSignal,
  describeOptions: boolean,
): Promise<TokenPage<RevisionChoice>> {
  let next = token;
  while (true) {
    const page = await listRevisionChoices(endpoint, family, next, signal);
    const items: RevisionChoice[] = [];
    for (const revision of page.items) {
      let taskDefinition;
      try {
        taskDefinition = await describeRevision(endpoint, revision, signal);
      } catch (error) {
        signal.throwIfAborted();
        if (!describeOptions) throw error;
        items.push(revision);
        continue;
      }
      if (
        taskDefinition?.status === 'ACTIVE' &&
        taskDefinition.networkMode === 'awsvpc' &&
        taskDefinition.compatibilities?.includes('FARGATE')
      ) {
        items.push(describeOptions ? withRevisionDescription(revision, taskDefinition) : revision);
      }
    }
    if (items.length > 0 || page.next === undefined) {
      return { ...page, items };
    }
    next = page.next;
  }
}

export function fargateRevisionChoices(
  endpoint: string | undefined,
  family: string | undefined,
): ChoiceSource<RevisionChoice> {
  const source = revisionChoices(endpoint, family);
  return {
    ...source,
    key: [...source.key, 'fargate'],
    read: (at, _text, token, signal) => readFargateRevisions(at, family ?? '', token, signal, true),
  };
}
