import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useState } from 'react';

import { optional, useChoiceField } from '../../../../components/choice-select';
import { readFailureState } from '../../../../components/failure-states';
import { useHeldChoice } from '../../../../components/held-choice';
import { identityOption } from '../../../../components/name-identity';
import type { ChoiceOption, ChoiceSource } from '../../../../components/use-paged-choices';
import { failureOf, noEndpoint } from '../../../../components/use-token-listing';
import { firehoseRoleChoices, ROLE_GUIDANCE } from '../../choices/common/sources';
import { chosenProps } from './chosen-props';
import type { FieldProps } from './controls';
import type { Change } from './contract';
import { dependent, dependentError, settle, type Dependent } from './dependent';
import { useFields } from './fields-context';
import { choosePlaceholder, NOT_SET } from './options';

/** A choice as its field shows it, with what the emulator returned for it. */
interface Listed<T> {
  option: ChoiceOption;
  item?: T;
}

type ListedPage<T> = Awaited<ReturnType<ChoiceSource<Listed<T>>['read']>>;
type ItemPage<T> = Awaited<ReturnType<ChoiceSource<T>['read']>>;

function listedPage<T>({ items, next, readNext }: ItemPage<T>, optionOf: (item: T) => ChoiceOption): ListedPage<T> {
  return {
    items: items.map((item) => ({ option: optionOf(item), item })),
    ...(next !== undefined && { next }),
    ...(readNext !== undefined && { readNext: async (signal) => listedPage(await readNext(signal), optionOf) }),
  };
}

function listedSource<T>(source: ChoiceSource<T>): ChoiceSource<Listed<T>> {
  return {
    ...source,
    read: async (endpoint, text, token, signal) =>
      listedPage(await source.read(endpoint, text, token, signal), source.optionOf),
    optionOf: ({ option }) => option,
  };
}

const sameValue = <T,>(one: Listed<T>, other: Listed<T>) => one.option.value === other.option.value;

function storedChoice(value: string): Listed<never> {
  return {
    option:
      value === ''
        ? { value, label: 'Blank', description: 'The stream holds an empty value.' }
        : { value, label: value },
  };
}

interface HeldSelectProps<T> {
  path: string;
  label: string;
  /** The plural of what is chosen: "roles". */
  things: string;
  source: ChoiceSource<T>;
  start: string | undefined;
  value: string | undefined;
  /** Offers "Not set". */
  canUnset: boolean;
  /** Nothing is chosen, and "Not set" is not what the developer said. */
  unanswered?: boolean;
  /** The parent to choose first. */
  lockedBy?: string | undefined;
  onChange: (value: string | undefined, item: T | undefined) => void;
}

function HeldSelect<T>({
  path,
  label,
  things,
  source,
  start,
  value,
  canUnset,
  unanswered = false,
  lockedBy,
  onChange,
}: HeldSelectProps<T>) {
  const { connection, errors, pending, bind } = useFields();
  const [picked, setPicked] = useState<Listed<T>>();
  const selected: Listed<T> | undefined =
    value === undefined || picked?.option.value === value
      ? value === undefined
        ? undefined
        : picked
      : storedChoice(value);
  const held = useHeldChoice<Listed<T>>(
    listedSource(source),
    start === undefined ? undefined : storedChoice(start),
    selected,
    sameValue,
  );
  const notSet = canUnset ? NOT_SET : undefined;
  const { choices, fieldRef, items, options, shown, props } = useChoiceField(
    { source: held, connection, things, lockedBy, none: `No ${things} found.` },
    notSet,
  );
  const shownChoice = selected === undefined ? undefined : identityOption(held.optionOf(selected));
  const shownOption = lockedBy === undefined ? (shownChoice ?? (unanswered ? null : (notSet ?? null))) : null;

  return (
    <div ref={fieldRef}>
      <Select
        {...props}
        ref={bind(path)}
        loadingText={`Loading ${things}…`}
        // A 501 has nothing to try again.
        {...(choices.failure?.kind === 'not-implemented' && { recoveryText: '' })}
        options={shown}
        selectedOption={shownOption}
        placeholder={lockedBy === undefined ? choosePlaceholder(label) : `Choose ${lockedBy} first`}
        readOnly={pending}
        invalid={errors[path] !== undefined || unanswered}
        {...chosenProps(shownOption)}
        dropdownRole="dialog"
        onChange={({ detail }: { detail: SelectProps.ChangeDetail }) => {
          const next = detail.selectedOption.value;
          if (!options.some((option) => option.value === next && option.disabled !== true)) return;
          if (next === NOT_SET.value) {
            onChange(undefined, undefined);
            return;
          }
          const choice = items.find(({ option }) => option.value === next);
          if (choice === undefined) return;
          setPicked(choice);
          onChange(choice.option.value, choice.item);
        }}
      />
    </div>
  );
}

export interface HeldFieldProps<T> extends FieldProps {
  things: string;
  source: ChoiceSource<T>;
  start: string | undefined;
  value: string | undefined;
  /** The value sent and what the emulator returned for it; both `undefined` for "Not set". */
  onChange: (value: string | undefined, item: T | undefined) => void;
  /** Offers "Not set", which leaves the member out. */
  optional?: boolean;
}

/** A resource the emulator holds. The value the form opened with stays selected even when the list lacks it. */
export function HeldField<T>({ description, constraint, optional: canUnset = false, ...props }: HeldFieldProps<T>) {
  const { errors } = useFields();
  return (
    <FormField
      label={props.label}
      {...optional({ description, constraintText: constraint, errorText: errors[props.path] })}
    >
      <HeldSelect {...props} canUnset={canUnset} />
    </FormField>
  );
}

type RoleFieldProps = Pick<HeldFieldProps<never>, 'path' | 'description' | 'start' | 'value' | 'optional'> & {
  label?: string;
  onChange: (value: string | undefined) => void;
};

/** A role Firehose can assume, by ARN. */
export function RoleField({ label = 'IAM role', ...props }: RoleFieldProps) {
  const { connection } = useFields();
  return (
    <HeldField
      {...props}
      label={label}
      things="roles"
      constraint={ROLE_GUIDANCE}
      source={firehoseRoleChoices(connection.engineOrigin)}
    />
  );
}

/** Whether the choices hold `value`: every page is read before the answer is no. */
async function holds<T>(source: ChoiceSource<T>, endpoint: string, value: string, signal: AbortSignal) {
  let page = await source.read(endpoint, '', undefined, signal);
  for (;;) {
    if (page.items.some((item) => source.optionOf(item).value === value)) return true;
    const { next, readNext } = page;
    if (next === undefined) return false;
    page = await (readNext?.(signal) ?? source.read(endpoint, '', next, signal));
    // As in the lists of choices, a further page that comes back empty is the end, whatever token it carries.
    if (page.items.length === 0) return false;
  }
}

export interface DependentFieldProps<T> extends FieldProps {
  things: string;
  /** What is chosen with its article: "a log stream". */
  noun: string;
  /** The choices of the present parent. */
  source: ChoiceSource<T>;
  /** The field to choose first ("a log group"), and what it holds as the developer reads it. */
  parent: { noun: string; value: string | undefined };
  start: Dependent;
  value: Dependent;
  /** Runs for a pick and when a check settles: a chain calls `follow` for the levels below in both cases. */
  onChange: Change<Dependent>;
  /** What the emulator returned for a pick, before `onChange` runs. */
  onPick?: (item: T | undefined) => void;
  optional?: boolean;
}

/**
 * A choice within another one. Once the parent changed (`follow`), the value is kept if the new parent holds it and
 * cleared if not, after all of the parent's choices were read. A failed read says nothing about the value: it stays,
 * and cannot be submitted until a retry settles it or the developer picks another.
 */
export function DependentField<T>({
  path,
  label,
  description,
  constraint,
  things,
  noun,
  source,
  parent,
  start,
  value: child,
  onChange,
  onPick,
  optional: canUnset = false,
}: DependentFieldProps<T>) {
  const { connection, errors } = useFields();
  const { endpoint } = source;
  const asked = child.checking === true ? child.value : undefined;
  const check = useQuery({
    queryKey: [...source.key, 'holds', asked, child.scope, endpoint],
    queryFn: ({ signal }) =>
      endpoint === undefined || asked === undefined ? noEndpoint() : holds(source, endpoint, asked, signal),
    enabled: asked !== undefined && endpoint !== undefined,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  const answer = asked !== undefined && check.isSuccess && !check.isFetching ? check.data : undefined;
  const handleAnswer = useEffectEvent((held: boolean) => onChange((latest) => settle(latest, child, held, start)));
  useEffect(() => {
    if (answer !== undefined) handleAnswer(answer);
  }, [answer]);

  const failure =
    asked !== undefined && check.isError && !check.isFetching ? failureOf(check.error, source.operation) : undefined;
  const failed = failure === undefined ? undefined : readFailureState(failure, connection, things.toLowerCase());
  const lost = child.lost === undefined ? undefined : dependentError(child, noun, parent.value);
  const locked = child.scope === undefined;

  return (
    <FormField
      label={label}
      {...optional({
        description,
        constraintText:
          locked && child.value !== undefined ? `The stream holds ${child.value || 'a blank value'}.` : constraint,
        errorText: errors[path] ?? lost,
      })}
    >
      <SpaceBetween size="xs">
        <HeldSelect
          path={path}
          label={label}
          things={things}
          source={source}
          start={child.scope === start.scope ? start.value : undefined}
          value={child.value}
          canUnset={canUnset}
          unanswered={lost !== undefined}
          lockedBy={locked ? parent.noun : undefined}
          onChange={(value, item) => {
            onPick?.(item);
            onChange(({ scope }) => dependent(value, scope));
          }}
        />
        {asked !== undefined && failed === undefined && (
          <Box color="text-status-inactive" nativeAttributes={{ role: 'status' }}>
            {`Checking whether ${parent.value ?? ''} holds ${asked}…`}
          </Box>
        )}
        {failed !== undefined && failure !== undefined && (
          <div role="alert">
            <StatusIndicator type={failed.type}>{failed.first}</StatusIndicator>
            <Box>{failed.detail}</Box>
            {failure.kind !== 'not-implemented' && (
              <Button variant="inline-link" formAction="none" onClick={() => void check.refetch()}>
                Retry
              </Button>
            )}
          </div>
        )}
      </SpaceBetween>
    </FormField>
  );
}
