import type { Target } from '@aws-sdk/client-eventbridge';
import Button from '@cloudscape-design/components/button';
import Box from '@cloudscape-design/components/box';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useEffect } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState, ReadFailure, useAnnouncer } from '../../../components/failure-states';
import { ValueText } from '../../../components/value-text';
import type { useRuleTargets } from '../queries';
import { classifyTargetAccess } from '../target-access-identity';
import { targetView } from '../target-view';
import { useOverflowHint } from '../use-overflow-hint';
import { TargetAccessStatus, type TargetAccessVerdict } from './target-access-dialog';

const OVERFLOW_HINT = 'Scroll sideways to see target input, delivery details, and Remove.';
const ACCESS_HINT = 'Scroll sideways to see target input, delivery details, and target actions.';

function InputText({ text }: { text: string | undefined }) {
  return (
    <Box
      variant="pre"
      margin={{ top: 'n', bottom: 'n' }}
      nativeAttributes={{ style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }}
    >
      {text ?? '-'}
    </Box>
  );
}

function TargetInput({ target }: { target: Target }) {
  const { input } = targetView(target);
  return (
    <SpaceBetween size="xxs">
      <ValueText kind="fixed" value={input.label} />
      {input.label === 'Part of the event' && <ValueText kind="text" value={input.path} />}
      {input.label === 'Constant' && <InputText text={input.text} />}
      {input.label === 'Transformed' && (
        <KeyValuePairs
          items={[
            ...(input.paths && Object.keys(input.paths).length > 0
              ? [{ label: 'Input paths', value: <InputText text={JSON.stringify(input.paths, null, 2)} /> }]
              : []),
            { label: 'Input template', value: <InputText text={input.template} /> },
          ]}
        />
      )}
    </SpaceBetween>
  );
}

function targetDetails(target: Target) {
  const { deadLetterArn, retryPolicy, roleArn, messageGroupId } = targetView(target);
  const items = [];
  if (deadLetterArn !== undefined) {
    items.push({ label: 'Dead-letter queue ARN', value: <ValueText kind="address" value={deadLetterArn} /> });
  }
  if (retryPolicy?.MaximumEventAgeInSeconds !== undefined) {
    items.push({
      label: 'Maximum event age (seconds)',
      value: <ValueText kind="fixed" value={String(retryPolicy.MaximumEventAgeInSeconds)} />,
    });
  }
  if (retryPolicy?.MaximumRetryAttempts !== undefined) {
    items.push({
      label: 'Maximum retry attempts',
      value: <ValueText kind="fixed" value={String(retryPolicy.MaximumRetryAttempts)} />,
    });
  }
  if (roleArn !== undefined) items.push({ label: 'Role ARN', value: <ValueText kind="address" value={roleArn} /> });
  if (messageGroupId !== undefined) {
    items.push({ label: 'Message group ID', value: <ValueText kind="name" value={messageGroupId} /> });
  }
  return items;
}

const columns: TableProps.ColumnDefinition<Target>[] = [
  {
    id: 'id',
    header: 'ID',
    isRowHeader: true,
    minWidth: '28ch',
    cell: ({ Id }) => <ValueText kind="name" value={Id} none="-" />,
  },
  { id: 'arn', header: 'ARN', minWidth: '32ch', cell: ({ Arn }) => <ValueText kind="address" value={Arn} none="-" /> },
  { id: 'input', header: 'Receives', cell: (target) => <TargetInput target={target} /> },
];

interface TargetsTableProps {
  connection: AreaConnection;
  targets: ReturnType<typeof useRuleTargets>;
  compact?: boolean;
  removeDisabledReason?: string | undefined;
  onRemove: (id: string) => void;
  onEdit?: (id: string) => void;
  access?: {
    ruleArn: string | undefined;
    disabled: boolean;
    verdict: (id: string, arn: string) => TargetAccessVerdict | undefined;
    onCheck: (id: string, arn: string) => void;
  };
}

export function TargetsTable({
  connection,
  targets,
  compact = false,
  removeDisabledReason,
  onRemove,
  onEdit,
  access,
}: TargetsTableProps) {
  const [announcement, announce] = useAnnouncer();
  const items = targets.value ?? [];
  const { tableSection, showOverflow } = useOverflowHint(!compact && !targets.loading && items.length > 0);
  const failure = targets.failure && readFailureState(targets.failure, connection, 'targets');
  const message = failure?.firstText ?? '';
  const overflowHint = access
    ? ACCESS_HINT
    : onEdit === undefined
      ? OVERFLOW_HINT
      : 'Scroll sideways to see target input, delivery details, Edit, and Remove.';

  useEffect(() => {
    announce(message);
  }, [announce, message]);

  function targetActions({ Id, Arn }: Target) {
    if (Id === undefined) return '-';
    const checkable = access && Arn !== undefined && classifyTargetAccess(access.ruleArn, Arn) !== undefined;
    const verdict = checkable ? access.verdict(Id, Arn) : undefined;
    return (
      <SpaceBetween size="xs">
        {verdict && <TargetAccessStatus verdict={verdict} />}
        {access && !checkable && (
          <Box color="text-body-secondary">This target type does not support access checks in Studio.</Box>
        )}
        <SpaceBetween direction={compact ? 'horizontal' : 'vertical'} size="xs">
          {checkable && (
            <Button
              ariaLabel={`Check access for target ${Id}`}
              disabled={access.disabled}
              onClick={() => access.onCheck(Id, Arn)}
            >
              Check access
            </Button>
          )}
          <SpaceBetween direction="horizontal" size="xs">
            {onEdit && (
              <Button
                ariaLabel={`Edit target ${Id}`}
                disabled={removeDisabledReason !== undefined}
                disabledReason={removeDisabledReason}
                onClick={() => onEdit(Id)}
              >
                Edit
              </Button>
            )}
            <Button
              ariaLabel={`Remove target ${Id}`}
              disabled={removeDisabledReason !== undefined}
              disabledReason={removeDisabledReason}
              onClick={() => onRemove(Id)}
            >
              Remove
            </Button>
          </SpaceBetween>
        </SpaceBetween>
      </SpaceBetween>
    );
  }

  const hasDetails = items.some((target) => targetDetails(target).length > 0);
  const visibleColumns: TableProps.ColumnDefinition<Target>[] = compact
    ? [
        {
          id: 'target',
          header: 'Target',
          isRowHeader: true,
          cell: (target) => {
            const entries = targetDetails(target);
            return (
              <SpaceBetween size="xs">
                <Box variant="strong">
                  <ValueText kind="name" value={target.Id} none="-" />
                </Box>
                <Box color="text-body-secondary">
                  <ValueText kind="address" value={target.Arn} />
                </Box>
                {targetActions(target)}
                <SpaceBetween size="xxs">
                  <Box variant="strong">Receives</Box>
                  <TargetInput target={target} />
                </SpaceBetween>
                {entries.length > 0 && <KeyValuePairs ariaLabel="Delivery details" items={entries} />}
              </SpaceBetween>
            );
          },
        },
      ]
    : [
        ...columns,
        ...(hasDetails
          ? [
              {
                id: 'details',
                header: 'Details',
                cell: (target: Target) => {
                  const entries = targetDetails(target);
                  return entries.length > 0 ? <KeyValuePairs items={entries} /> : '-';
                },
              },
            ]
          : []),
        {
          id: 'actions',
          header: 'Actions',
          minWidth: onEdit === undefined ? 144 : 224,
          cell: targetActions,
        },
      ];

  return (
    <div ref={tableSection}>
      <Table
        ariaLabels={{ tableLabel: showOverflow ? `Targets. ${overflowHint}` : 'Targets' }}
        header={
          <Header variant="h2" description={showOverflow ? overflowHint : undefined}>
            Targets
          </Header>
        }
        items={items}
        trackBy="Id"
        columnDefinitions={visibleColumns}
        cellVerticalAlign="top"
        wrapLines
        loading={targets.loading}
        loadingText="Loading targets"
        empty={
          failure ? (
            <ReadFailure state={failure} onRetry={targets.refresh} />
          ) : (
            <Box textAlign="center" variant="strong">
              No targets
            </Box>
          )
        }
      />
      {announcement}
    </div>
  );
}
