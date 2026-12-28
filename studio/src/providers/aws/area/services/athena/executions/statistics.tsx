import type { QueryRuntimeStatistics, QueryStage, QueryStagePlanNode } from '@aws-sdk/client-athena';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import TreeView from '@cloudscape-design/components/tree-view';
import { useState } from 'react';

import { AthenaReadFailure } from '../shared/read-failure';
import { bytesText, durationText } from './format';
import { OnDemand } from './on-demand';
import { useQueryRuntimeStatistics } from './reads';
import { unavailableReason } from './unavailable';
import { LiteralText, Pairs, Returned, TimingPairs } from './values';

/** A stage or a plan step with its place in its tree, which is its identity: the emulator may repeat an ID. */
interface Placed<T> {
  place: string;
  value: T;
  children: Placed<T>[];
}

function placed<T>(value: T, childrenOf: (value: T) => readonly T[] | undefined, place = '0'): Placed<T> {
  const children = (childrenOf(value) ?? []).map((child, at) => placed(child, childrenOf, `${place}.${String(at)}`));
  return { place, value, children };
}

const flat = <T,>(root: Placed<T>): Placed<T>[] => [root, ...root.children.flatMap(flat)];

/** The items of a tree that are open: all of them, until one is closed. */
function useOpenItems<T>(items: readonly Placed<T>[]) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  return {
    open: items.filter(({ place, children }) => children.length > 0 && !closed.has(place)),
    toggle: (place: string, expanded: boolean) =>
      setClosed((before) => {
        const next = new Set(before);
        if (expanded) next.delete(place);
        else next.add(place);
        return next;
      }),
  };
}

type PlacedStage = Placed<QueryStage>;
type PlacedStep = Placed<QueryStagePlanNode>;

const stageId = ({ place, value: { StageId } }: PlacedStage) =>
  StageId === undefined ? `at position ${place}` : String(StageId);
const stageName = (stage: PlacedStage) => `Stage ${stageId(stage)}`;

const STAGE_COLUMNS: TableProps.ColumnDefinition<PlacedStage>[] = [
  { id: 'stage', header: 'Stage', isRowHeader: true, minWidth: '20ch', cell: stageName },
  { id: 'state', header: 'State', minWidth: '18ch', cell: ({ value }) => <Returned value={value.State} /> },
  {
    id: 'time',
    header: 'Execution time',
    minWidth: '18ch',
    cell: ({ value }) => <Returned value={durationText(value.ExecutionTime)} />,
  },
  {
    id: 'input-rows',
    header: 'Input rows',
    minWidth: '18ch',
    cell: ({ value }) => <Returned value={value.InputRows} />,
  },
  {
    id: 'input-bytes',
    header: 'Input data',
    minWidth: '18ch',
    cell: ({ value }) => <Returned value={bytesText(value.InputBytes)} />,
  },
  {
    id: 'output-rows',
    header: 'Output rows',
    minWidth: '18ch',
    cell: ({ value }) => <Returned value={value.OutputRows} />,
  },
  {
    id: 'output-bytes',
    header: 'Output data',
    minWidth: '18ch',
    cell: ({ value }) => <Returned value={bytesText(value.OutputBytes)} />,
  },
];

function StagePlan({ stage }: { stage: PlacedStage }) {
  const { QueryStagePlan: plan } = stage.value;
  const root = plan && placed(plan, ({ Children }) => Children);
  const steps = useOpenItems(root === undefined ? [] : flat(root));
  if (root === undefined) return null;
  const stepName = ({ value }: PlacedStep) => value.Name || 'Unnamed step';
  return (
    <SpaceBetween size="xs">
      <Header variant="h3">{`Plan of stage ${stageId(stage)}`}</Header>
      <TreeView
        ariaLabel={`Plan of stage ${stageId(stage)}`}
        items={[root]}
        getItemId={({ place }) => place}
        getItemChildren={({ children }) => children}
        expandedItems={steps.open.map(({ place }) => place)}
        onItemToggle={({ detail }) => steps.toggle(detail.id, detail.expanded)}
        connectorLines="vertical"
        i18nStrings={{
          expandButtonLabel: (step) => `Expand ${stepName(step)}`,
          collapseButtonLabel: (step) => `Collapse ${stepName(step)}`,
        }}
        renderItem={(step) => ({
          content: stepName(step),
          announcementLabel: stepName(step),
          secondaryContent: (
            <>
              {step.value.Identifier !== undefined && <LiteralText text={step.value.Identifier} />}
              {step.value.RemoteSources !== undefined && step.value.RemoteSources.length > 0 && (
                <Box color="text-body-secondary">Remote sources: {step.value.RemoteSources.join(', ')}</Box>
              )}
            </>
          ),
        })}
      />
    </SpaceBetween>
  );
}

function Stages({ output }: { output: QueryStage }) {
  const root = placed(output, ({ SubStages }) => SubStages);
  const stages = flat(root);
  const { open, toggle } = useOpenItems(stages);
  return (
    <SpaceBetween size="l">
      <Table
        variant="embedded"
        ariaLabels={{
          tableLabel: 'Stages',
          expandButtonLabel: (stage) => `Expand ${stageName(stage)}`,
          collapseButtonLabel: (stage) => `Collapse ${stageName(stage)}`,
        }}
        header={<Header variant="h3">Stages</Header>}
        items={[root]}
        trackBy="place"
        columnDefinitions={STAGE_COLUMNS}
        wrapLines
        expandableRows={{
          getItemChildren: ({ children }) => children,
          isItemExpandable: ({ children }) => children.length > 0,
          expandedItems: open,
          onExpandableItemToggle: ({ detail }) => toggle(detail.item.place, detail.expanded),
        }}
      />
      {stages.map((stage) => (
        <StagePlan key={stage.place} stage={stage} />
      ))}
    </SpaceBetween>
  );
}

function Statistics({ statistics }: { statistics: QueryRuntimeStatistics }) {
  const { Timeline: timeline, Rows: counters, OutputStage: output } = statistics;
  return (
    <SpaceBetween size="l">
      <SpaceBetween size="xs">
        <Header variant="h3">Timeline</Header>
        {timeline === undefined ? <Returned value={undefined} /> : <TimingPairs timings={timeline} />}
      </SpaceBetween>
      <SpaceBetween size="xs">
        <Header variant="h3">Rows and data</Header>
        {counters === undefined ? (
          <Returned value={undefined} />
        ) : (
          <Pairs
            items={[
              { label: 'Input rows', value: <Returned value={counters.InputRows} /> },
              { label: 'Input data', value: <Returned value={bytesText(counters.InputBytes)} /> },
              { label: 'Output rows', value: <Returned value={counters.OutputRows} /> },
              { label: 'Output data', value: <Returned value={bytesText(counters.OutputBytes)} /> },
            ]}
          />
        )}
      </SpaceBetween>
      {output === undefined ? (
        <SpaceBetween size="xs">
          <Header variant="h3">Stages</Header>
          <Returned value={undefined} />
        </SpaceBetween>
      ) : (
        <Stages output={output} />
      )}
    </SpaceBetween>
  );
}

export function RuntimeStatistics({ id, pending }: { id: string; pending: boolean }) {
  const [open, setOpen] = useState(false);
  const { value, failure, loading, reading, refresh } = useQueryRuntimeStatistics(id, pending, open);
  const unavailable = unavailableReason(failure);
  return (
    <OnDemand
      title="Runtime statistics"
      what="runtime statistics"
      closed="The timeline, row counts and stages of this execution are read when you show them."
      open={open}
      onToggle={setOpen}
      actions={
        <Button
          iconName="refresh"
          ariaLabel="Refresh runtime statistics"
          loading={reading && !loading}
          loadingText="Refreshing runtime statistics"
          disabled={unavailable !== undefined}
          disabledReason={unavailable}
          onClick={refresh}
        />
      }
    >
      {loading && (
        <Box nativeAttributes={{ role: 'status' }}>
          <StatusIndicator type="loading">Loading runtime statistics…</StatusIndicator>
        </Box>
      )}
      {failure !== undefined && <AthenaReadFailure failure={failure} things="runtime statistics" onRetry={refresh} />}
      {value !== undefined && <Statistics statistics={value} />}
    </OnDemand>
  );
}
