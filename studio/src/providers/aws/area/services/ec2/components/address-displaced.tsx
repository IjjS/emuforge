import { ValueText } from '../../../components/value-text';
import type { ElasticAddress } from '../address-api';
import { addressIdentity, addressKey } from '../address-format';
import { useAddressListing } from '../address-queries';

function words({ items, failure }: ReturnType<typeof useAddressListing>, displaced: ElasticAddress): string {
  const name = addressIdentity(displaced);
  if (failure !== undefined) return `The association of ${name} could not be read.`;
  if (items === undefined) return `Reading the association of ${name}…`;
  const now = items.find((address) => addressKey(address) === addressKey(displaced));
  if (now === undefined) return `${name} is no longer in the address list.`;
  if (now.associationId === undefined) return `${name} is no longer associated and stays allocated.`;
  const target = now.instanceId ?? now.interfaceId;
  return target === undefined ? `${name} is associated.` : `${name} is associated with ${target}.`;
}

/** What became of the address that an association was expected to displace, as the emulator now reports it. */
export function AddressDisplaced({ endpoint, displaced }: { endpoint: string | undefined; displaced: ElasticAddress }) {
  // A read of its own, first asked once the association was answered: the page's list may still show the one before.
  const read = useAddressListing(endpoint);
  return (
    <span aria-live="polite">
      <ValueText kind="text" value={words(read, displaced)} />
    </span>
  );
}
