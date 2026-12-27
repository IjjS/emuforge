import type { DestinationKind } from '../../requests/readings';
import { destinationById, destinationSettings } from '../../requests/readings';
import type { SettingsOf } from '../../forms/destination/families';
import type { StreamRead } from '../../requests/streams';

/** What an edit starts from and keeps until the developer reloads it. */
export interface OpenedDestination<Kind extends DestinationKind = DestinationKind> {
  kind: Kind;
  settings: SettingsOf<Kind>;
  /** The version the settings were read at, which the update names. */
  versionId: string;
}

type AnyOpened = { [Kind in DestinationKind]: OpenedDestination<Kind> }[DestinationKind];

/** Why a description opens no edit. */
export type NotOpened = 'missing-stream' | 'missing-destination' | 'unreadable';

export function openDestination(read: StreamRead, destinationId: string): AnyOpened | NotOpened {
  if (!read.found) return 'missing-stream';
  const destination = destinationById(read.stream, destinationId);
  if (destination === undefined) return 'missing-destination';
  const settings = destinationSettings(destination);
  const { VersionId: versionId } = read.stream;
  // Without a version no update can be sent, and without one known kind there is no form.
  if (settings === undefined || versionId === undefined) return 'unreadable';
  return { ...settings, versionId } as AnyOpened;
}
