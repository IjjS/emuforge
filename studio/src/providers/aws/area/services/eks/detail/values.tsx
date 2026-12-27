import type { ClusterStatus } from '@aws-sdk/client-eks';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { StatusIndicatorProps } from '@cloudscape-design/components/status-indicator';

import { CopyValue } from '../../../components/copy-value';
import { ValueText, type ValueKind } from '../../../components/value-text';
import { NONE, StatusText } from '../activity/parts';

// A returned setting as text. What the emulator left out, an explicit false, a zero and an empty list all read apart.

const STATUS: Readonly<Record<ClusterStatus, StatusIndicatorProps.Type>> = {
  ACTIVE: 'success',
  CREATING: 'in-progress',
  UPDATING: 'in-progress',
  DELETING: 'in-progress',
  PENDING: 'pending',
  FAILED: 'error',
};

/** The status as returned. It says nothing about nodes or about whether the cluster can be reached. */
export function ClusterStatusText({ status }: { status: ClusterStatus | undefined }) {
  return <StatusText status={status} typeOf={(each) => STATUS[each] ?? 'info'} />;
}

export function FixedText({ value }: { value: string | number | undefined }) {
  return <ValueText kind="fixed" value={value === undefined ? undefined : String(value)} none={NONE} />;
}

export function SwitchText({ on }: { on: boolean | undefined }) {
  return <FixedText value={on === undefined ? undefined : on ? 'On' : 'Off'} />;
}

interface ListTextProps {
  items: readonly string[] | undefined;
  kind: ValueKind;
  /** Names each value's copy control. Without it the values have none. */
  copyLabel?: string;
}

/** One value a line. Values with a copy control stand apart, so each control reads with its own value. */
export function ListText({ items, kind, copyLabel }: ListTextProps) {
  if (items === undefined) return <>{NONE}</>;
  if (items.length === 0) return <>None</>;
  if (copyLabel !== undefined) {
    return (
      <SpaceBetween size="xxs">
        {items.map((item, index) => (
          <CopyValue key={index} label={`${copyLabel} ${item}`} kind={kind} value={item} />
        ))}
      </SpaceBetween>
    );
  }
  return (
    <>
      {items.map((item, index) => (
        <div key={index}>
          <ValueText kind={kind} value={item} />
        </div>
      ))}
    </>
  );
}
