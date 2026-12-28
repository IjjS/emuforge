import Box from '@cloudscape-design/components/box';
import KeyValuePairs, { type KeyValuePairsProps } from '@cloudscape-design/components/key-value-pairs';
import StatusIndicator, { type StatusIndicatorProps } from '@cloudscape-design/components/status-indicator';
import type { ReactNode } from 'react';

import { ValueText, type ValueKind } from '../../../components/value-text';
import { durationText } from './format';
import { executionPhase, type ExecutionPhase } from './requests';

const PHASE_TYPES: Readonly<Record<ExecutionPhase, StatusIndicatorProps.Type>> = {
  waiting: 'pending',
  running: 'in-progress',
  succeeded: 'success',
  failed: 'error',
  cancelled: 'stopped',
  unknown: 'info',
};

export function StateText({ state, none }: { state: string | undefined; none: ReactNode }) {
  if (!state) return <>{none}</>;
  return (
    <StatusIndicator type={PHASE_TYPES[executionPhase(state)]}>
      <ValueText kind="fixed" value={state} />
    </StatusIndicator>
  );
}

export function NoValue() {
  return <Box color="text-body-secondary">No value returned</Box>;
}

/** A returned text with its white space as it came. */
export function LiteralText({ text, kind = 'text' }: { text: string; kind?: ValueKind }) {
  return (
    <span style={{ whiteSpace: 'pre-wrap' }}>
      <ValueText kind={kind} value={text} />
    </span>
  );
}

/** One returned value. An absent one, an empty one, a zero and a false are each told apart. */
export function Returned({
  value,
  kind = 'fixed',
}: {
  value: string | number | boolean | undefined;
  kind?: ValueKind;
}) {
  if (value === undefined) return <NoValue />;
  if (value === '') return <Box color="text-body-secondary">Empty text</Box>;
  if (typeof value === 'boolean') return <>{value ? 'Yes' : 'No'}</>;
  if (typeof value === 'number') return <ValueText kind="fixed" value={value.toLocaleString('en-US')} />;
  return kind === 'fixed' ? <ValueText kind={kind} value={value} /> : <LiteralText text={value} kind={kind} />;
}

export function Pairs({ items }: { items: KeyValuePairsProps['items'] }) {
  return <KeyValuePairs columns={3} minColumnWidth={200} items={items} />;
}

/** Values that are long and compared whole, an ID or a location, with room for one beside its copy button. */
export function WidePairs({ items }: { items: KeyValuePairsProps['items'] }) {
  return <KeyValuePairs columns={2} minColumnWidth={340} items={items} />;
}

/** The timings that an execution and its runtime statistics both report. */
interface Timings {
  QueryQueueTimeInMillis?: number | undefined;
  ServicePreProcessingTimeInMillis?: number | undefined;
  QueryPlanningTimeInMillis?: number | undefined;
  EngineExecutionTimeInMillis?: number | undefined;
  ServiceProcessingTimeInMillis?: number | undefined;
  TotalExecutionTimeInMillis?: number | undefined;
}

/** The timings in the order a query goes through them. */
export function TimingPairs({ timings }: { timings: Timings }) {
  const items: [string, number | undefined][] = [
    ['Queue time', timings.QueryQueueTimeInMillis],
    ['Preprocessing time', timings.ServicePreProcessingTimeInMillis],
    ['Planning time', timings.QueryPlanningTimeInMillis],
    ['Engine execution time', timings.EngineExecutionTimeInMillis],
    ['Service processing time', timings.ServiceProcessingTimeInMillis],
    ['Total time', timings.TotalExecutionTimeInMillis],
  ];
  return (
    <Pairs items={items.map(([label, millis]) => ({ label, value: <Returned value={durationText(millis)} /> }))} />
  );
}
