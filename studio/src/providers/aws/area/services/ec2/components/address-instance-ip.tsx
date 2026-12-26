import { ValueText } from '../../../components/value-text';
import { useInstance } from '../queries';

function words({ value, failure }: ReturnType<typeof useInstance>, id: string): string {
  if (failure !== undefined) return `The public IP address of ${id} could not be read.`;
  if (value === undefined) return `Reading the public IP address of ${id}…`;
  if (!value.found) return `Instance ${id} was not found.`;
  const { publicIp } = value.instance;
  return publicIp === undefined
    ? `Instance ${id} has no public IP address.`
    : `Instance ${id} has the public IP address ${publicIp}.`;
}

/** The public IP address the instance has once an address left it, as the emulator now reports it. */
export function AddressInstanceIp({ endpoint, id }: { endpoint: string | undefined; id: string }) {
  const read = useInstance(endpoint, id);
  return (
    <span aria-live="polite">
      <ValueText kind="text" value={words(read, id)} />
    </span>
  );
}
