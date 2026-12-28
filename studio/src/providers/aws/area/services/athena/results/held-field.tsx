import FormField from '@cloudscape-design/components/form-field';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { ChoiceSelect, NOT_IN_LIST, optional } from '../../../components/choice-select';
import { nameIdentity } from '../../../components/name-identity';
import type { ChoiceOption, ChoiceSource } from '../../../components/use-paged-choices';
import { AthenaReadFailure } from '../shared/read-failure';
import { useAthenaPage } from '../shared/visit';
import { useSavedChoice, type SavedChoice } from './saved-choice';
import type { Unset } from './settings';

/** A choice as the field shows it, with what the emulator returned for it. The held reference has no item. */
interface Held<T> {
  option: ChoiceOption;
  item?: T;
}

type Page<T> = Awaited<ReturnType<ChoiceSource<T>['read']>>;

function heldPage<T>({ items, next, readNext }: Page<T>, optionOf: (item: T) => ChoiceOption): Page<Held<T>> {
  return {
    items: items.map((item) => ({ option: optionOf(item), item })),
    ...(next !== undefined && { next }),
    ...(readNext !== undefined && { readNext: async (signal) => heldPage(await readNext(signal), optionOf) }),
  };
}

function heldSource<T>(source: ChoiceSource<T>): ChoiceSource<Held<T>> {
  return {
    ...source,
    read: async (endpoint, text, token, signal) =>
      heldPage(await source.read(endpoint, text, token, signal), source.optionOf),
    optionOf: ({ option }) => option,
  };
}

function withoutTags(option: ChoiceOption): ChoiceOption {
  const rest = { ...option };
  delete rest.tags;
  return rest;
}

/** The held reference exactly as it is sent, with what the list says of the choice it names. */
function referenceOption(reference: string, choice: SavedChoice): ChoiceOption {
  const label = reference === '' ? 'Blank' : reference;
  if (choice.state !== 'listed') {
    // No choice of a list has a blank value, and the field's first choice does.
    const own = { value: reference === '' ? 'athena:blank' : reference, label };
    return choice.state === 'missing' ? { ...own, description: NOT_IN_LIST } : own;
  }
  const { option } = choice;
  if (option.value === reference) return option;
  // An alias or an ID: the list marks the key it names, and the field keeps the reference itself.
  return { ...option, label, description: [option.label, option.description].filter(Boolean).join(' · ') };
}

export interface HeldFieldProps<T> {
  label: string;
  description?: string | undefined;
  constraint?: string | undefined;
  error?: string | undefined;
  /** The plural of what is chosen: "buckets". */
  things: string;
  /** The choices. An option's value is the reference to send. */
  source: ChoiceSource<T>;
  /** The reference the form opened with. */
  saved: string | undefined;
  /** The reference to send now, `undefined` for the first choice. */
  value: string | undefined;
  /** Whether a listed choice is the one `reference` names. */
  matches: (item: T, reference: string) => boolean;
  onChange: (value: string | undefined) => void;
  /** The first choice. Without one the field cannot be emptied. */
  unset?: Unset | undefined;
  /** The value names nothing a list could hold, so none is read for it. */
  unlisted?: boolean;
  /** The parent to choose first: "an encryption mode". */
  lockedBy?: string | undefined;
  /** The tags of a choice are too long for the closed field at the narrowest width: only the open list shows them. */
  tagsInListOnly?: boolean;
}

/**
 * One resource of the emulator. The reference a form opened with stays as it is until another resource is chosen, also
 * when the list lacks it or cannot be read. Choosing the resource it names brings back the reference itself.
 */
export function HeldField<T>({
  label,
  description,
  constraint,
  error,
  things,
  source,
  saved,
  value,
  matches,
  onChange,
  unset,
  unlisted = false,
  lockedBy,
  tagsInListOnly = false,
}: HeldFieldProps<T>) {
  const { connection } = useAthenaPage();
  const [picked, setPicked] = useState<{ reference: string; option: ChoiceOption }>();
  const known: SavedChoice | undefined =
    picked !== undefined && picked.reference === value
      ? { state: 'listed', option: picked.option }
      : unlisted
        ? { state: 'missing' }
        : undefined;
  const lookup = useSavedChoice(source, known === undefined && lockedBy === undefined ? value : undefined, matches);
  const choice = known ?? lookup.choice;
  const held = value === undefined ? undefined : referenceOption(value, choice);
  const checking = value !== undefined && lockedBy === undefined && choice.state === 'checking';

  return (
    <SpaceBetween size="s">
      <FormField
        label={label}
        {...optional({
          description,
          constraintText: checking ? `Checking ${nameIdentity(value)}…` : constraint,
          errorText: error,
        })}
      >
        <ChoiceSelect
          source={heldSource(source)}
          connection={connection}
          things={things}
          none={`No ${things} found.`}
          placeholder="Choose one"
          triggerVariant="option"
          fixed={unset?.label}
          fixedDescription={unset?.description}
          lockedBy={lockedBy}
          invalid={error !== undefined}
          value={held && { option: tagsInListOnly ? withoutTags(held) : held }}
          onChange={(next) => {
            if (next?.item === undefined) {
              onChange(undefined);
              return;
            }
            const { item, option } = next;
            const reference = saved !== undefined && !unlisted && matches(item, saved) ? saved : option.value;
            setPicked({ reference, option });
            onChange(reference);
          }}
          onOpen={() => {
            // It may have been made since, in another tab.
            if (known === undefined && choice.state === 'missing') lookup.refresh();
          }}
        />
      </FormField>
      {value !== undefined && lockedBy === undefined && choice.state === 'failed' && (
        <AthenaReadFailure failure={choice.failure} things={things} onRetry={lookup.refresh} />
      )}
    </SpaceBetween>
  );
}
