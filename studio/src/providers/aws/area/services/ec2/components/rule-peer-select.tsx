import Box from '@cloudscape-design/components/box';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { ChoiceSelect, NOT_IN_LIST } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState, type ReadFailureState } from '../../../components/failure-states';
import type { ChoiceOption, ChoiceSource } from '../../../components/use-paged-choices';
import { useRulePeer } from '../rule-choices';
import { unavailableRead, unavailableReason, useUnavailableChoices } from './ec2-read-unavailable';
import { volumeOutage } from './volume-outage';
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

/** What the opened list told of the ID looked for, under that ID and the connection it was read for. */
interface Listed<T> {
  subject: string;
  item?: T;
  missing: boolean;
}

type Page<T> = Awaited<ReturnType<ChoiceSource<T>['read']>>;

/** The opened list of a selector inside `container`, or `undefined` while none is open. */
// eslint-disable-next-line react-refresh/only-export-components -- the editor around the field asks what the field does
export function openedList(container: Element | null | undefined): HTMLElement | undefined {
  // The button alone: the list's text field says it is expanded always.
  const id = container?.querySelector('button[aria-haspopup][aria-expanded="true"]')?.getAttribute('aria-controls');
  return (id == null ? null : document.getElementById(id)) ?? undefined;
}

/** Why the list cannot be read, for as long as nothing at the field can change it. */
function Unreadable({ state }: { state: ReadFailureState }) {
  return (
    <SpaceBetween size="xxs">
      <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
      <Box variant="small">{state.detail}</Box>
    </SpaceBetween>
  );
}

/**
 * The security group or the prefix list a rule names, chosen by ID. The rule's own stays chosen until another is. It
 * is looked up in the list as the field appears, to be named before the list is opened, and is said to be missing once
 * the whole list has been read without it. The lookup and the opened list are one operation: once either is answered
 * with 501, neither asks again until a lost connection is back. While the connection is lost the field keeps the ID
 * chosen, cannot be opened and asks nothing; once it is back that ID is looked up again. Focus stays at the field
 * through both, so the dialog around it keeps its keys.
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

  // The ID to look up: the rule's own, or the one chosen in its place before a connection was lost.
  const [kept, setKept] = useState<string>();
  const sought = kept ?? current;

  // What was read before the connection was lost, and what still arrives of it, says nothing of the emulator now.
  const outage = volumeOutage(connection, things);
  const down = outage !== undefined;
  const [seenDown, setSeenDown] = useState(down);
  const [changes, setChanges] = useState(0);
  if (down !== seenDown) {
    setSeenDown(down);
    setChanges(changes + 1);
    setKept(value === current ? undefined : value);
    setChosen(undefined);
  }

  // Another control stands in the field while the connection is lost: focus that went with the last one moves to it.
  const focused = useRef(false);
  useLayoutEffect(() => {
    if (focused.current) select.current?.focus();
  }, [down]);

  // "Load more" goes while it reads. Focus that went with a control of the opened list moves to the list's own text
  // field, where the arrows and Esc are the list's: from the page's body they would reach nothing.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = root.current;
    if (container === null) return;
    const observer = new MutationObserver(() => {
      if (document.activeElement !== null && document.activeElement !== document.body) return;
      openedList(container)?.querySelector('input')?.focus({ preventScroll: true });
    });
    observer.observe(container, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  const { source: available, failure: unavailable } = useUnavailableChoices(source, connection);
  // Under the source's own key, so what was found stays when the list becomes unavailable.
  const peer = useRulePeer({ ...available, key: source.key }, sought, changes, !down && unavailable === undefined);

  // What the list told of the ID looked up, for as long as it is that one and the connection stays.
  const subject = JSON.stringify([sought, changes]);
  const [told, setTold] = useState<Listed<T>>({ subject, missing: false });
  const listed: Listed<T> = told.subject === subject ? told : { subject, missing: false };

  const read: ChoiceSource<T>['read'] = async (endpoint, text, token, signal) => {
    let item: T | undefined;
    const watch = (page: Page<T>, pageSignal: AbortSignal, further: boolean): Page<T> => {
      item ??= page.items.find(({ id }) => id === sought);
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

  // The ID is known alone: what else is known of it is read.
  const unread = { id: sought } as T;
  const own = listed.item ?? peer.item ?? unread;
  const missing = listed.missing || (listed.item === undefined && peer.missing);
  const ownOption = (): ChoiceOption => {
    const option = own === unread ? { value: sought, label: sought } : source.optionOf(own);
    return missing ? { ...option, description: [option.description, NOT_IN_LIST].filter(Boolean).join(' · ') } : option;
  };
  const shown = value === sought ? own : chosen?.id === value ? chosen : ({ id: value } as T);

  let problem;
  if (outage !== undefined) {
    // The editor's own message above the fields leads to "Connection status".
    problem = <Unreadable state={outage} />;
  } else if (unavailable !== undefined) {
    problem = <Unreadable state={readFailureState(unavailable, connection, things)} />;
  } else if (
    peer.failure !== undefined &&
    unavailableRead(peer.failure) === undefined &&
    value === sought &&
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
    <div
      ref={root}
      onKeyDown={(event) => {
        // The list closes on Esc from its text field alone; from its buttons the key would close the dialog around it.
        if (event.key !== 'Escape' || openedList(root.current) === undefined) return;
        event.stopPropagation();
        select.current?.focus();
      }}
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={({ target }) => {
        // Still the active element when it is the window that lost focus.
        focused.current = target === document.activeElement;
      }}
    >
      {down ? (
        // Read-only, not disabled: a disabled control cannot hold focus.
        <Select ref={select} readOnly selectedOption={{ value, label: value }} options={[]} />
      ) : (
        <ChoiceSelect<T>
          {...words}
          things={things}
          none={unavailable === undefined ? none : unavailableReason(unavailable)}
          source={{
            ...available,
            // What a list that is unavailable still holds is no answer about the ID looked up.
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
      )}
      {/* Always there, so what appears in it is announced. */}
      <div aria-live="polite">{problem !== undefined && <Box padding={{ top: 'xxs' }}>{problem}</Box>}</div>
    </div>
  );
}
