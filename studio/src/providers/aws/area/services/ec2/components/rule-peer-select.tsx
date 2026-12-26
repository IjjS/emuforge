import { useState } from 'react';

import { NOT_IN_LIST } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import type { ChoiceOption, ChoiceSource } from '../../../components/use-paged-choices';
import { useRulePeer, type PeerReader } from '../rule-choices';
import { Ec2ReadSelect } from './ec2-read-choice';

const NAME_UNREAD = 'Its name could not be read.';

interface RulePeerSelectProps<T extends { id: string }> {
  source: ChoiceSource<T>;
  /** Reads what the rule's own ID names. */
  readPeer: PeerReader<T>;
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

/** What the list told of the rule's own ID, under the rule's ID and connection it was read for. */
interface Listed<T> {
  subject: string;
  item?: T;
  missing: boolean;
}

/**
 * The security group or the prefix list a rule names, chosen by ID. The rule's own stays chosen until another is, with
 * its name read by its ID before the list is opened, and is said to be missing once the whole list has been read
 * without it.
 */
export function RulePeerSelect<T extends { id: string }>({
  source,
  readPeer,
  connection,
  current,
  value,
  onChange,
  ...words
}: RulePeerSelectProps<T>) {
  const [chosen, setChosen] = useState<T>();

  // An open list is read again when the connection is lost and when it is back.
  const down = connection.result !== undefined && connection.result.kind !== 'connected';
  const [seenDown, setSeenDown] = useState(down);
  const [changes, setChanges] = useState(0);
  if (down !== seenDown) {
    setSeenDown(down);
    setChanges(changes + 1);
  }

  // What the list told of the rule's own ID, for as long as the rule names it and the connection stays.
  const subject = JSON.stringify([current, changes]);
  const [told, setTold] = useState<Listed<T>>({ subject, missing: false });
  const listed: Listed<T> = told.subject === subject ? told : { subject, missing: false };
  const peer = useRulePeer(readPeer, source, current, changes, !down);

  const read: ChoiceSource<T>['read'] = async (endpoint, text, token, signal) => {
    const page = await source.read(endpoint, text, token, signal);
    if (!signal.aborted && text === '') {
      const item = page.items.find(({ id }) => id === current);
      // As the field ends a list: no token, or a further page that came back empty.
      const end = page.next === undefined || (token !== undefined && page.items.length === 0);
      setTold((before) => {
        if (item !== undefined) return { subject, item, missing: false };
        if (token !== undefined && before.subject === subject && before.item !== undefined) return before;
        return { subject, missing: end };
      });
    }
    return page;
  };

  // The rule names its peer by ID alone: what else is known of it is read.
  const unread = { id: current } as T;
  const own = listed.item ?? peer.item ?? unread;
  const ownOption = (): ChoiceOption => {
    const option = own === unread ? { value: current, label: current } : source.optionOf(own);
    const notes = [option.description, listed.missing ? NOT_IN_LIST : undefined].filter(Boolean);
    if (own === unread && peer.failed && !listed.missing) notes.push(NAME_UNREAD);
    return notes.length === 0 ? option : { ...option, description: notes.join(' · ') };
  };
  const shown = value === current ? own : chosen?.id === value ? chosen : ({ id: value } as T);

  return (
    <Ec2ReadSelect<T>
      {...words}
      source={{
        ...source,
        key: [...source.key, changes],
        read,
        optionOf: (choice) => (choice === own ? ownOption() : source.optionOf(choice)),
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
