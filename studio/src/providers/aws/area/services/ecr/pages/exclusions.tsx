import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useState, useRef } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { targetOf } from '../../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../../components/emulator-line';
import { CodeAndMessage, ReadFailure, readFailureState } from '../../../components/failure-states';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import {
  LIST_EXCLUSIONS,
  REGISTER_EXCLUSION,
  registerExclusion,
  REMOVE_EXCLUSION,
  removeExclusion,
} from '../exclusions-api';
import { useExclusionsListing } from '../exclusions-queries';
import { ExclusionsDialog, type ExclusionAction } from './exclusions-dialog';

const SUBJECT = 'pull time update exclusions';
const TITLE = 'Pull time update exclusions';
const COLUMNS: TableProps.ColumnDefinition<string>[] = [
  { id: 'arn', header: 'Principal ARN', cell: (arn) => <ValueText kind="address" value={arn} /> },
];

interface ExclusionsPageProps {
  connection: AreaConnection;
  registrySettingsPath: string;
}

export function ExclusionsPage(props: ExclusionsPageProps) {
  useShowsResources(SUBJECT);
  const target = props.connection.result && targetOf(props.connection.result);
  const [scope, setScope] = useState({ target, visit: 0 });
  if (target !== undefined && target !== scope.target) {
    setScope({ target, visit: scope.target === undefined ? scope.visit : scope.visit + 1 });
  }
  return <ExclusionsList key={JSON.stringify([props.connection.engineOrigin, scope.visit])} {...props} />;
}

function ExclusionsReadFailure({
  failure,
  connection,
  onRetry,
}: {
  failure: RequestFailure;
  connection: AreaConnection;
  onRetry: () => void;
}) {
  const state = readFailureState(failure, connection, SUBJECT);
  if (failure.kind === 'not-implemented') {
    return (
      <Box textAlign="center">
        <SpaceBetween size="xxs">
          <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
          <Box variant="p">{state.detail}</Box>
        </SpaceBetween>
      </Box>
    );
  }

  if (failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer') {
    const guidance =
      failure.kind === 'engine-did-not-answer'
        ? 'Check that the EmuForge engine is running.'
        : 'Check that the local emulator is running.';
    return (
      <ReadFailure
        state={{
          ...state,
          detail: (
            <>
              {state.detail} {guidance}
            </>
          ),
          recovery: true,
        }}
        onRetry={onRetry}
      />
    );
  }
  return <ReadFailure state={state} onRetry={onRetry} />;
}

function ExclusionsList({ connection, registrySettingsPath }: ExclusionsPageProps) {
  const endpoint = connection.engineOrigin;
  const listing = useExclusionsListing(endpoint);
  const pageSignal = usePageSignal();
  const flash = usePageFlash();
  const handleFollow = useFollow();
  const [selectedArn, setSelectedArn] = useState<string>();
  const [action, setAction] = useState<ExclusionAction>();
  const [failure, setFailure] = useState<{ failure: RequestFailure }>();
  const [unavailable, setUnavailable] = useState<Partial<Record<ExclusionAction['kind'], boolean>>>({});
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const selected = listing.items?.find((arn) => arn === selectedArn);
  const readUnavailable = listing.failure?.kind === 'not-implemented';

  function handleRefresh() {
    setSelectedArn(undefined);
    listing.refresh();
  }

  function handlePageChange(page: number) {
    setSelectedArn(undefined);
    listing.goToPage(page);
  }

  function handleDismiss() {
    if (inFlight.current) return;
    setFailure(undefined);
    setAction(undefined);
  }

  async function handleSubmit(arn: string) {
    if (endpoint === undefined || action === undefined || inFlight.current || unavailable[action.kind]) return;
    const signal = pageSignal();
    const removing = action.kind === 'remove';
    const operation = removing ? REMOVE_EXCLUSION : REGISTER_EXCLUSION;
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      let result: FlashItem;
      if (removing) {
        const removal = await removeExclusion(endpoint, arn, signal);
        result =
          removal.kind === 'not-found'
            ? {
                type: 'error',
                header: 'Exclusion was not found.',
                content: <CodeAndMessage code={removal.failure.code} message={removal.failure.message} />,
              }
            : successItem('removed', arn);
      } else {
        await registerExclusion(endpoint, arn, signal);
        result = successItem('registered', arn);
      }
      if (signal.aborted) return;
      flash.show([result]);
      setAction(undefined);
      setSelectedArn(undefined);
      await listing.reloadFirstPage(signal);
    } catch (error) {
      if (signal.aborted) return;
      const failed = failureOf(error, operation);
      setFailure({ failure: failed });
      if (failed.kind === 'not-implemented') setUnavailable((current) => ({ ...current, [action.kind]: true }));
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  return (
    <>
      <Table
        variant="full-page"
        items={listing.items ?? []}
        columnDefinitions={COLUMNS}
        ariaLabels={{
          tableLabel: TITLE,
          selectionGroupLabel: 'Pull time update exclusion selection',
          itemSelectionLabel: (_, arn) => arn,
        }}
        selectionType="single"
        selectedItems={selected === undefined ? [] : [selected]}
        onSelectionChange={({ detail }) => setSelectedArn(detail.selectedItems[0])}
        wrapLines
        loading={listing.loading}
        loadingText="Loading pull time update exclusions…"
        header={
          <Header
            variant="awsui-h1-sticky"
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button href={registrySettingsPath} onFollow={handleFollow}>
                  Registry settings
                </Button>
                <Button
                  ariaLabel="Refresh"
                  iconName="refresh"
                  disabled={readUnavailable}
                  disabledReason={`${LIST_EXCLUSIONS} is not implemented by the emulator.`}
                  onClick={handleRefresh}
                />
                <Button
                  disabled={selected === undefined || unavailable.remove || pending}
                  disabledReason={
                    unavailable.remove
                      ? `${REMOVE_EXCLUSION} is not implemented by the emulator.`
                      : 'Select an exclusion to remove.'
                  }
                  onClick={() => {
                    if (selected !== undefined) setAction({ kind: 'remove', arn: selected });
                  }}
                >
                  Remove
                </Button>
                <Button
                  variant="primary"
                  disabled={endpoint === undefined || unavailable.register || pending}
                  disabledReason={
                    unavailable.register
                      ? `${REGISTER_EXCLUSION} is not implemented by the emulator.`
                      : 'Wait for the engine connection.'
                  }
                  onClick={() => setAction({ kind: 'register' })}
                >
                  Register exclusion
                </Button>
              </SpaceBetween>
            }
          >
            {TITLE}
          </Header>
        }
        pagination={
          <Pagination
            currentPageIndex={listing.currentPage}
            pagesCount={listing.pagesCount}
            openEnd={listing.openEnd}
            disabled={listing.loading || readUnavailable}
            ariaLabels={{
              nextPageLabel: 'Next page',
              previousPageLabel: 'Previous page',
              pageLabel: (page) => `Page ${String(page)}`,
            }}
            onChange={({ detail }) => handlePageChange(detail.currentPageIndex)}
          />
        }
        empty={
          listing.failure ? (
            <ExclusionsReadFailure failure={listing.failure} connection={connection} onRetry={handleRefresh} />
          ) : (
            <Box textAlign="center" variant="strong">
              {listing.pastEnd ? 'No more pull time update exclusions' : 'No pull time update exclusions'}
            </Box>
          )
        }
      />
      {action && endpoint !== undefined && (
        <ExclusionsDialog
          action={action}
          endpoint={endpoint}
          connection={connection}
          pending={pending}
          refusal={failure}
          onSubmit={(arn) => void handleSubmit(arn)}
          onDismiss={handleDismiss}
        />
      )}
    </>
  );
}

function successItem(action: 'registered' | 'removed', arn: string): FlashItem {
  return {
    type: 'success',
    content: (
      <>
        Exclusion {action} for <ValueText kind="address" value={arn} />.
      </>
    ),
  };
}
