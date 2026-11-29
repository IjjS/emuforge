import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { creationDateText } from '../../../components/format-date';
import type { StateMachine } from '../machine-api';
import { MachineDetails } from './machine-details';

const ARN = 'arn:aws:states:us-east-1:000000000000:stateMachine:orders';
const ROLE = 'arn:aws:iam::000000000000:role/runner';
const KEY = 'arn:aws:kms:us-east-1:000000000000:key/1234';
const CREATED = new Date('2026-11-29T10:00:00Z');

const ACTIVE: StateMachine = {
  arn: ARN,
  name: 'orders',
  status: 'ACTIVE',
  roleArn: ROLE,
  type: 'STANDARD',
  creationDate: CREATED,
  loggingLevel: 'OFF',
  tracingEnabled: false,
  encryption: { type: 'AWS_OWNED_KEY' },
};

/** The details' values by their labels. */
function details(machine: StateMachine): Map<string, string> {
  const { container } = render(<MachineDetails machine={machine} />);
  const pairs = createWrapper(container).findKeyValuePairs();
  if (pairs === null) throw new Error('Expected the details');
  return new Map(
    pairs
      .findItems()
      .map((item) => [
        item.findLabel()?.getElement().textContent ?? '',
        item.findValue()?.getElement().textContent ?? '',
      ]),
  );
}

describe("a state machine's details", () => {
  it('an active Standard machine: ARN and role ARN with copy controls, its words, and no revision ID', () => {
    const shown = details(ACTIVE);
    expect(shown.get('ARN')).toBe(ARN);
    expect(shown.get('Role ARN')).toBe(ROLE);
    expect(screen.getByRole('button', { name: 'Copy ARN' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy Role ARN' })).toBeInTheDocument();
    expect(shown.get('Type')).toBe('Standard');
    expect(shown.get('Status')).toBe('Active');
    expect(shown.get('Creation time')).toBe(creationDateText(CREATED));
    expect(shown.get('Encryption')).toBe('AWS owned key');
    expect(shown.get('Logging level')).toBe('Off');
    expect(shown.get('Tracing')).toBe('Off');
    expect(shown.has('Revision ID')).toBe(false);
    expect(shown.has('KMS key ARN')).toBe(false);
    expect(shown.has('Data key reuse period')).toBe(false);
  });

  it('shows the revision ID when given', () => {
    expect(details({ ...ACTIVE, revisionId: 'rev-7' }).get('Revision ID')).toBe('rev-7');
  });

  it('a customer managed key: its word, the key ARN and the period in seconds when set', () => {
    const shown = details({
      ...ACTIVE,
      encryption: { type: 'CUSTOMER_MANAGED_KMS_KEY', kmsKeyId: KEY, reusePeriodSeconds: 300 },
    });
    expect(shown.get('Encryption')).toBe('Customer managed KMS key');
    expect(shown.get('KMS key ARN')).toBe(KEY);
    expect(shown.get('Data key reuse period')).toBe('300 seconds');
  });

  it('a customer managed key without a period shows no period', () => {
    const shown = details({ ...ACTIVE, encryption: { type: 'CUSTOMER_MANAGED_KMS_KEY', kmsKeyId: KEY } });
    expect(shown.get('KMS key ARN')).toBe(KEY);
    expect(shown.has('Data key reuse period')).toBe(false);
  });

  it('a deleting machine: "Deleting" with what the emulator does with it', () => {
    const shown = details({ ...ACTIVE, status: 'DELETING' });
    expect(shown.get('Status')).toBe(
      'DeletingThe state machine is being deleted. The emulator removes it once its running executions stop.',
    );
  });
});
