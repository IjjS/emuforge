import Box from '@cloudscape-design/components/box';

import { FixedField } from '../results/controls';
import type { FixedOption, Unset } from '../results/settings';

const switchOptions = (setting: string): readonly FixedOption<'Yes' | 'No'>[] => [
  { value: 'Yes', description: `Send true for ${setting}.` },
  { value: 'No', description: `Send false for ${setting}.` },
];

interface SwitchFieldProps {
  label: string;
  /** The setting inside a sentence: "S3 access grants". */
  setting: string;
  value: boolean | undefined;
  onChange: (value: boolean | undefined) => void;
  /** The first choice. Without one the field cannot be emptied. */
  unset?: Unset | undefined;
}

/** `true`, `false` or neither, which are three different requests. */
export function SwitchField({ label, setting, value, onChange, unset }: SwitchFieldProps) {
  return (
    <FixedField
      label={label}
      options={switchOptions(setting)}
      value={value === undefined ? undefined : value ? 'Yes' : 'No'}
      unset={unset}
      onChange={(choice) => onChange(choice === undefined ? undefined : choice === 'Yes')}
    />
  );
}

/** Says, on an edit, that a block is replaced whole. `settings` is its name inside a sentence. */
export function ReplacedWhole({ saved, settings }: { saved: object | undefined; settings: string }) {
  if (saved === undefined) return null;
  return (
    <Box color="text-body-secondary">
      {`A change here sends all ${settings} again. Those that are not set are then cleared from the group.`}
    </Box>
  );
}
