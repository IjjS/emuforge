import AttributeEditor from '@cloudscape-design/components/attribute-editor';
import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Checkbox from '@cloudscape-design/components/checkbox';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useLayoutEffect, useRef, type ReactNode } from 'react';

import { NOT_SET } from '../results/settings';
import type { Entry, RowErrors, Rows } from './collections';

const replaceAt = <T,>(rows: readonly T[], at: number, row: T): T[] =>
  rows.map((each, index) => (index === at ? row : each));
const without = <T,>(rows: readonly T[], at: number): T[] => rows.filter((_, index) => index !== at);

interface CollectionProps<T> {
  /** What is sent, as a title: "Spark properties". */
  title: string;
  kind: 'map' | 'list';
  value: Rows<T>;
  onChange: (value: Rows<T>) => void;
  /** The rows, drawn while the collection is sent. */
  children: (rows: readonly T[], onChange: (rows: readonly T[]) => void) => ReactNode;
}

/** A map or a list that can be left out, sent empty or sent with rows. */
export function Collection<T>({ title, kind, value, onChange, children }: CollectionProps<T>) {
  return (
    <div role="group" aria-label={title}>
      <SpaceBetween size="s">
        <Checkbox
          checked={value.sent}
          description={value.sent ? `Without rows, an empty ${kind} is sent.` : NOT_SET.description}
          onChange={({ detail }) => onChange({ ...value, sent: detail.checked })}
        >
          {title}
        </Checkbox>
        {value.sent && children(value.rows, (rows) => onChange({ ...value, rows }))}
      </SpaceBetween>
    </div>
  );
}

interface EntryRowsProps {
  rows: readonly Entry[];
  errors?: RowErrors | undefined;
  onChange: (rows: Entry[]) => void;
  /** What one row is: "property". */
  noun: string;
}

/** The keys and values of a map, exactly as typed. */
export function EntryRows({ rows, errors, onChange, noun }: EntryRowsProps) {
  const items = rows.map((row, index) => ({ ...row, index }));
  return (
    <AttributeEditor
      items={items}
      addButtonText={`Add ${noun}`}
      removeButtonText="Remove"
      removeButtonAriaLabel={({ index }) => `Remove ${noun} ${String(index + 1)}`}
      onAddButtonClick={() => onChange([...rows, { key: '', value: '' }])}
      onRemoveButtonClick={({ detail }) => onChange(without(rows, detail.itemIndex))}
      definition={[
        {
          label: 'Key',
          errorText: (_, index) => errors?.[index],
          control: ({ key, value }, index) => (
            <Input
              value={key}
              autoComplete={false}
              spellcheck={false}
              onChange={({ detail }) => onChange(replaceAt(rows, index, { key: detail.value, value }))}
            />
          ),
        },
        {
          label: 'Value',
          control: ({ key, value }, index) => (
            <Input
              value={value}
              autoComplete={false}
              spellcheck={false}
              onChange={({ detail }) => onChange(replaceAt(rows, index, { key, value: detail.value }))}
            />
          ),
        },
      ]}
    />
  );
}

interface TextRowsProps {
  rows: readonly string[];
  onChange: (rows: string[]) => void;
}

/** A list of texts in the order they are sent, exactly as typed. */
export function TextRows({ rows, onChange }: TextRowsProps) {
  return (
    <AttributeEditor
      items={rows.map((text, index) => ({ text, index }))}
      addButtonText="Add value"
      removeButtonText="Remove"
      removeButtonAriaLabel={({ index }) => `Remove value ${String(index + 1)}`}
      empty="An empty list is sent."
      onAddButtonClick={() => onChange([...rows, ''])}
      onRemoveButtonClick={({ detail }) => onChange(without(rows, detail.itemIndex))}
      definition={[
        {
          label: 'Value',
          control: ({ text }, index) => (
            <Input
              value={text}
              autoComplete={false}
              spellcheck={false}
              onChange={({ detail }) => onChange(replaceAt(rows, index, detail.value))}
            />
          ),
        },
      ]}
    />
  );
}

interface RowGroupsProps<T> {
  rows: readonly T[];
  onChange: (rows: readonly T[]) => void;
  /** What one row is: "classification". */
  noun: string;
  /** A row as "Add" makes it. */
  blank: () => T;
  children: (row: T, onChange: (row: T) => void, index: number) => ReactNode;
}

/** Rows that hold rows of their own, numbered in the order they are sent. What a row holds is set in under its title. */
export function RowGroups<T>({ rows, onChange, noun, blank, children }: RowGroupsProps<T>) {
  const groups = useRef(new Map<number, HTMLDivElement>());
  const removes = useRef(new Map<number, ButtonProps.Ref>());
  const add = useRef<ButtonProps.Ref>(null);
  /** What to focus once the rows are drawn: the first field of an added row, or what follows a removed one. */
  const next = useRef<{ at: number; added: boolean }>(undefined);

  useLayoutEffect(() => {
    if (next.current === undefined) return;
    const { at, added } = next.current;
    next.current = undefined;
    if (added) groups.current.get(at)?.querySelector('input')?.focus();
    else (removes.current.get(at) ?? add.current)?.focus();
  }, [rows.length]);

  return (
    <SpaceBetween size="l">
      {rows.map((row, index) => {
        const name = `${noun} ${String(index + 1)}`;
        const title = `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
        return (
          <div
            // A row is its place: it has no other identity, and what it holds is kept above.
            key={index}
            role="group"
            aria-label={title}
            ref={(group) => {
              if (group === null) groups.current.delete(index);
              else groups.current.set(index, group);
            }}
          >
            <SpaceBetween size="s">
              <SpaceBetween direction="horizontal" size="s" alignItems="center">
                <Box variant="strong">{title}</Box>
                <Button
                  ref={(button) => {
                    if (button === null) removes.current.delete(index);
                    else removes.current.set(index, button);
                  }}
                  formAction="none"
                  onClick={() => {
                    next.current = { at: index, added: false };
                    onChange(without(rows, index));
                  }}
                >
                  {`Remove ${name}`}
                </Button>
              </SpaceBetween>
              <Box padding={{ left: 'l' }}>
                {children(row, (changed) => onChange(replaceAt(rows, index, changed)), index)}
              </Box>
            </SpaceBetween>
          </div>
        );
      })}
      <Button
        ref={add}
        formAction="none"
        onClick={() => {
          next.current = { at: rows.length, added: true };
          onChange([...rows, blank()]);
        }}
      >
        {`Add ${noun}`}
      </Button>
    </SpaceBetween>
  );
}
