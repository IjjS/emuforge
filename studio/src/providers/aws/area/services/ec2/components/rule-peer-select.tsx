import { useState } from 'react';

import { NOT_IN_LIST } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import { Ec2ReadSelect } from './ec2-read-choice';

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

/**
 * The security group or the prefix list a rule names, chosen by ID. The rule's own ID stays chosen until another is,
 * said to be missing once the whole list has been read without it.
 */
export function RulePeerSelect<T extends { id: string }>({
  source,
  connection,
  current,
  value,
  onChange,
  ...words
}: RulePeerSelectProps<T>) {
  const [chosen, setChosen] = useState<T>();
  const [listed, setListed] = useState<{ item?: T; missing: boolean }>({ missing: false });

  // An open list is read again when the connection is lost and when it is back.
  const down = connection.result !== undefined && connection.result.kind !== 'connected';
  const [seenDown, setSeenDown] = useState(down);
  const [changes, setChanges] = useState(0);
  if (down !== seenDown) {
    setSeenDown(down);
    setChanges(changes + 1);
  }

  const read: ChoiceSource<T>['read'] = async (endpoint, text, token, signal) => {
    const page = await source.read(endpoint, text, token, signal);
    if (!signal.aborted && text === '') {
      const item = page.items.find(({ id }) => id === current);
      // As the field ends a list: no token, or a further page that came back empty.
      const end = page.next === undefined || (token !== undefined && page.items.length === 0);
      setListed((before) => {
        if (item !== undefined) return { item, missing: false };
        if (token !== undefined && before.item !== undefined) return before;
        return { missing: end };
      });
    }
    return page;
  };

  // The rule names its peer by ID alone: what else is known of it comes from the list.
  const unread = { id: current } as T;
  const own = listed.item ?? unread;
  const shown = value === current ? own : chosen?.id === value ? chosen : ({ id: value } as T);

  return (
    <Ec2ReadSelect<T>
      {...words}
      source={{
        ...source,
        key: [...source.key, changes],
        read,
        optionOf: (choice) =>
          choice === unread
            ? { value: current, label: current, ...(listed.missing ? { description: NOT_IN_LIST } : {}) }
            : source.optionOf(choice),
      }}
      connection={connection}
      triggerVariant="option"
      value={shown}
      onChange={(choice) => {
        if (choice === undefined) return;
        setChosen(choice);
        onChange(choice.id);
      }}
    />
  );
}
