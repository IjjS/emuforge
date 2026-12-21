import { ValueText } from '../../../components/value-text';

export function IdentityBoolean({ value, setting = false }: { value: boolean | undefined; setting?: boolean }) {
  const words = setting ? { yes: 'Enabled', no: 'Disabled' } : { yes: 'Yes', no: 'No' };
  return <ValueText kind="fixed" value={value === undefined ? undefined : value ? words.yes : words.no} none="-" />;
}
