import type { KeyMetadata } from '@aws-sdk/client-kms';

import type { AreaConnection } from '../../../../components/emulator-line';
import type { InitialSettings } from '../../api';
import {
  promotionConfirmed,
  replicateKey,
  replicationConfirmed,
  REPLICA_OPERATIONS,
  updatePrimaryRegion,
} from '../../replica-api';
import { observedStates, readParticipants, type KeyChange, type KeyChanges, type Participant } from '../../reconcile';

/** The regional key a change is asked of, and how the page follows it and its related keys. */
export interface KeyPlace {
  source: Participant;
  /** The Region of `source` by name. */
  home: string;
  /** What shows the answer for a related key of another Region. */
  observeRelated: (keyId: string, region: string) => Participant['observe'];
  /** Reads every related key of another Region again. */
  refreshRelated: () => void;
}

export interface RegionalDialogProps {
  connection: AreaConnection;
  /** The key as the page shows it, which follows every read of a dialog. */
  metadata: KeyMetadata;
  place: KeyPlace;
  changes: KeyChanges;
  /** Why the key takes no regional change now. */
  blockedReason: string | undefined;
  onDismiss: () => void;
}

/** A change between the key and its related key in `destination`, confirmed only by both descriptions. */
function pairChange(
  { source, home, observeRelated, refreshRelated }: KeyPlace,
  destination: string,
  isConfirmed: (source: KeyMetadata, destination: KeyMetadata) => boolean,
  confirmed: string,
  asked: Pick<KeyChange, 'operation' | 'configuration' | 'send' | 'requested'>,
): KeyChange {
  const { keyId } = source;
  const peer: Participant = { keyId, region: destination, observe: observeRelated(keyId, destination) };
  return {
    ...asked,
    regions: [source.region, destination],
    read: (endpoint, signal) =>
      readParticipants(endpoint, [source, peer], signal, (here, there) =>
        isConfirmed(here, there)
          ? { outcome: 'confirmed', message: confirmed }
          : {
              outcome: 'pending',
              observed: observedStates([
                { region: home, state: here.KeyState },
                { region: destination, state: there.KeyState },
              ]),
            },
      ),
    refresh: refreshRelated,
  };
}

/** ReplicateKey from the key into `destination`. */
export function replicaChange(
  place: KeyPlace,
  destination: string,
  configuration: string,
  settings: InitialSettings,
): KeyChange {
  const { keyId, region } = place.source;
  return pairChange(place, destination, replicationConfirmed, `Replica created in ${destination}.`, {
    operation: REPLICA_OPERATIONS.replicate,
    configuration,
    requested: 'Replica creation requested.',
    send: (endpoint, signal) => replicateKey(endpoint, keyId, destination, settings, signal, region),
  });
}

/** UpdatePrimaryRegion from the key to its replica in `destination`. */
export function primaryChange(place: KeyPlace, destination: string): KeyChange {
  const { keyId, region } = place.source;
  return pairChange(place, destination, promotionConfirmed, `${destination} is now the primary Region.`, {
    operation: REPLICA_OPERATIONS.promote,
    configuration: destination,
    requested: 'Primary Region change requested.',
    send: (endpoint, signal) => updatePrimaryRegion(endpoint, keyId, destination, signal, region),
  });
}
