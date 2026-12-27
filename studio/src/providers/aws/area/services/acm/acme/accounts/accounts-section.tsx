import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Table from '@cloudscape-design/components/table';
import { useEffect, useRef, useState } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { ValueText } from '../../../../components/value-text';
import { AcmReadFailure } from '../../shared/read-failure';
import { TokenPagination } from '../../shared/token-pagination';
import { AccountDialog } from './account-dialog';
import { AccountStatus } from './account-status';
import type { AccountRow } from './api';
import type { useAccountListing } from './queries';

interface AccountsSectionProps {
  endpointArn: string;
  /** The accounts, held by the page so its Refresh reaches them. */
  listing: ReturnType<typeof useAccountListing>;
  connection: AreaConnection;
  /** The page's read found no endpoint, so no accounts are shown. A dialog already open stays. */
  missing: boolean;
}

/**
 * Gives focus back to the row a closed dialog was opened from. A revocation reads the list again, which puts a new
 * button in the place of the one Cloudscape would return to. Focus that is already somewhere is left there.
 */
function useRowFocus(openUrl: string | undefined, items: readonly AccountRow[] | undefined) {
  const buttons = useRef(new Map<string, ButtonProps.Ref>());
  const left = useRef<string>(undefined);
  useEffect(() => {
    if (openUrl !== undefined) {
      left.current = openUrl;
      return;
    }
    const button = left.current === undefined ? undefined : buttons.current.get(left.current);
    // Without its row, the list is still being read: the next items run this again.
    if (button === undefined) return;
    left.current = undefined;
    if (document.activeElement === document.body) button.focus();
  }, [openUrl, items]);
  return (url: string) => (button: ButtonProps.Ref | null) => {
    if (button === null) buttons.current.delete(url);
    else buttons.current.set(url, button);
  };
}

/** The ACME accounts of one endpoint, read apart from the endpoint itself. */
export function AccountsSection({ endpointArn, listing, connection, missing }: AccountsSectionProps) {
  const [openUrl, setOpenUrl] = useState<string>();
  const [unsupported, setUnsupported] = useState(false);
  const { failure } = listing;
  const buttonOf = useRowFocus(openUrl, listing.items);
  return (
    <>
      {!missing && (
        <Table<AccountRow>
          ariaLabels={{ tableLabel: 'ACME accounts' }}
          header={<Header variant="h2">ACME accounts</Header>}
          items={listing.items ?? []}
          wrapLines
          // The way to an account stays in view where the URL alone fills the table.
          stickyColumns={{ last: 1 }}
          loading={listing.loading}
          loadingText="Loading ACME accounts…"
          empty={
            failure === undefined ? (
              <Box textAlign="center" color="inherit">
                {listing.pastEnd ? 'No ACME accounts on this page.' : 'No ACME accounts for this endpoint.'}
              </Box>
            ) : (
              <AcmReadFailure
                failure={failure}
                connection={connection}
                resource="ACME accounts"
                onRetry={listing.refresh}
              />
            )
          }
          pagination={
            listing.pagesCount > 1 || listing.openEnd ? (
              <TokenPagination listing={listing} of="ACME accounts" />
            ) : undefined
          }
          columnDefinitions={[
            // Before the URL, so that the pinned Actions column does not cover it on a narrow screen.
            {
              id: 'status',
              header: 'Status',
              minWidth: '18ch',
              cell: ({ status }) => <AccountStatus status={status} />,
            },
            {
              id: 'url',
              header: 'Account URL',
              isRowHeader: true,
              // Narrow enough to be read whole beside the pinned column once scrolled to.
              minWidth: '24ch',
              cell: ({ url }) => <ValueText kind="address" value={url} none="-" />,
            },
            {
              id: 'actions',
              header: 'Actions',
              minWidth: '16ch',
              cell: ({ url }) =>
                url && (
                  <Button
                    ref={buttonOf(url)}
                    variant="inline-link"
                    wrapText={false}
                    ariaLabel={`View account ${url}`}
                    onClick={() => setOpenUrl(url)}
                  >
                    View account
                  </Button>
                ),
            },
          ]}
        />
      )}
      {openUrl !== undefined && (
        <AccountDialog
          endpointArn={endpointArn}
          accountUrl={openUrl}
          connection={connection}
          unsupported={unsupported}
          onUnsupported={() => setUnsupported(true)}
          onRevoked={listing.refresh}
          onDismiss={() => setOpenUrl(undefined)}
        />
      )}
    </>
  );
}
