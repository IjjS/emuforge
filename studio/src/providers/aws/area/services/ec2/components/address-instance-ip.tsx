import type { AreaConnection } from '../../../components/emulator-line';
import { ValueText } from '../../../components/value-text';
import type { InstanceRead } from '../api';
import { useInstance } from '../queries';
import { AddressReadFailure } from './address-read-failure';

function words(value: InstanceRead | undefined, id: string): string {
  if (value === undefined) return `Reading the public IP address of ${id}…`;
  if (!value.found) return `Instance ${id} was not found.`;
  const { publicIp } = value.instance;
  return publicIp === undefined
    ? `Instance ${id} has no public IP address.`
    : `Instance ${id} has the public IP address ${publicIp}.`;
}

/** The public IP address the instance has once an address left it, as the emulator now reports it. */
export function AddressInstanceIp({ connection, id }: { connection: AreaConnection; id: string }) {
  const { value, failure } = useInstance(connection.engineOrigin, id);
  return (
    <span aria-live="polite">
      {failure === undefined ? (
        <ValueText kind="text" value={words(value, id)} />
      ) : (
        <AddressReadFailure failure={failure} connection={connection} thing={`public IP address of ${id}`} />
      )}
    </span>
  );
}
