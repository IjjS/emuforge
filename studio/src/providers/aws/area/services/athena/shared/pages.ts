import type { TokenPage } from '../../../components/use-token-listing';

/** The most that one page of any Athena list used here, or one batch read, takes. */
export const MAX_PAGE_SIZE = 50;

/** What a list asks for. A token belongs to the list and size that gave it. */
export interface PageRequest {
  token?: string | undefined;
  limit?: number | undefined;
}

export function pageInput({ token, limit = MAX_PAGE_SIZE }: PageRequest) {
  return { MaxResults: limit, ...(token !== undefined && { NextToken: token }) };
}

export function tokenPage<T>(items: T[], token: string | undefined): TokenPage<T> {
  return { items, ...(token !== undefined && token !== '' && { next: token }) };
}

/** The first item that `matches`, on whichever page it is. `undefined` only once the whole list was read. */
export async function findOnPages<T>(
  read: (token: string | undefined) => Promise<TokenPage<T>>,
  matches: (item: T) => boolean,
): Promise<T | undefined> {
  let token: string | undefined;
  for (;;) {
    const page = await read(token);
    const match = page.items.find(matches);
    // As in the choice fields, a further page that comes back empty is the end, whatever token it carries.
    if (match !== undefined || page.next === undefined || (token !== undefined && page.items.length === 0)) {
      return match;
    }
    token = page.next;
  }
}
