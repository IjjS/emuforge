import Pagination from '@cloudscape-design/components/pagination';

import type { TokenListing } from '../../../components/use-token-listing';

/** Previous and Next over the pages a listing has tokens for. */
export function TokenPagination<T>({ listing, of }: { listing: TokenListing<T>; of: string }) {
  return (
    <Pagination
      currentPageIndex={listing.currentPage}
      pagesCount={listing.pagesCount}
      openEnd={listing.openEnd}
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
