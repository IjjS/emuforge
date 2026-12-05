import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useEffect, useRef, useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { ReadFailure, readFailureState } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { failureOf } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { imageTagsText } from '../image-format';
import type { ImageChoice } from '../images-api';
import { useLifecyclePreview } from '../policy-queries';
import { layOutLifecyclePolicy } from '../policy-text';
import { GET_LIFECYCLE_POLICY_PREVIEW, isPreviewRunning, type PreviewRow } from '../preview-api';
import { previewActionText, previewStatusText, previewStorageClassText, previewSummaryLines } from '../preview-format';

const TITLE = 'Lifecycle policy preview';
const OVERFLOW_HINT = 'Scroll sideways for more columns.';
const CHOICES = [
  { value: 'all', label: 'All images' },
  { value: 'tagged', label: 'Tagged' },
  { value: 'untagged', label: 'Untagged' },
] as const;

const columns: TableProps.ColumnDefinition<PreviewRow>[] = [
  {
    id: 'tags',
    header: 'Tags',
    minWidth: '24ch',
    cell: ({ imageTags }) => (
      <SpaceBetween size="xxxs">
        {imageTagsText(imageTags).map((tag, index) => (
          <ValueText key={index} kind="name" value={tag} />
        ))}
      </SpaceBetween>
    ),
  },
  {
    id: 'digest',
    header: 'Digest',
    isRowHeader: true,
    minWidth: '24ch',
    cell: ({ imageDigest }) => <ValueText kind="name" value={imageDigest} none="-" />,
  },
  {
    id: 'pushed',
    header: 'Pushed',
    cell: ({ imagePushedAt }) => <ValueText kind="fixed" value={creationDateText(imagePushedAt)} />,
  },
  {
    id: 'action',
    header: 'Action',
    cell: ({ action }) => (
      <ValueText kind={action.kind === 'known' ? 'fixed' : 'text'} value={previewActionText(action)} />
    ),
  },
  {
    id: 'priority',
    header: 'Rule priority',
    cell: ({ appliedRulePriority }) => appliedRulePriority ?? '-',
  },
  {
    id: 'storageClass',
    header: 'Storage class',
    cell: ({ storageClass }) => (
      <ValueText
        kind={storageClass.kind === 'known' ? 'fixed' : 'text'}
        value={previewStorageClassText(storageClass)}
      />
    ),
  },
];

interface Position {
  listing: string;
  choice: ImageChoice;
  page: number;
  keepTableDuringLoad: boolean;
  /** Tokens for pages 2 and later in this preview. */
  tokens: string[];
}

interface LifecyclePreviewProps {
  endpoint: string | undefined;
  connection: AreaConnection;
  name: string;
  started: number;
  showDraftNotice?: boolean;
}

export function LifecyclePreview({ endpoint, connection, name, started, showDraftNotice }: LifecyclePreviewProps) {
  const listing = JSON.stringify([endpoint, name, started]);
  const [stored, setPosition] = useState<Position>({
    listing,
    choice: 'all',
    page: 1,
    keepTableDuringLoad: false,
    tokens: [],
  });
  const position =
    stored.listing === listing ? stored : { ...stored, listing, page: 1, keepTableDuringLoad: false, tokens: [] };
  if (position !== stored) setPosition(position);

  const { choice, page, tokens } = position;
  const query = useLifecyclePreview(endpoint, name, started, choice, tokens[page - 2]);
  const result = query.isSuccess && query.data.kind === 'preview' ? query.data : undefined;
  const running = result !== undefined && isPreviewRunning(result.status);
  const loadingPage = query.isPending && position.keepTableDuringLoad;
  const showTable = loadingPage || (result !== undefined && !running);
  const tableSection = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  const hasRows = showTable && (result?.rows.length ?? 0) > 0;
  const showOverflow = hasRows && overflows;
  const next = result?.next;
  const availableTokens =
    result === undefined || (next !== undefined && next === tokens[page - 1])
      ? tokens
      : [...tokens.slice(0, page - 1), ...(next === undefined ? [] : [next])];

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

  function refresh() {
    void query.refetch();
  }

  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            <Button disabled={endpoint === undefined} onClick={refresh}>
              Refresh
            </Button>
          }
        >
          {TITLE}
        </Header>
      }
    >
      <SpaceBetween size="m">
        {showDraftNotice && (
          <Box variant="p">The preview runs this text. The stored lifecycle policy is not changed.</Box>
        )}
        {query.isError && (
          <ReadFailure
            state={readFailureState(failureOf(query.error, GET_LIFECYCLE_POLICY_PREVIEW), connection, 'preview')}
            onRetry={refresh}
          />
        )}
        {query.isPending && !loadingPage && <StatusIndicator type="loading">Loading preview</StatusIndicator>}
        {query.isSuccess && query.data.kind === 'none' && <Box>No preview</Box>}
        {running && <StatusIndicator type="loading">Preview in progress</StatusIndicator>}
        {result !== undefined && !running && (
          <SpaceBetween size="xxs">
            <Box variant="h3">Last preview run</Box>
            <Box variant="strong">
              <ValueText kind="text" value={previewStatusText(result.status)} />
            </Box>
            {result.summary !== undefined &&
              previewSummaryLines(result.summary).map((line, index) => (
                <Box key={index}>
                  <ValueText kind="text" value={line} />
                </Box>
              ))}
          </SpaceBetween>
        )}
        {showTable && (
          <div key="preview-table" ref={tableSection}>
            <Table
              variant="embedded"
              ariaLabels={{ tableLabel: showOverflow ? `${TITLE}. ${OVERFLOW_HINT}` : TITLE }}
              items={result?.rows ?? []}
              columnDefinitions={columns}
              wrapLines
              loading={loadingPage}
              loadingText="Loading preview"
              header={
                <SpaceBetween size="xxs">
                  <Box variant="p">Rows are in the order of the images' digests.</Box>
                  {showOverflow && <Box variant="p">{OVERFLOW_HINT}</Box>}
                </SpaceBetween>
              }
              filter={
                <Select
                  ariaLabel="Image tag status"
                  options={CHOICES}
                  selectedOption={CHOICES.find((option) => option.value === choice) ?? CHOICES[0]}
                  onChange={({ detail }) => {
                    const option = CHOICES.find(({ value }) => value === detail.selectedOption.value);
                    if (option !== undefined && option.value !== choice) {
                      setPosition({
                        ...position,
                        choice: option.value,
                        page: 1,
                        keepTableDuringLoad: true,
                        tokens: [],
                      });
                    }
                  }}
                />
              }
              pagination={
                <Pagination
                  currentPageIndex={page}
                  pagesCount={Math.max(page, availableTokens.length + (next === undefined ? 1 : 0))}
                  openEnd={next !== undefined}
                  disabled={loadingPage}
                  ariaLabels={{
                    nextPageLabel: 'Next page',
                    previousPageLabel: 'Previous page',
                    pageLabel: (index) => `Page ${String(index)}`,
                  }}
                  onChange={({ detail }) => {
                    const target = detail.currentPageIndex;
                    if (target === 1 || availableTokens[target - 2] !== undefined) {
                      setPosition({ ...position, page: target, keepTableDuringLoad: true, tokens: availableTokens });
                    }
                  }}
                />
              }
              empty={
                <Box textAlign="center" variant="strong">
                  {choice === 'all' ? 'No images would be affected' : 'No images match'}
                </Box>
              }
            />
          </div>
        )}
        {result?.text !== undefined && !running && (
          <ExpandableSection headerText="Previewed text">
            <Box variant="pre" nativeAttributes={{ style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }}>
              {layOutLifecyclePolicy(result.text)}
            </Box>
          </ExpandableSection>
        )}
        {query.isSuccess && (
          <Box variant="p">
            A preview changes no image. The emulator keeps it as it ran until a new preview starts, even when the policy
            or the images change.
          </Box>
        )}
      </SpaceBetween>
    </Container>
  );
}
