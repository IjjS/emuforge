import { ValueText } from '../../../components/value-text';
import type { ElasticAddress } from '../address-api';
import { addressIdentity, addressKey } from '../address-format';
import { useAddressListing } from '../address-queries';
import { useCurrentConnection, type AddressConnection } from './address-connection';
import { AddressReadFailure } from './address-read-failure';

function words(items: readonly ElasticAddress[] | undefined, displaced: ElasticAddress): string {
  const name = addressIdentity(displaced);
  if (items === undefined) return `Reading the association of ${name}…`;
  const now = items.find((address) => addressKey(address) === addressKey(displaced));
  if (now === undefined) return `${name} is no longer in the address list.`;
  if (now.associationId === undefined) return `${name} is no longer associated and stays allocated.`;
  const target = now.instanceId ?? now.interfaceId;
  return target === undefined ? `${name} is associated.` : `${name} is associated with ${target}.`;
}

/** What became of the address that an association was expected to displace, as the emulator now reports it. */
export function AddressDisplaced({ source, displaced }: { source: AddressConnection; displaced: ElasticAddress }) {
  const connection = useCurrentConnection(source);
  // A read of its own, first asked once the association was answered: the page's list may still show the one before.
  const { items, failure } = useAddressListing(connection.engineOrigin);
  return (
    <span aria-live="polite">
      {failure === undefined ? (
        <ValueText kind="text" value={words(items, displaced)} />
      ) : (
        <AddressReadFailure
          failure={failure}
          connection={connection}
          thing={`association of ${addressIdentity(displaced)}`}
        />
      )}
    </span>
  );
}
