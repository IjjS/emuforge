import type { PullThroughCacheRule } from '@aws-sdk/client-ecr';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useEffect, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, ReadFailure, readFailureState, useAnnouncer } from '../../../components/failure-states';
import { creationDateText, NO_DATE } from '../../../components/format-date';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { DeleteRuleDialog } from '../components/delete-rule-dialog';
import { EditRuleDialog } from '../components/edit-rule-dialog';
import { CREATE_RULE_PATH } from '../rule-paths';
import { DELETE_RULE, DESCRIBE_RULES, VALIDATE_RULE, validateRule, type RuleValidation } from '../rules-api';
import { useRulesListing } from '../rules-queries';

const TITLE = 'Pull through cache rules';
const CREATE_LABEL = 'Create pull through cache rule';
const SELECT_FIRST = 'Select a pull through cache rule.';
const SELECT_HINT = 'Select a rule to edit, validate, or delete.';
const OVERFLOW_HINT = 'Scroll sideways for more columns.';
const MISSING = '–';
const COLUMNS: TableProps.ColumnDefinition<PullThroughCacheRule>[] = [
  {
    id: 'prefix',
    header: 'ECR repository prefix',
    isRowHeader: true,
    minWidth: '24ch',
    cell: ({ ecrRepositoryPrefix }) => <ValueText kind="name" value={ecrRepositoryPrefix} none={MISSING} />,
  },
  {
    id: 'host',
    header: 'Upstream registry URL',
    minWidth: '48ch',
    cell: ({ upstreamRegistryUrl }) => <ValueText kind="address" value={upstreamRegistryUrl} none={MISSING} />,
  },
  {
    id: 'created',
    header: 'Created at',
    minWidth: '24ch',
    cell: ({ createdAt }) => {
      const time = creationDateText(createdAt);
      return <ValueText kind="fixed" value={time === NO_DATE ? undefined : time} none={MISSING} />;
    },
  },
  {
    id: 'upstream-prefix',
    header: 'Upstream repository prefix',
    minWidth: '24ch',
    cell: ({ upstreamRepositoryPrefix }) => <ValueText kind="name" value={upstreamRepositoryPrefix} none={MISSING} />,
  },
  {
    id: 'credential',
    header: 'Credential ARN',
    minWidth: '43ch',
    cell: ({ credentialArn }) => <ValueText kind="address" value={credentialArn} none={MISSING} />,
  },
  {
    id: 'role',
    header: 'Custom role ARN',
    minWidth: '43ch',
    cell: ({ customRoleArn }) => <ValueText kind="address" value={customRoleArn} none={MISSING} />,
  },
];

function validationItem(prefix: string, result: RuleValidation): FlashItem {
  const name = <ValueText kind="name" value={prefix} />;
  switch (result.kind) {
    case 'valid':
      return { type: 'success', content: <>Rule {name} is valid.</> };
    case 'invalid': {
      const { failureCode, failureReason, failureText } = result;
      const reason = failureReason ?? failureText;
      return {
        type: 'error',
        header: <>Rule {name} is invalid.</>,
        content: (
          <SpaceBetween size="xxs">
            {failureCode && (
              <Box>
                <Box variant="strong" display="inline">
                  Failure code
                </Box>
                {': '}
                <ValueText kind="text" value={failureCode} />
              </Box>
            )}
            {reason && <ValueText kind="text" value={reason} />}
          </SpaceBetween>
        ),
      };
    }
    case 'no-result':
      return { type: 'info', content: <>No validation result for {name}.</> };
    case 'not-found':
      return { type: 'error', header: <>Rule {name} not found</>, content: 'Refresh the list.' };
  }
}

function readProblem(failure: RequestFailure, connection: AreaConnection) {
  const state = readFailureState(failure, connection, 'pull through cache rule list');
  if (failure.kind === 'access-denied' || failure.kind === 'not-implemented') return state;
  return {
    ...state,
    detail: (
      <>
        {DESCRIBE_RULES} failed. {failure.kind === 'engine-did-not-answer' && 'Check the engine. '}
        {failure.kind === 'emulator-did-not-answer' && 'Check the emulator. '}
        {state.detail}
      </>
    ),
  };
}

function isSelectable({ ecrRepositoryPrefix }: PullThroughCacheRule) {
  return ecrRepositoryPrefix !== undefined && ecrRepositoryPrefix !== '';
}

export function RulesPage({ connection }: ScreenPageProps) {
  return <RuleList key={connection.engineOrigin} connection={connection} />;
}

function RuleList({ connection }: { connection: AreaConnection }) {
  useShowsResources('pull through cache rules');
  const endpoint = connection.engineOrigin;
  const listing = useRulesListing(endpoint);
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const handleFollow = useFollow();
  const [announcement, announce] = useAnnouncer();
  const tableSection = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  const [selectedPrefix, setSelectedPrefix] = useState<string>();
  const [dialog, setDialog] = useState<{ kind: 'edit' | 'delete'; prefix: string }>();
  const [editUnavailable, setEditUnavailable] = useState<string>();
  const [deleteUnavailable, setDeleteUnavailable] = useState(false);
  const [validateUnavailable, setValidateUnavailable] = useState(false);
  const [validating, setValidating] = useState(false);
  const pendingValidation = useRef<symbol | undefined>(undefined);
  const retireValidationFlash = useRef<(() => void) | undefined>(undefined);
  const selected =
    selectedPrefix === undefined ? undefined : listing.items?.find((row) => row.ecrRepositoryPrefix === selectedPrefix);
  const prefix = selected?.ecrRepositoryPrefix;
  const hasRows = (listing.items?.length ?? 0) > 0;
  const showOverflow = hasRows && overflows;
  const showSelectionHint = selected === undefined && listing.items?.some(isSelectable);
  const emptyFirstPage = listing.currentPage === 1 && listing.items?.length === 0;
  const readUnavailable = listing.failure?.kind === 'not-implemented';
  const failure = listing.failure && readProblem(listing.failure, connection);
  const failureText = failure?.firstText;

  useEffect(() => {
    announce(failureText ?? '');
  }, [announce, failureText]);

  useEffect(() => () => retireValidationFlash.current?.(), []);

  useEffect(() => {
    const table = tableSection.current?.querySelector('table');
    const scrollPane = table?.parentElement;
    if (!hasRows || !table || !scrollPane) return;
    const measure = () => setOverflows(scrollPane.scrollWidth > scrollPane.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(table);
    observer.observe(scrollPane);
    return () => observer.disconnect();
  }, [hasRows]);

  function retireValidation() {
    pendingValidation.current = undefined;
    setValidating(false);
    retireValidationFlash.current?.();
    retireValidationFlash.current = undefined;
  }

  function clearSelection() {
    retireValidation();
    setSelectedPrefix(undefined);
  }

  function handleRefresh() {
    clearSelection();
    listing.refresh();
  }

  function handlePageChange(page: number) {
    clearSelection();
    listing.goToPage(page);
  }

  function handleWrite(name: string, action: 'updated' | 'deleted') {
    setDialog(undefined);
    clearSelection();
    flash.show([
      {
        type: 'success',
        content: (
          <>
            Rule <ValueText kind="name" value={name} /> {action}.
          </>
        ),
      },
    ]);
    listing.refresh();
  }

  async function handleValidate() {
    if (endpoint === undefined || prefix === undefined || pendingValidation.current || validateUnavailable) return;
    retireValidationFlash.current?.();
    retireValidationFlash.current = undefined;
    const attempt = Symbol();
    const signal = pageSignal();
    pendingValidation.current = attempt;
    setValidating(true);
    let item: FlashItem;
    let unavailable = false;
    try {
      item = validationItem(prefix, await validateRule(endpoint, prefix, signal));
    } catch (error) {
      if (signal.aborted || pendingValidation.current !== attempt) return;
      const refusal = failureOf(error, VALIDATE_RULE);
      unavailable = refusal.kind === 'not-implemented';
      const feedback = actionFailureItem(refusal, VALIDATE_RULE, endpoint);
      item = {
        ...feedback,
        content: (
          <>
            Rule <ValueText kind="name" value={prefix} />.{' '}
            {refusal.kind === 'engine-did-not-answer' && `${VALIDATE_RULE} failed. Check the engine. `}
            {refusal.kind === 'emulator-did-not-answer' && `${VALIDATE_RULE} failed. Check the emulator. `}
            {feedback.content}
          </>
        ),
      };
    }
    if (signal.aborted || pendingValidation.current !== attempt) return;
    pendingValidation.current = undefined;
    setValidating(false);
    if (unavailable) setValidateUnavailable(true);
    flash.show([item], (retire) => {
      retireValidationFlash.current = retire;
    });
  }

  function openDialog(kind: 'edit' | 'delete') {
    if (prefix !== undefined) setDialog({ kind, prefix });
  }

  return (
    <>
      <div ref={tableSection}>
        <Table
          variant="full-page"
          items={listing.items ?? []}
          trackBy="ecrRepositoryPrefix"
          columnDefinitions={COLUMNS}
          stickyColumns={{ first: 1 }}
          selectionType="single"
          selectedItems={selected === undefined ? [] : [selected]}
          onSelectionChange={({ detail }) => setSelectedPrefix(detail.selectedItems[0]?.ecrRepositoryPrefix)}
          isItemDisabled={(row) => !isSelectable(row)}
          ariaLabels={{
            tableLabel: showOverflow ? `${TITLE}. ${OVERFLOW_HINT}` : TITLE,
            selectionGroupLabel: 'Pull through cache rule selection',
            itemSelectionLabel: (_, row) => row.ecrRepositoryPrefix || 'Unnamed rule',
          }}
          wrapLines
          loading={listing.loading}
          loadingText="Loading pull through cache rules…"
          header={
            <Header
              variant="awsui-h1-sticky"
              description={
                <>
                  Validation reports the emulator’s result only. {showSelectionHint && `${SELECT_HINT} `}
                  {showOverflow && OVERFLOW_HINT}
                </>
              }
              counter={listing.items === undefined ? undefined : `(${String(listing.items.length)})`}
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Button
                    ariaLabel="Refresh"
                    iconName="refresh"
                    disabled={readUnavailable}
                    disabledReason={`${DESCRIBE_RULES} is not implemented by the emulator.`}
                    onClick={handleRefresh}
                  />
                  <Button
                    disabled={prefix === undefined || editUnavailable !== undefined}
                    disabledReason={
                      editUnavailable ? `${editUnavailable} is not implemented by the emulator.` : SELECT_FIRST
                    }
                    onClick={() => openDialog('edit')}
                  >
                    Edit
                  </Button>
                  <Button
                    disabled={prefix === undefined || validateUnavailable}
                    disabledReason={
                      validateUnavailable ? `${VALIDATE_RULE} is not implemented by the emulator.` : SELECT_FIRST
                    }
                    loading={validating}
                    loadingText="Validating rule"
                    onClick={() => void handleValidate()}
                  >
                    Validate
                  </Button>
                  <Button
                    disabled={prefix === undefined || deleteUnavailable}
                    disabledReason={
                      deleteUnavailable ? `${DELETE_RULE} is not implemented by the emulator.` : SELECT_FIRST
                    }
                    onClick={() => openDialog('delete')}
                  >
                    Delete
                  </Button>
                  <Button variant="primary" href={CREATE_RULE_PATH} onFollow={handleFollow}>
                    {CREATE_LABEL}
                  </Button>
                </SpaceBetween>
              }
            >
              {TITLE}
            </Header>
          }
          pagination={
            !emptyFirstPage && (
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
            )
          }
          empty={
            failure ? (
              readUnavailable ? (
                <Box textAlign="center">
                  <SpaceBetween size="xxs">
                    <StatusIndicator type={failure.type}>{failure.first}</StatusIndicator>
                    <Box variant="p">{failure.detail}</Box>
                  </SpaceBetween>
                </Box>
              ) : (
                <ReadFailure state={failure} onRetry={() => handlePageChange(listing.currentPage)} />
              )
            ) : (
              <Box textAlign="center">
                <SpaceBetween size="s">
                  <Box variant="strong">
                    {listing.pastEnd ? 'No more pull through cache rules' : 'No pull through cache rules'}
                  </Box>
                  {!listing.pastEnd && (
                    <Link href={CREATE_RULE_PATH} onFollow={handleFollow}>
                      {CREATE_LABEL}
                    </Link>
                  )}
                </SpaceBetween>
              </Box>
            )
          }
        />
      </div>
      {dialog?.kind === 'edit' && (
        <EditRuleDialog
          prefix={dialog.prefix}
          connection={connection}
          onSubmitting={retireValidation}
          onUpdated={(name) => handleWrite(name, 'updated')}
          onUnavailable={setEditUnavailable}
          onDismiss={() => setDialog(undefined)}
        />
      )}
      {endpoint !== undefined && dialog?.kind === 'delete' && (
        <DeleteRuleDialog
          endpoint={endpoint}
          prefix={dialog.prefix}
          onSubmitting={retireValidation}
          onDeleted={(name) => handleWrite(name, 'deleted')}
          onUnavailable={() => setDeleteUnavailable(true)}
          onDismiss={() => setDialog(undefined)}
        />
      )}
      {announcement}
    </>
  );
}
