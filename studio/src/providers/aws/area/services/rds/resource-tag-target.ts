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
 * last read there while the page reads again or its read failed, so an open dialog keeps what was entered. Nothing
 * once a read says it is `gone`.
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
}

export function useSnapshotTags(
  kind: TaggedKind,
  rows: readonly { id: string; arn?: string }[] | undefined,
): SnapshotTags {
  const [id, setId] = useState<string>();
  const [opened, setOpened] = useState(0);
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (opened > 0) region.current?.focus();
  }, [opened]);
  const row = id === undefined ? undefined : rows?.find((each) => each.id === id);
  const current = row === undefined ? undefined : { kind, id: row.id, arn: row.arn };
  return {
    resource: useKeptResource(id, current, rows !== undefined),
    region,
    open: (next) => {
      setId(next);
      setOpened((count) => count + 1);
    },
    follow: (next) => setId((shown) => (shown === undefined ? undefined : next)),
    close: () => setId(undefined),
  };
}
