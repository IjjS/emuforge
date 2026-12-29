import type { TokenPage } from '../../../components/use-token-listing';
import { unreadable } from './client';

/** The most that one page of any Athena list used here, or one batch read, takes. */
export const MAX_PAGE_SIZE = 50;

/** What a list asks for. A token belongs to the list and size that gave it. */
export interface PageRequest {
  token?: string | undefined;
  limit?: number | undefined;
}

const REPEATED_TOKEN = 'The emulator repeated a page token, so the list could not be read to its end.';

export function pageInput({ token, limit = MAX_PAGE_SIZE }: PageRequest) {
  return { MaxResults: limit, ...(token !== undefined && { NextToken: token }) };
}

export function tokenPage<T>(items: T[], token: string | undefined): TokenPage<T> {
  return { items, ...(token !== undefined && token !== '' && { next: token }) };
}

/**
 * The first item that `matches`, on whichever page it is. `undefined` only once the whole list was read: a page without
 * items is not its end while it carries a token. A token that comes back leads round in a circle and never to the end,
 * so the search fails: what it did not find can still be there.
 *
 * @param operation what the list is read with, which a failed search names
 */
export async function findOnPages<T>(
  read: (token: string | undefined) => Promise<TokenPage<T>>,
  matches: (item: T) => boolean,
  operation = 'Paged read',
): Promise<T | undefined> {
  const followed = new Set<string>();
  let token: string | undefined;
  for (;;) {
    const page = await read(token);
    const match = page.items.find(matches);
    if (match !== undefined || page.next === undefined) return match;
    if (followed.has(page.next)) throw unreadable(operation, REPEATED_TOKEN);
    token = page.next;
    followed.add(token);
  }
}
