import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';

export function SecretField({
  value,
  revealed,
  onChange,
  onReveal,
  optional = false,
  disabled = false,
  error,
}: {
  value: string;
  revealed: boolean;
  onChange: (value: string) => void;
  onReveal: (revealed: boolean) => void;
  optional?: boolean;
  disabled?: boolean;
  error?: string | undefined;
}) {
  return (
    <FormField label={optional ? 'Auth token - optional' : 'New auth token'} errorText={error}>
      <SpaceBetween size="xs">
        <Input
          ariaLabel={optional ? 'Auth token - optional' : 'New auth token'}
          type={revealed ? 'text' : 'password'}
          autoComplete="off"
          value={value}
          disabled={disabled}
          onChange={({ detail }) => onChange(detail.value)}
        />
        <Button formAction="none" variant="inline-link" disabled={disabled} onClick={() => onReveal(!revealed)}>
          {revealed ? 'Hide token' : 'Show token'}
        </Button>
      </SpaceBetween>
    </FormField>
  );
}
