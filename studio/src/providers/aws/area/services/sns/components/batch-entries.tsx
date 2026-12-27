import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react';

import {
  NO_ENTRIES,
  withNewEntry,
  type BatchEntry,
  type EntryFaults,
  type PublishField,
  type PublishRules,
} from '../publish-form';
import { MessageFields, type MessageFieldsRef } from './message-fields';

// The entries of a batch (issue 546, R3): each with an ID of its own and the fields of a message, added and removed
// one at a time.

const NO_FAULTS: EntryFaults = { attributes: [] };

type EntryField = { field: 'id' } | PublishField;

interface EntryRef {
  focus: (field: EntryField) => void;
}

interface EntryProps {
  /** The entry's place, from 1. */
  place: number;
  entry: BatchEntry;
  faults: EntryFaults;
  rules: PublishRules;
  onChange: (entry: BatchEntry) => void;
  onRemove: () => void;
  ref: Ref<EntryRef>;
}

function Entry({ place, entry, faults, rules, onChange, onRemove, ref }: EntryProps) {
  const idRef = useRef<InputProps.Ref>(null);
  const messageRef = useRef<MessageFieldsRef>(null);
  useImperativeHandle(
    ref,
    () => ({
      focus: (field) => {
        if (field.field === 'id') {
          idRef.current?.focus();
        } else {
          messageRef.current?.focus(field);
        }
      },
    }),
    [],
  );
  const name = `entry ${String(place)}`;
  const title = `Entry ${String(place)}`;
  return (
    <div role="group" aria-label={title}>
      <Container
        header={
          <Header
            variant="h2"
            actions={
              <Button formAction="none" ariaLabel={`Remove ${name}`} onClick={onRemove}>
                Remove entry
              </Button>
            }
          >
            {title}
          </Header>
        }
      >
        <SpaceBetween size="l">
          <FormField label="Entry ID" description="Use a different ID for each entry." errorText={faults.id}>
            <Input
              ref={idRef}
              value={entry.id}
              invalid={faults.id !== undefined}
              autoComplete={false}
              spellcheck={false}
              onChange={({ detail }) => {
                onChange({ ...entry, id: detail.value });
              }}
            />
          </FormField>
          <MessageFields
            ref={messageRef}
            form={entry.form}
            onChange={(form) => {
              onChange({ ...entry, form });
            }}
            faults={faults}
            rules={rules}
            of={name}
          />
        </SpaceBetween>
      </Container>
    </div>
  );
}

/** What the tab asks of the entries: focus on the field at fault, or on "Add entry" when there is no entry. */
export interface BatchEntriesRef {
  focus: (at: { entry: number; field: EntryField } | 'add') => void;
}

export interface BatchEntriesProps {
  entries: readonly BatchEntry[];
  onChange: (entries: readonly BatchEntry[]) => void;
  /** The messages of the entries, by their place; one that is absent shows none. */
  faults: readonly (EntryFaults | undefined)[];
  /** The batch was submitted without an entry. */
  missing: boolean;
  rules: PublishRules;
  ref: Ref<BatchEntriesRef>;
}

export function BatchEntries({ entries, onChange, faults, missing, rules, ref }: BatchEntriesProps) {
  const places = useRef(new Map<number, EntryRef>());
  const addRef = useRef<ButtonProps.Ref>(null);
  /** Where the focus goes once an added entry is there or a removed one is gone. */
  const focusNext = useRef<number | 'add'>(undefined);
  useImperativeHandle(ref, () => ({
    focus: (at) => {
      if (at === 'add') {
        addRef.current?.focus();
        return;
      }
      const entry = entries[at.entry];
      if (entry !== undefined) {
        places.current.get(entry.key)?.focus(at.field);
      }
    },
  }));
  useLayoutEffect(() => {
    const next = focusNext.current;
    focusNext.current = undefined;
    if (next === 'add') {
      addRef.current?.focus();
    } else if (next !== undefined) {
      places.current.get(next)?.focus({ field: 'id' });
    }
  }, [entries]);

  const handleRemove = (index: number) => {
    const left = entries.filter((_, at) => at !== index);
    focusNext.current = (left[index] ?? left.at(-1))?.key ?? 'add';
    onChange(left);
  };
  const handleAdd = () => {
    const next = withNewEntry(entries);
    focusNext.current = next.at(-1)?.key;
    onChange(next);
  };

  return (
    <SpaceBetween size="l">
      {entries.map((entry, index) => (
        <Entry
          key={entry.key}
          ref={(own) => {
            if (own !== null) {
              places.current.set(entry.key, own);
            }
            return () => {
              places.current.delete(entry.key);
            };
          }}
          place={index + 1}
          entry={entry}
          faults={faults[index] ?? NO_FAULTS}
          rules={rules}
          onChange={(changed) => {
            onChange(entries.map((each) => (each.key === changed.key ? changed : each)));
          }}
          onRemove={() => {
            handleRemove(index);
          }}
        />
      ))}
      <FormField errorText={missing ? NO_ENTRIES : undefined}>
        <SpaceBetween size="xs">
          {entries.length === 0 && <Box color="text-body-secondary">The batch has no entries.</Box>}
          <Button ref={addRef} formAction="none" iconName="add-plus" onClick={handleAdd}>
            Add entry
          </Button>
        </SpaceBetween>
      </FormField>
    </SpaceBetween>
  );
}
