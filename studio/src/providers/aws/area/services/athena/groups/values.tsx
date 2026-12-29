import Box from '@cloudscape-design/components/box';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import KeyValuePairs, { type KeyValuePairsProps } from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useState, type ReactNode } from 'react';

import { CopyValue } from '../../../components/copy-value';
import { ValueText, type ValueKind } from '../../../components/value-text';

// How a group's settings are shown. What the emulator left out, what it returned blank or empty, `false` and 0 are
// each said in their own words.

function Aside({ children }: { children: string }) {
  return (
    <Box variant="span" color="text-body-secondary">
      {children}
    </Box>
  );
}

const ABSENT = <Aside>No value returned</Aside>;

/** A returned text, character for character. `copy` is its name on a copy control. */
export function TextValue({ value, kind, copy }: { value: string | undefined; kind: ValueKind; copy?: string }) {
  if (value === undefined) return ABSENT;
  if (value === '') return <Aside>Empty text</Aside>;
  return (
    <span style={{ whiteSpace: 'pre-wrap' }}>
      {copy === undefined ? (
        <ValueText kind={kind} value={value} />
      ) : (
        <CopyValue label={copy} kind={kind} value={value} />
      )}
    </span>
  );
}

export function Pairs({ items }: { items: KeyValuePairsProps.Item[] }) {
  return <KeyValuePairs columns={3} minColumnWidth={200} items={items} />;
}

/** A structure of the configuration: `children` shows its members, once it has any. */
export function Stated<T extends object>({
  value,
  children,
}: {
  value: T | undefined;
  children: (value: T) => ReactNode;
}) {
  if (value === undefined) return ABSENT;
  const isEmpty = Object.values(value).every((member) => member === undefined);
  return isEmpty ? <Aside>Returned without settings</Aside> : children(value);
}

export function Structure<T extends object>({
  title,
  ...stated
}: {
  title: string;
  value: T | undefined;
  children: (value: T) => ReactNode;
}) {
  return (
    <SpaceBetween size="xs">
      <Box variant="h3">{title}</Box>
      <Stated {...stated} />
    </SpaceBetween>
  );
}

type Entry<T> = [key: string, value: T];

/** A map as rows. An empty one is said to be empty. */
export function Entries<T>({
  title,
  value,
  children,
}: {
  title: string;
  value: Record<string, T> | undefined;
  children: (value: T) => ReactNode;
}) {
  if (value === undefined) return ABSENT;
  const entries = Object.entries(value);
  if (entries.length === 0) return <Aside>Empty map</Aside>;
  const columns: TableProps.ColumnDefinition<Entry<T>>[] = [
    {
      id: 'key',
      header: 'Key',
      isRowHeader: true,
      minWidth: '16ch',
      cell: ([key]) => <TextValue kind="name" value={key} />,
    },
    { id: 'value', header: 'Value', minWidth: '16ch', cell: ([, item]) => children(item) },
  ];
  return (
    <Table
      variant="embedded"
      ariaLabels={{ tableLabel: title }}
      items={entries}
      trackBy={([key]) => key}
      columnDefinitions={columns}
      wrapLines
    />
  );
}

/** A list in its order. An empty one is said to be empty. */
export function Items<T>({ value, children }: { value: readonly T[] | undefined; children: (item: T) => ReactNode }) {
  if (value === undefined) return ABSENT;
  if (value.length === 0) return <Aside>Empty list</Aside>;
  return (
    <ol>
      {value.map((item, at) => (
        <li key={at}>{children(item)}</li>
      ))}
    </ol>
  );
}

/**
 * Content that can be sensitive. It is not on the page until it is asked for. Without `size` there is nothing to
 * conceal, and what is said in its place is shown at once.
 */
export function Concealed({
  title,
  size,
  children,
}: {
  title: string;
  /** How many entries there are, or `true` for a text. */
  size: number | boolean | undefined;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!size) return <Pairs items={[{ label: title, value: children }]} />;
  const entries = size === 1 ? '1 entry' : `${String(size)} entries`;
  return (
    <ExpandableSection
      headerText={size === true ? title : `${title} (${entries})`}
      expanded={expanded}
      onChange={({ detail }) => setExpanded(detail.expanded)}
    >
      {expanded && children}
    </ExpandableSection>
  );
}

const sizeOf = (map: object | undefined) => map && Object.keys(map).length;

export function ConcealedMap<T>(props: {
  title: string;
  value: Record<string, T> | undefined;
  children: (value: T) => ReactNode;
}) {
  return (
    <Concealed title={props.title} size={sizeOf(props.value)}>
      <Entries {...props} />
    </Concealed>
  );
}
