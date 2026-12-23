import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { useLayoutEffect, useRef, useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { ValueText } from '../../../components/value-text';
import { CloudFrontReadFailure } from '../list/read-failure';
import { MAX_CLOUDFRONT_TAGS, TAG_LIMIT_MESSAGE } from '../tag-fields/validation';
import { DETAIL_OPERATIONS, type DistributionTag } from './api';
import type { DetailAction } from './detail-action-dialog';
import type { useDistributionMonitoring, useDistributionTags } from './queries';

interface SectionProps {
  connection: AreaConnection;
  writable: boolean;
  unavailable: ReadonlySet<string>;
  onAction: (action: DetailAction) => void;
}

function unavailableReason(operation: string, unavailable: ReadonlySet<string>) {
  return unavailable.has(operation) ? `${operation} is not implemented by the emulator.` : undefined;
}

export function DistributionTags({
  arn,
  read,
  connection,
  writable,
  unavailable,
  onAction,
}: SectionProps & { arn: string | undefined; read: ReturnType<typeof useDistributionTags> }) {
  const tags = read.value;
  const hasTags = tags !== undefined && tags.length > 0;
  const showTagActions = writable && hasTags;
  const tagSection = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);

  useLayoutEffect(() => {
    const section = tagSection.current;
    if (!section || !hasTags) return;

    // Leave room for the value beside the 24ch key and the 16ch actions column.
    const measure = () => setNarrow(section.clientWidth < 480);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(section);
    return () => observer.disconnect();
  }, [hasTags]);

  const saveUnavailable = unavailableReason(DETAIL_OPERATIONS.saveTag, unavailable);
  const removeUnavailable = unavailableReason(DETAIL_OPERATIONS.removeTag, unavailable);
  const addUnavailable =
    saveUnavailable ?? (tags && tags.length >= MAX_CLOUDFRONT_TAGS ? TAG_LIMIT_MESSAGE : undefined);
  const header = (
    <Header
      variant="h2"
      actions={
        writable &&
        tags !== undefined && (
          <Button
            disabled={addUnavailable !== undefined}
            disabledReason={addUnavailable}
            onClick={() => onAction({ kind: 'add-tag' })}
          >
            Add tag
          </Button>
        )
      }
    >
      Tags
    </Header>
  );

  if (tags === undefined) {
    return (
      <Container header={header}>
        {!arn ? (
          <Box>Could not load tags. The distribution ARN was not returned.</Box>
        ) : read.failure === undefined ? (
          <StatusIndicator type="loading">Loading tags…</StatusIndicator>
        ) : (
          <CloudFrontReadFailure
            failure={read.failure}
            connection={connection}
            resource="tags"
            onRetry={read.refresh}
          />
        )}
      </Container>
    );
  }

  const tagActions = (tag: DistributionTag) => (
    <SpaceBetween size="xs" direction={narrow ? 'horizontal' : 'vertical'}>
      <Button
        {...(narrow ? { variant: 'icon', iconName: 'edit' } : { variant: 'inline-link' })}
        ariaLabel={`Edit tag ${nameIdentity(tag.key)}`}
        disabled={saveUnavailable !== undefined}
        disabledReason={saveUnavailable}
        onClick={() => onAction({ kind: 'edit-tag', tag })}
      >
        {!narrow && 'Edit tag'}
      </Button>
      <Button
        {...(narrow ? { variant: 'icon', iconName: 'remove' } : { variant: 'inline-link' })}
        ariaLabel={`Remove tag ${nameIdentity(tag.key)}`}
        disabled={removeUnavailable !== undefined}
        disabledReason={removeUnavailable}
        onClick={() => onAction({ kind: 'remove-tag', tag })}
      >
        {!narrow && 'Remove tag'}
      </Button>
    </SpaceBetween>
  );

  return (
    <div ref={tagSection}>
      <Table
        ariaLabels={{ tableLabel: 'Tags' }}
        header={header}
        items={tags}
        trackBy="key"
        wrapLines
        cellVerticalAlign="top"
        contentDensity={narrow ? 'compact' : 'comfortable'}
        empty={<Box textAlign="center">No tags for this distribution.</Box>}
        columnDefinitions={[
          {
            id: 'key',
            header: 'Key',
            minWidth: '24ch',
            maxWidth: narrow ? '29ch' : 'none',
            cell: ({ key }) => <NameText name={key} />,
          },
          {
            id: 'value',
            header: 'Value',
            maxWidth: narrow ? '13ch' : '48ch',
            cell: (tag) => {
              const value = (
                <ValueText kind="text" value={tag.value} none={tag.value === undefined ? '-' : undefined} />
              );
              return showTagActions && narrow ? (
                <SpaceBetween size="xs">
                  {value}
                  {tagActions(tag)}
                </SpaceBetween>
              ) : (
                value
              );
            },
          },
          ...(showTagActions && !narrow
            ? [{ id: 'actions', header: 'Actions', width: '16ch', minWidth: '16ch', cell: tagActions }]
            : []),
        ]}
      />
    </div>
  );
}

export function DistributionMonitoring({
  read,
  connection,
  writable,
  unavailable,
  onAction,
}: SectionProps & { read: ReturnType<typeof useDistributionMonitoring> }) {
  const monitoring = read.value;
  const hasSubscription = monitoring?.found === true;
  const operation = hasSubscription ? DETAIL_OPERATIONS.deleteMonitoring : DETAIL_OPERATIONS.createMonitoring;
  const reason = unavailableReason(operation, unavailable);
  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            writable &&
            monitoring !== undefined && (
              <Button
                disabled={reason !== undefined}
                disabledReason={reason}
                onClick={() => onAction({ kind: hasSubscription ? 'delete-monitoring' : 'create-monitoring' })}
              >
                {hasSubscription ? 'Remove subscription' : 'Create subscription'}
              </Button>
            )
          }
        >
          Monitoring subscription
        </Header>
      }
    >
      {monitoring === undefined ? (
        read.failure === undefined ? (
          <StatusIndicator type="loading">Loading monitoring subscription…</StatusIndicator>
        ) : (
          <CloudFrontReadFailure
            failure={read.failure}
            connection={connection}
            resource="monitoring subscription"
            onRetry={read.refresh}
          />
        )
      ) : monitoring.found ? (
        <KeyValuePairs
          items={[{ label: 'Status', value: <ValueText kind="fixed" value={monitoring.status} none="-" /> }]}
        />
      ) : (
        <Box>No monitoring subscription for this distribution.</Box>
      )}
    </Container>
  );
}
