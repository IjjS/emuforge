import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useQueryClient } from '@tanstack/react-query';
import { type RefObject, useEffect, useRef, useState } from 'react';

import { ReadFailure } from '../../../../components/failure-states';
import { useTokenListing } from '../../../../components/use-token-listing';
import { ValueText } from '../../../../components/value-text';
import { ACCESS_OPERATIONS, createGrant, listGrants, revokeGrant, type KeyGrant } from '../../access-api';
import { accountOf } from '../../principal-choices';
import { KMS_KEYS, connectionFailure, readFailureState } from '../../queries';
import { AccessDialog } from './access-dialog';
import type { AccessPanelProps } from './access';
import { ActionNotice } from './action-notice';
import { checkGrant, EMPTY_GRANT, type GrantDraft, type GrantKey } from './grant-draft';
import { GrantFields, type GrantFieldsRef } from './grant-fields';
import { useAccessAction } from './use-access-action';
import { useFocusAfterDialog } from './use-focus-after-dialog';

const operations = ACCESS_OPERATIONS;
const COMPACT_BELOW = 720;
const REVOKE_WORD = 'revoke';
export const NO_GRANT_ON_THIS_KEY = 'A disabled key or a key pending deletion cannot take a grant.';

function GrantOperations({ values }: { values: KeyGrant['operations'] }) {
  if (values.length === 0) return '–';
  return values.map((operation, index) => (
    <div key={index}>
      <ValueText kind="name" value={operation} />
    </div>
  ));
}

export function Grants({
  connection,
  keyId,
  region,
  writesEnabled = true,
  keyMissing = false,
  metadata,
  sectionRef,
}: AccessPanelProps & { sectionRef: RefObject<HTMLDivElement | null> }) {
  const action = useAccessAction(connection, writesEnabled, keyMissing);
  const client = useQueryClient();
  const [compact, setCompact] = useState(false);
  const [attemptedRetry, setAttemptedRetry] = useState(false);
  const [draft, setDraft] = useState<GrantDraft>();
  const [tried, setTried] = useState(false);
  const fields = useRef<GrantFieldsRef>(null);
  const keyRefusesGrants = metadata?.KeyState === 'Disabled' || metadata?.KeyState === 'PendingDeletion';
  const grantKey: GrantKey = {
    arn: metadata?.Arn,
    account: accountOf(metadata?.Arn),
    spec: metadata?.KeySpec,
    usage: metadata?.KeyUsage,
  };
  const [revoking, setRevoking] = useState<{ grant: KeyGrant; confirmation: string }>();
  if (keyMissing) {
    if (draft !== undefined) setDraft(undefined);
    if (revoking !== undefined) setRevoking(undefined);
  }
  const heading = useFocusAfterDialog(!keyMissing && (draft !== undefined || revoking !== undefined), sectionRef);
  const offline = connectionFailure(connection, operations.listGrants);
  if (offline === undefined && attemptedRetry) setAttemptedRetry(false);
  const listing = useTokenListing({
    key: KMS_KEYS.grants(keyId, region),
    endpoint: connection.engineOrigin,
    enabled: offline === undefined || attemptedRetry,
    operation: operations.listGrants,
    read: (endpoint, marker, signal) => listGrants(endpoint, keyId, marker, signal, region),
  });
  const failure = listing.failure ?? (attemptedRetry ? undefined : offline);
  const recovery =
    failure === undefined ? undefined : readFailureState(failure, connection, `grants (${failure.operation})`);
  const unavailable = [...action.unavailable].filter(
    (operation) => operation !== operations.createGrant || draft === undefined,
  );

  useEffect(() => {
    const section = sectionRef.current;
    if (section === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry !== undefined && entry.contentRect.width > 0) {
        setCompact(entry.contentRect.width < COMPACT_BELOW);
      }
    });
    observer.observe(section);
    return () => observer.disconnect();
  }, [sectionRef]);

  function handleRetry() {
    if (offline !== undefined) setAttemptedRetry(true);
    listing.refresh();
  }

  function refreshDetail() {
    void client.invalidateQueries({ queryKey: [...KMS_KEYS.detail(keyId, region), connection.engineOrigin] });
  }

  function handleCreate() {
    if (!draft) return;
    const errors = checkGrant(draft);
    if (errors.grantee !== undefined || errors.operations !== undefined || errors.name !== undefined) {
      setTried(true);
      if (errors.grantee !== undefined) fields.current?.focusGrantee();
      else if (errors.operations !== undefined) fields.current?.focusOperations();
      else fields.current?.focusName();
      return;
    }
    const grantee = draft.grantee?.arn;
    if (grantee === undefined) return;
    void action.run(
      operations.createGrant,
      (endpoint, signal) =>
        createGrant(
          endpoint,
          keyId,
          { grantee, operations: draft.operations, retiring: draft.retiring?.arn, name: draft.name },
          signal,
          region,
        ),
      'Grant created.',
      () => {
        setDraft(undefined);
        listing.goToPage(1);
        refreshDetail();
      },
    );
  }

  function handleRevoke() {
    if (revoking?.confirmation !== REVOKE_WORD) return;
    void action.run(
      operations.revokeGrant,
      (endpoint, signal) => revokeGrant(endpoint, keyId, revoking.grant.id, signal, region),
      'Grant revoked.',
      () => {
        setRevoking(undefined);
        listing.refresh();
        refreshDetail();
      },
      () => setRevoking(undefined),
    );
  }

  function revokeButton(grant: KeyGrant) {
    return (
      <Button
        ariaLabel={`Revoke grant ${grant.id}`}
        wrapText={false}
        disabled={action.disabled(operations.revokeGrant)}
        onClick={() => setRevoking({ grant, confirmation: '' })}
      >
        Revoke
      </Button>
    );
  }

  const columns: TableProps.ColumnDefinition<KeyGrant>[] = compact
    ? [
        {
          id: 'grant',
          header: 'Grant',
          cell: (grant) => (
            <SpaceBetween size="xs">
              <div>
                <Box variant="awsui-key-label">Grantee principal</Box>
                <ValueText kind="address" value={grant.grantee} none="–" />
              </div>
              {revokeButton(grant)}
              <div>
                <Box variant="awsui-key-label">Allowed operations</Box>
                <GrantOperations values={grant.operations} />
              </div>
              <div>
                <Box variant="awsui-key-label">Grant ID</Box>
                <ValueText kind="name" value={grant.id} />
              </div>
            </SpaceBetween>
          ),
        },
      ]
    : [
        {
          id: 'grantee',
          header: 'Grantee principal',
          minWidth: 180,
          cell: (grant) => <ValueText kind="address" value={grant.grantee} none="–" />,
        },
        {
          id: 'operations',
          header: 'Allowed operations',
          cell: (grant) => <GrantOperations values={grant.operations} />,
        },
        {
          id: 'id',
          header: 'Grant ID',
          minWidth: 220,
          cell: (grant) => <ValueText kind="name" value={grant.id} />,
        },
        {
          id: 'actions',
          header: 'Actions',
          minWidth: 110,
          cell: revokeButton,
        },
      ];

  return (
    <div ref={sectionRef} id="kms-grants" tabIndex={-1} role="region" aria-label="Grants">
      <div className="aws-area-announcer" role="status" aria-atomic="true">
        {recovery !== undefined && !listing.loading && <>Grants. {recovery.firstText}</>}
      </div>
      <Table
        trackBy="id"
        wrapLines
        ariaLabels={{ tableLabel: 'Grants' }}
        items={failure === undefined ? (listing.items ?? []) : []}
        loading={listing.loading}
        loadingText="Loading grants…"
        header={
          <Header
            variant="h2"
            actions={
              <Button
                disabled={action.disabled(operations.createGrant) || keyRefusesGrants}
                {...(keyRefusesGrants ? { disabledReason: NO_GRANT_ON_THIS_KEY } : {})}
                onClick={() => {
                  action.clearFailure();
                  setTried(false);
                  setDraft(EMPTY_GRANT);
                }}
              >
                Create grant
              </Button>
            }
          >
            <span ref={heading} tabIndex={-1}>
              Grants
            </span>
          </Header>
        }
        columnDefinitions={columns}
        empty={
          recovery === undefined ? (
            <Box textAlign="center" variant="strong">
              {listing.pastEnd ? 'No more grants' : 'No grants'}
            </Box>
          ) : (
            <ReadFailure state={recovery} onRetry={handleRetry} />
          )
        }
        pagination={
          (listing.openEnd || listing.pagesCount > 1) && (
            <Pagination
              currentPageIndex={listing.currentPage}
              pagesCount={listing.pagesCount}
              openEnd={listing.openEnd}
              onChange={({ detail }) => listing.goToPage(detail.currentPageIndex)}
              ariaLabels={{
                paginationLabel: 'Grant pages',
                previousPageLabel: 'Previous page',
                nextPageLabel: 'Next page',
                pageLabel: (page) => `Page ${String(page)}`,
              }}
            />
          )
        }
        footer={
          unavailable.length > 0 && (
            <SpaceBetween size="s">
              {unavailable.map((operation) => (
                <ActionNotice
                  key={operation}
                  failure={{ kind: 'not-implemented', operation }}
                  endpoint={connection.engineOrigin}
                />
              ))}
            </SpaceBetween>
          )
        }
      />
      {!keyMissing && draft !== undefined && (
        <AccessDialog
          title="Create grant"
          submitLabel="Create grant"
          disconnected={action.disconnected}
          pending={action.pending === operations.createGrant}
          disabled={action.disabled(operations.createGrant) || keyRefusesGrants}
          onDismiss={() => setDraft(undefined)}
          onSubmit={handleCreate}
        >
          <GrantFields
            ref={fields}
            draft={draft}
            disabled={action.pending === operations.createGrant}
            connection={connection}
            grantKey={grantKey}
            errors={tried ? checkGrant(draft) : undefined}
            onChange={setDraft}
          />
          {action.failure !== undefined && (
            <ActionNotice failure={action.failure} endpoint={connection.engineOrigin} focusOnFailure />
          )}
        </AccessDialog>
      )}
      {!keyMissing && revoking !== undefined && (
        <AccessDialog
          title="Revoke grant"
          submitLabel="Revoke grant"
          disconnected={action.disconnected}
          pending={action.pending === operations.revokeGrant}
          disabled={action.disabled(operations.revokeGrant) || revoking.confirmation !== REVOKE_WORD}
          onSubmit={handleRevoke}
          onDismiss={() => setRevoking(undefined)}
        >
          <Box variant="p">
            Revoke grant <ValueText kind="name" value={revoking.grant.id} /> on key{' '}
            <ValueText kind="name" value={keyId} />? The grantee will lose the permissions provided by this grant.
          </Box>
          <FormField label={`To confirm, type “${REVOKE_WORD}” in the field.`}>
            <Input
              value={revoking.confirmation}
              placeholder={REVOKE_WORD}
              readOnly={action.pending === operations.revokeGrant}
              onChange={({ detail }) => setRevoking({ ...revoking, confirmation: detail.value })}
              onKeyDown={({ detail }) => {
                if (detail.key === 'Enter') handleRevoke();
              }}
            />
          </FormField>
        </AccessDialog>
      )}
    </div>
  );
}
