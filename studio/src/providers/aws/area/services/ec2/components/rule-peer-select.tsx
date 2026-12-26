import Box from '@cloudscape-design/components/box';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, useState } from 'react';

import { ChoiceSelect, NOT_IN_LIST } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState } from '../../../components/failure-states';
import type { ChoiceOption, ChoiceSource } from '../../../components/use-paged-choices';
import { useRulePeer } from '../rule-choices';
import { unavailableRead, unavailableReason, useUnavailableChoices } from './ec2-read-unavailable';
import { VolumeFieldFailure } from './volume-read-failure';

interface RulePeerSelectProps<T extends { id: string }> {
  source: ChoiceSource<T>;
  connection: AreaConnection;
  things: string;
  placeholder: string;
  /** The words of an empty list. */
  none: string;
  /** The ID the rule holds now. */
  current: string;
  /** The ID chosen; `current` until another is. */
  value: string;
  /** What to say in place of the choices while a save is in flight. */
  held: string | undefined;
  onChange: (id: string) => void;
}

/** What the opened list told of the rule's own ID, under the rule's ID and connection it was read for. */
interface Listed<T> {
  subject: string;
  item?: T;
  missing: boolean;
}

type Page<T> = Awaited<ReturnType<ChoiceSource<T>['read']>>;

/**
 * The security group or the prefix list a rule names, chosen by ID. The rule's own stays chosen until another is. It
 * is looked up in the list as the field appears, to be named before the list is opened, and is said to be missing once
 * the whole list has been read without it. The lookup and the opened list are one operation: once either is answered
 * with 501, neither asks again until a lost connection is back.
 */
export function RulePeerSelect<T extends { id: string }>({
  source,
  connection,
  things,
  none,
  current,
  value,
  onChange,
  ...words
}: RulePeerSelectProps<T>) {
  const select = useRef<SelectProps.Ref>(null);
  const [chosen, setChosen] = useState<T>();

  // An open list is read again when the connection is lost and when it is back.
  const down = connection.result !== undefined && connection.result.kind !== 'connected';
  const [seenDown, setSeenDown] = useState(down);
  const [changes, setChanges] = useState(0);
  if (down !== seenDown) {
    setSeenDown(down);
    setChanges(changes + 1);
  }

  const { source: available, failure: unavailable } = useUnavailableChoices(
    { ...source, key: [...source.key, changes] },
    connection,
  );
  // Under the source's own key, so what was found stays when the list becomes unavailable.
  const peer = useRulePeer({ ...available, key: source.key }, current, changes, !down && unavailable === undefined);

  // What the list told of the rule's own ID, for as long as the rule names it and the connection stays.
  const subject = JSON.stringify([current, changes]);
  const [told, setTold] = useState<Listed<T>>({ subject, missing: false });
  const listed: Listed<T> = told.subject === subject ? told : { subject, missing: false };

  const read: ChoiceSource<T>['read'] = async (endpoint, text, token, signal) => {
    let item: T | undefined;
    const watch = (page: Page<T>, pageSignal: AbortSignal, further: boolean): Page<T> => {
      item ??= page.items.find(({ id }) => id === current);
      const { next, readNext } = page;
      // As the field ends a list: no token, or a further page that came back empty.
      const end = next === undefined || (further && page.items.length === 0);
      if (!pageSignal.aborted && text === '') {
        setTold(item === undefined ? { subject, missing: end } : { subject, item, missing: false });
      }
      if (next === undefined) return page;
      return {
        ...page,
        readNext: async (at) => watch(await (readNext?.(at) ?? available.read(endpoint, text, next, at)), at, true),
      };
    };
    return watch(await available.read(endpoint, text, token, signal), signal, token !== undefined);
  };

  // The rule names its peer by ID alone: what else is known of it is read.
  const unread = { id: current } as T;
  const own = listed.item ?? peer.item ?? unread;
  const missing = listed.missing || (listed.item === undefined && peer.missing);
  const ownOption = (): ChoiceOption => {
    const option = own === unread ? { value: current, label: current } : source.optionOf(own);
    return missing ? { ...option, description: [option.description, NOT_IN_LIST].filter(Boolean).join(' · ') } : option;
  };
  const shown = value === current ? own : chosen?.id === value ? chosen : ({ id: value } as T);

  let problem;
  if (unavailable !== undefined) {
    const state = readFailureState(unavailable, connection, things);
    problem = (
      <SpaceBetween size="xxs">
        <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
        <Box variant="small">{state.detail}</Box>
      </SpaceBetween>
    );
  } else if (
    peer.failure !== undefined &&
    unavailableRead(peer.failure) === undefined &&
    value === current &&
    own === unread &&
    !missing
  ) {
    problem = (
      <VolumeFieldFailure
        state={readFailureState(peer.failure, connection, things)}
        thing={things}
        onRetry={() => {
          // "Retry" goes away while it reads.
          select.current?.focus();
          peer.retry();
        }}
      />
    );
  }

  return (
    <div>
      <ChoiceSelect<T>
        {...words}
        things={things}
        none={unavailable === undefined ? none : unavailableReason(unavailable)}
        source={{
          ...available,
          // What a list that is unavailable still holds is no answer about the rule's own ID.
          read: unavailable === undefined ? read : available.read,
          optionOf: (choice) => (choice === own ? ownOption() : source.optionOf(choice)),
        }}
        connection={connection}
        triggerVariant="option"
        selectRef={select}
        value={shown}
        onChange={(choice) => {
          if (choice === undefined) return;
          setChosen(choice);
          onChange(choice.id);
        }}
      />
      {/* Always there, so what appears in it is announced. */}
      <div aria-live="polite">{problem !== undefined && <Box padding={{ top: 'xxs' }}>{problem}</Box>}</div>
    </div>
  );
}
