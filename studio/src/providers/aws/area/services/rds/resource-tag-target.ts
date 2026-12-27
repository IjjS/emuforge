import { useEffect, useRef, useState, type RefObject } from 'react';

// The resource whose tags a page shows (issue 584): one of four kinds, by its returned identifier and ARN.

export type TaggedKind = 'instance' | 'cluster' | 'db-snapshot' | 'cluster-snapshot';

export interface TaggedResource {
  kind: TaggedKind;
  id: string;
  /** As the emulator returned it, or `undefined` when it returned none. */
  arn: string | undefined;
}

export const TAGGED_WORDS: Readonly<Record<TaggedKind, string>> = {
  instance: 'DB instance',
  cluster: 'DB cluster',
  'db-snapshot': 'DB snapshot',
  'cluster-snapshot': 'DB cluster snapshot',
};

/**
 * The resource a page shows at `place` (its route's identifier, or its selection): `current` as now read, else the one
 * last read there while the page reads again or its read failed, so an open dialog keeps what was entered. Once a read
 * says it is `gone` it is forgotten, so no later read or failure brings it back.
 */
export function useKeptResource(
  place: string | undefined,
  current: TaggedResource | undefined,
  gone: boolean,
): TaggedResource | undefined {
  const [kept, setKept] = useState<{ place: string; resource: TaggedResource }>();
  if (
    place !== undefined &&
    current !== undefined &&
    (kept?.place !== place || kept.resource.id !== current.id || kept.resource.arn !== current.arn)
  ) {
    setKept({ place, resource: current });
  } else if (current === undefined && gone && kept !== undefined) {
    setKept(undefined);
  }
  if (current !== undefined || gone || kept === undefined || kept.place !== place) return current;
  return kept.resource;
}

/** The tags a snapshot list shows below its table, for the snapshot they were opened for. */
export interface SnapshotTags {
  resource: TaggedResource | undefined;
  /** Where the tags are shown; it takes focus when they are opened. */
  region: RefObject<HTMLDivElement | null>;
  open: (id: string) => void;
  /** Once opened, the tags are those of the selected snapshot. */
  follow: (id: string | undefined) => void;
  close: () => void;
  /** Hands over what removes the result of a tag's change, which goes once another snapshot or none is selected. */
  onResult: (retire: () => void) => void;
}

export function useSnapshotTags(
  kind: TaggedKind,
  rows: readonly { id: string; arn?: string }[] | undefined,
): SnapshotTags {
  /** The snapshot the tags were opened for; `shown` until a read no longer returns it. */
  const [target, setTarget] = useState<{ id: string; shown: boolean }>();
  const [opened, setOpened] = useState(0);
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (opened > 0) region.current?.focus();
  }, [opened]);
  const targetId = target?.id;
  const retireResult = useRef<() => void>(undefined);
  // Its result stays when the snapshot itself is gone, and goes with the selection.
  useEffect(
    () => () => {
      retireResult.current?.();
      retireResult.current = undefined;
    },
    [targetId],
  );

  const id = target?.shown === true ? target.id : undefined;
  const row = id === undefined ? undefined : rows?.find((each) => each.id === id);
  // A snapshot of the same name returned later is opened again by hand.
  if (id !== undefined && rows !== undefined && row === undefined) setTarget({ id, shown: false });
  const current = row === undefined ? undefined : { kind, id: row.id, arn: row.arn };
  return {
    resource: useKeptResource(id, current, rows !== undefined),
    region,
    open: (next) => {
      setTarget({ id: next, shown: true });
      setOpened((count) => count + 1);
    },
    follow: (next) =>
      setTarget((last) => {
        if (last === undefined || next === last.id) return last;
        return next !== undefined && last.shown ? { id: next, shown: true } : undefined;
      }),
    close: () => setTarget(undefined),
    onResult: (retire) => {
      retireResult.current = retire;
    },
  };
}
