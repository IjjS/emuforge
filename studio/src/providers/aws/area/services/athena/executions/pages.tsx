import Pagination from '@cloudscape-design/components/pagination';

import type { TokenListing } from '../../../components/use-token-listing';
import { unavailableReason } from './unavailable';

/**
 * The way through a listing's pages, while it has more than one. `of` is what they hold, in the plural. Every page is
 * read by the same operation, so none is offered once the emulator said that it does not implement it.
 */
export function Pages<T>({ listing, of }: { listing: TokenListing<T>; of: string }) {
  if (listing.pagesCount <= 1 && !listing.openEnd) return null;
  return (
    <Pagination
      currentPageIndex={listing.currentPage}
      pagesCount={listing.pagesCount}
      openEnd={listing.openEnd}
      disabled={unavailableReason(listing.failure) !== undefined}
      onChange={({ detail }) => listing.goToPage(detail.currentPageIndex)}
      ariaLabels={{
        paginationLabel: `Pages of ${of}`,
        nextPageLabel: 'Next page',
        previousPageLabel: 'Previous page',
        pageLabel: (page) => `Page ${String(page)}`,
      }}
    />
  );
}
