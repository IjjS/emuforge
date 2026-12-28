import { ReplicateKeyCommand, UpdatePrimaryRegionCommand, type KeyMetadata } from '@aws-sdk/client-kms';

import { initialSettingsInput, sendKms, type InitialSettings } from './api';

export const REPLICA_OPERATIONS = {
  replicate: 'ReplicateKey',
  promote: 'UpdatePrimaryRegion',
} as const;

/** Asks the primary in `region` for a replica in `destination`, with settings of its own. Accepted is not created. */
export async function replicateKey(
  endpoint: string,
  keyId: string,
  destination: string,
  settings: InitialSettings,
  signal: AbortSignal,
  region?: string,
): Promise<void> {
  await sendKms(
    endpoint,
    REPLICA_OPERATIONS.replicate,
    (client, abortSignal) =>
      client.send(
        new ReplicateKeyCommand({ KeyId: keyId, ReplicaRegion: destination, ...initialSettingsInput(settings) }),
        { abortSignal },
      ),
    signal,
    region,
  );
}

/** Asks the primary in `region` to hand its role to the replica in `destination`. Accepted is not changed. */
export async function updatePrimaryRegion(
  endpoint: string,
  keyId: string,
  destination: string,
  signal: AbortSignal,
  region?: string,
): Promise<void> {
  await sendKms(
    endpoint,
    REPLICA_OPERATIONS.promote,
    (client, abortSignal) =>
      client.send(new UpdatePrimaryRegionCommand({ KeyId: keyId, PrimaryRegion: destination }), { abortSignal }),
    signal,
    region,
  );
}

/** One key of a multi-Region relationship. */
export interface RelatedKey {
  keyId: string;
  arn: string;
  region: string;
  role: 'primary' | 'replica';
}

/** The Region and the key ID a key ARN names. */
function partsOf(arn: string): { region: string; keyId: string } | undefined {
  const [, region, keyId] = /^arn:[^:]*:kms:([^:]+):[^:]*:key\/(.+)$/.exec(arn) ?? [];
  return region === undefined || keyId === undefined ? undefined : { region, keyId };
}

/**
 * Every key of the relationship DescribeKey returned, the primary first and each ARN once. The described key is one of
 * them, whether or not the lists name it. A single-Region key has none.
 */
export function relatedKeys(metadata: KeyMetadata): RelatedKey[] {
  const { Arn, MultiRegion, MultiRegionConfiguration: configuration } = metadata;
  if (MultiRegion !== true || configuration === undefined) return [];
  const role = configuration.MultiRegionKeyType === 'PRIMARY' ? 'primary' : 'replica';
  const named: [arn: string | undefined, role: RelatedKey['role']][] = [
    [configuration.PrimaryKey?.Arn, 'primary'],
    [Arn, role],
    ...(configuration.ReplicaKeys ?? []).map((key): [string | undefined, 'replica'] => [key.Arn, 'replica']),
  ];
  const keys = new Map<string, RelatedKey>();
  for (const [arn, keyRole] of named) {
    const parts = arn === undefined ? undefined : partsOf(arn);
    if (arn === undefined || parts === undefined || keys.has(arn)) continue;
    keys.set(arn, { ...parts, arn, role: keyRole });
  }
  return [...keys.values()];
}

/** Whether the key is a multi-Region primary, the only one that takes ReplicateKey and UpdatePrimaryRegion. */
export function isPrimary(metadata: KeyMetadata): boolean {
  return metadata.MultiRegion === true && metadata.MultiRegionConfiguration?.MultiRegionKeyType === 'PRIMARY';
}

/** Whether the key takes a new replica or a change of its primary Region now. */
export function takesRegionalChange(metadata: KeyMetadata): boolean {
  return isPrimary(metadata) && metadata.KeyState === 'Enabled';
}

/** Whether a replica in `state` can become the primary. */
export function canBecomePrimary(state: string | undefined): boolean {
  return state === 'Enabled';
}

/** Whether both descriptions name `primary` as the primary of `replica`. */
function isPair(primary: KeyMetadata, replica: KeyMetadata): boolean {
  const listsReplica = ({ MultiRegionConfiguration }: KeyMetadata) =>
    replica.Arn !== undefined && (MultiRegionConfiguration?.ReplicaKeys ?? []).some(({ Arn }) => Arn === replica.Arn);
  return (
    isPrimary(primary) &&
    primary.Arn !== undefined &&
    primary.MultiRegionConfiguration?.PrimaryKey?.Arn === primary.Arn &&
    replica.MultiRegionConfiguration?.MultiRegionKeyType === 'REPLICA' &&
    replica.MultiRegionConfiguration.PrimaryKey?.Arn === primary.Arn &&
    listsReplica(primary) &&
    listsReplica(replica)
  );
}

/** Whether the replica exists and has settled. One of a key with imported material waits for its own import. */
export function replicationConfirmed(source: KeyMetadata, destination: KeyMetadata): boolean {
  const settled =
    destination.KeyState === 'Enabled' ||
    (destination.Origin === 'EXTERNAL' && destination.KeyState === 'PendingImport');
  return isPair(source, destination) && source.KeyState === 'Enabled' && settled;
}

/** Whether the former primary `source` and the replica `destination` have exchanged their roles and settled. */
export function promotionConfirmed(source: KeyMetadata, destination: KeyMetadata): boolean {
  return isPair(destination, source) && source.KeyState === 'Enabled' && destination.KeyState === 'Enabled';
}
