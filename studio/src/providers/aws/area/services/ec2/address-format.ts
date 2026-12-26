import type { ElasticAddress } from './address-api';
import { EC2_PATH } from './format';
import type { InstanceSource } from './instance-source-api';

export const ADDRESSES_PATH = `${EC2_PATH}/addresses`;
export const ALLOCATE_ADDRESS_PATH = `${ADDRESSES_PATH}/allocate`;

export const ADDRESSES_TITLE = 'Elastic IP addresses';
export const ALLOCATE_ADDRESS_TITLE = 'Allocate Elastic IP address';

/** The notice's plural word. */
export const ADDRESSES_WORD = 'Elastic IP addresses';

/** Why an associated address cannot be released. */
export const RELEASE_BLOCKED = 'Disassociate this address before releasing it.';

/** What tells one address of the list from another. */
export function addressKey({ allocationId, publicIp }: ElasticAddress): string {
  return allocationId ?? publicIp ?? '';
}

/** An address by its public IP, or by its allocation ID when the emulator gave no IP. */
export function addressName({ allocationId, publicIp }: ElasticAddress): string {
  return publicIp ?? allocationId ?? '';
}

/** "{public IP} ({allocation ID})", or the one of them the emulator gave. */
export function addressIdentity(address: ElasticAddress): string {
  const { allocationId, publicIp } = address;
  return allocationId !== undefined && publicIp !== undefined ? `${publicIp} (${allocationId})` : addressName(address);
}

/**
 * The listed allocation that a new association of `instance` displaces: the one the address list binds to that
 * instance and whose IP the instance reports as its own. `undefined` when the two answers do not agree on one, as for
 * a public IP that is no Elastic IP or a list that is behind.
 */
export function displacedAddress(
  addresses: readonly ElasticAddress[],
  { id, publicIp }: InstanceSource,
): ElasticAddress | undefined {
  if (publicIp === undefined) return undefined;
  return addresses.find(
    (address) =>
      address.publicIp === publicIp &&
      address.instanceId === id &&
      address.associationId !== undefined &&
      address.allocationId !== undefined,
  );
}
