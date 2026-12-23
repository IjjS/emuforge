import { RequestError, UNREADABLE_ANSWER } from '../../../../../../lib/aws/request';
import type { ChoiceOption, ChoiceSource } from '../../../components/use-paged-choices';
import type { TokenPage } from '../../../components/use-token-listing';

export const PAGE_SIZE = 20;

export interface HeldChoiceSource extends ChoiceSource<ChoiceOption> {
  things: string;
  none: string;
}

type ChoiceRead = (
  endpoint: string,
  text: string,
  token: string | undefined,
  signal: AbortSignal,
) => Promise<TokenPage<ChoiceOption>>;

export function heldSource(
  endpoint: string | undefined,
  operation: string,
  things: string,
  read: ChoiceRead,
  {
    scope = [],
    filtering = 'none',
    none = `No ${things} available.`,
  }: { scope?: readonly unknown[]; filtering?: 'sent' | 'none'; none?: string } = {},
): HeldChoiceSource {
  return {
    key: ['aws', 'cloudfront', 'choices', operation, ...scope],
    endpoint,
    operation,
    things,
    none,
    filtering,
    readAgainOnOpen: true,
    optionOf: (item) => item,
    read: async (at, text, token, signal) => {
      const visited = new Set<string | undefined>();
      // The shared selector stops at an empty subsequent page. Keep going when a page
      // contains only ineligible rows and the service still has a continuation.
      let marker = token;
      while (true) {
        visited.add(marker);
        const page = await read(at, text, marker, signal);
        if (page.next !== undefined && visited.has(page.next)) {
          throw new RequestError({
            kind: 'other',
            operation,
            code: UNREADABLE_ANSWER,
            message: 'A page marker repeated.',
          });
        }
        if (page.items.length > 0 || page.next === undefined) return page;
        marker = page.next;
      }
    },
  };
}

export function option(
  value: string | undefined,
  label: string | undefined,
  ...details: (string | number | undefined)[]
): ChoiceOption[] {
  if (!value) return [];
  const description = details.filter((part) => part !== undefined && part !== '').join(' · ');
  return [{ value, label: label || value, ...(description === '' ? {} : { description }) }];
}

export function pageOf<T>(
  items: readonly T[] | undefined,
  next: string | undefined,
  project: (item: T) => ChoiceOption[],
): TokenPage<ChoiceOption> {
  return { items: (items ?? []).flatMap(project), ...(next ? { next } : {}) };
}
