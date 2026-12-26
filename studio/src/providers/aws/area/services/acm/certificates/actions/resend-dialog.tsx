import type { DomainValidation } from '@aws-sdk/client-acm';
import FormField from '@cloudscape-design/components/form-field';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { ValueText } from '../../../../components/value-text';
import { useDialogWrite } from '../../shared/tags/use-dialog-write';
import { WriteDialog } from '../../shared/tags/write-dialog';
import type { ActionDialogProps } from './action-dialog-props';
import { ACTION_OPERATIONS, resendValidationEmail } from './api';
import { emailDestinations, emailValidations } from './eligibility';
import { useOpenCertificate } from './use-open-certificate';

function destinationDescription(destination: string, { DomainName = '', ValidationDomain }: DomainValidation): string {
  let relation = '';
  if (destination === DomainName) relation = 'The name itself.';
  else if (DomainName === `*.${destination}`) relation = 'The name without *.';
  else if (DomainName.endsWith(`.${destination}`)) relation = `A parent domain of ${DomainName}.`;
  return [relation, destination === ValidationDomain && 'The current validation domain.'].filter(Boolean).join(' ');
}

export function ResendDialog({ arn, connection, unsupported, onUnsupported, onDone, onDismiss }: ActionDialogProps) {
  const { certificate, notice } = useOpenCertificate(connection, arn, 'resend');
  const { write, run } = useDialogWrite({
    operation: ACTION_OPERATIONS.resend,
    endpoint: connection.engineOrigin,
    unsupported,
    onUnsupported,
  });
  const [domain, setDomain] = useState<string>();
  /**
   * The destination to keep across names: the one chosen by hand, or the one a name started with once another name
   * is chosen. It stays while a name does not allow it, so it comes back with one that does.
   */
  const [kept, setKept] = useState<string>();
  const [tried, setTried] = useState(false);

  const validations = certificate === undefined ? [] : emailValidations(certificate);
  const only = validations.length === 1 ? validations[0]?.DomainName : undefined;
  const validation = validations.find(({ DomainName }) => DomainName === (domain ?? only));
  const destinations = validation === undefined ? [] : emailDestinations(validation);
  const wanted = kept ?? validation?.ValidationDomain;
  const destination = wanted !== undefined && destinations.includes(wanted) ? wanted : undefined;

  const names = validations.map(({ DomainName = '', ValidationStatus, ValidationDomain }) => ({
    value: DomainName,
    label: DomainName,
    description: [ValidationStatus, ValidationDomain && `Validation domain ${ValidationDomain}`]
      .filter(Boolean)
      .join(' · '),
  }));
  const choices =
    validation === undefined
      ? []
      : destinations.map((each) => ({
          value: each,
          label: each,
          description: destinationDescription(each, validation),
        }));
  const selectedName = names.find(({ value }) => value === validation?.DomainName) ?? null;
  const missing = validation !== undefined && destination === undefined && (tried || kept !== undefined);

  function handleNameChange(name: string | undefined) {
    setKept(wanted);
    setDomain(name);
  }

  function handleSubmit() {
    setTried(true);
    if (validation?.DomainName === undefined || destination === undefined) return;
    const { DomainName: name } = validation;
    void run(
      (endpoint, signal) => resendValidationEmail(endpoint, arn, name, destination, signal),
      () => onDone('Validation email requested.'),
    );
  }

  return (
    <WriteDialog
      header="Resend validation email"
      action="Resend email"
      pendingText="Requesting email…"
      failedTitle="Could not request the validation email."
      write={write}
      notReady={certificate === undefined}
      onSubmit={handleSubmit}
      onDismiss={onDismiss}
    >
      {certificate === undefined ? (
        notice
      ) : (
        <SpaceBetween size="m">
          <FormField
            label="Domain name"
            constraintText={selectedName?.description}
            errorText={tried && validation === undefined ? 'Choose a domain name.' : undefined}
          >
            <Select
              placeholder="Choose a domain name"
              options={names}
              selectedOption={selectedName}
              readOnly={write.pending}
              onChange={({ detail }) => handleNameChange(detail.selectedOption.value)}
            />
          </FormField>
          <FormField
            label="Validation domain"
            constraintText={
              destination !== undefined && (
                <>
                  Send <ValueText kind="name" value={destination} /> as the validation domain.
                </>
              )
            }
            errorText={missing ? `Choose a validation domain for ${validation.DomainName ?? 'the name'}.` : undefined}
          >
            <Select
              placeholder={validation === undefined ? 'Choose a domain name first' : 'Choose a validation domain'}
              disabled={validation === undefined}
              options={choices}
              selectedOption={choices.find(({ value }) => value === destination) ?? null}
              readOnly={write.pending}
              onChange={({ detail }) => setKept(detail.selectedOption.value)}
            />
          </FormField>
        </SpaceBetween>
      )}
    </WriteDialog>
  );
}
