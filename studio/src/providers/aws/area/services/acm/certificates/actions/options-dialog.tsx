import type { CertificateDetail } from '@aws-sdk/client-acm';
import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { NameText } from '../../../../components/name-text';
import { useDialogWrite } from '../../shared/tags/use-dialog-write';
import { WriteDialog } from '../../shared/tags/write-dialog';
import type { ActionDialogProps } from './action-dialog-props';
import { ACTION_OPERATIONS, updateCertificateOptions, type OptionChanges } from './api';
import { exportOptionNote } from './eligibility';
import { useOpenCertificate } from './use-open-certificate';

interface OptionFieldProps<T extends string> {
  label: string;
  /** The member in the sentences, as in "Send DNS as the validation method." */
  member: string;
  values: readonly T[];
  start: T | undefined;
  /** The new value, while it differs from the start. */
  change: T | undefined;
  readOnly: boolean;
  onChange: (change: T | undefined) => void;
}

function OptionField<T extends string>({
  label,
  member,
  values,
  start,
  change,
  readOnly,
  onChange,
}: OptionFieldProps<T>) {
  const keep = `Unchanged. Leaves ${member} out of the request.`;
  const options = [
    ...(start !== undefined && values.includes(start)
      ? []
      : [{ value: start ?? '', label: start ?? 'Not set', description: keep }]),
    ...values.map((value) => ({
      value,
      label: value,
      description: value === start ? keep : `Send ${value} as ${member}.`,
    })),
  ];
  const selected = options.find(({ value }) => value === (change ?? start ?? '')) ?? null;
  return (
    <FormField label={label} constraintText={selected?.description}>
      <Select
        options={options}
        selectedOption={selected}
        readOnly={readOnly}
        onChange={({ detail }) => {
          const chosen = values.find((value) => value === detail.selectedOption.value);
          onChange(chosen === start ? undefined : chosen);
        }}
      />
    </FormField>
  );
}

/** The method each domain uses now, which the stored option can differ from. */
function DomainMethods({ validations }: { validations: CertificateDetail['DomainValidationOptions'] }) {
  if (!validations?.length) return <Box>No domain validations returned.</Box>;
  return (
    <KeyValuePairs
      columns={2}
      minColumnWidth={200}
      items={validations.map(({ DomainName, ValidationMethod }) => ({
        label: <NameText name={DomainName} none="-" />,
        value: ValidationMethod ?? '-',
      }))}
    />
  );
}

export function OptionsDialog({ arn, connection, unsupported, onUnsupported, onDone, onDismiss }: ActionDialogProps) {
  const { certificate, notice } = useOpenCertificate(connection, arn, 'options');
  const { write, run } = useDialogWrite({
    operation: ACTION_OPERATIONS.options,
    endpoint: connection.engineOrigin,
    unsupported,
    onUnsupported,
  });
  const [transparency, setTransparency] = useState<OptionChanges['CertificateTransparencyLoggingPreference']>();
  const [method, setMethod] = useState<OptionChanges['ValidationMethod']>();
  const changes: OptionChanges = {
    ...(transparency && { CertificateTransparencyLoggingPreference: transparency }),
    ...(method && { ValidationMethod: method }),
  };
  const options = certificate?.Options;

  return (
    <WriteDialog
      header="Edit certificate options"
      action="Save options"
      pendingText="Saving options…"
      failedTitle="Could not update certificate options."
      write={write}
      notReady={certificate === undefined}
      blocked={Object.keys(changes).length === 0 ? 'Change an option to save.' : undefined}
      onSubmit={() =>
        void run(
          (endpoint, signal) => updateCertificateOptions(endpoint, arn, changes, signal),
          () => onDone('Certificate options updated.'),
        )
      }
      onDismiss={onDismiss}
    >
      {certificate === undefined ? (
        notice
      ) : (
        <SpaceBetween size="m">
          <OptionField
            label="Certificate transparency logging"
            member="the transparency logging preference"
            values={['ENABLED', 'DISABLED']}
            start={options?.CertificateTransparencyLoggingPreference}
            change={transparency}
            readOnly={write.pending}
            onChange={setTransparency}
          />
          <OptionField
            label="Stored validation method"
            member="the validation method"
            values={['EMAIL', 'DNS', 'HTTP']}
            start={options?.ValidationMethod}
            change={method}
            readOnly={write.pending}
            onChange={setMethod}
          />
          <FormField label="Methods the domains use now">
            <DomainMethods validations={certificate.DomainValidationOptions} />
          </FormField>
          <FormField
            label="Export"
            description="Set when the certificate was requested. It cannot be changed."
            constraintText={exportOptionNote(certificate)}
          >
            {options?.Export ?? 'Not set'}
          </FormField>
        </SpaceBetween>
      )}
    </WriteDialog>
  );
}
