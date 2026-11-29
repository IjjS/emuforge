import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { creationDateText } from '../../../components/format-date';
import type { UserPool } from '../pool-api';
import { PoolDetails } from './pool-details';

const ARN = 'arn:aws:cognito-idp:us-east-1:000000000000:userpool/us-east-1_abc123';
const created = new Date('2026-11-29T01:02:03.000Z');
const changed = new Date('2026-11-29T04:05:06.000Z');

const full: UserPool = {
  id: 'us-east-1_abc123',
  arn: ARN,
  name: 'two  spaces',
  created,
  lastModified: changed,
  estimatedUsers: 4,
  passwordPolicy: {
    minimumLength: 10,
    requireUppercase: true,
    requireLowercase: false,
    requireNumbers: true,
    requireSymbols: false,
    temporaryPasswordValidityDays: 1,
  },
  deletionProtection: 'ACTIVE',
  mfa: 'OPTIONAL',
  tier: 'PLUS',
  usernameAttributes: ['email', 'phone_number'],
  aliasAttributes: ['preferred_username'],
  caseSensitive: false,
  autoVerifiedAttributes: ['email'],
  adminCreateUserOnly: true,
  tags: { team: 'core', env: '' },
  schema: [],
};

const bare: UserPool = {
  id: 'us-east-1_abc123',
  passwordPolicy: {},
  usernameAttributes: [],
  aliasAttributes: [],
  autoVerifiedAttributes: [],
  tags: {},
  schema: [],
};

function valueOf(label: string): string {
  const key = screen.getByText(label, { selector: '*' });
  return key.parentElement?.textContent?.replace(label, '') ?? '';
}

it('shows the id and the ARN each with a copy control named by its label', () => {
  render(<PoolDetails pool={full} />);
  expect(screen.getByRole('button', { name: 'Copy User pool ID' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Copy ARN' })).toBeInTheDocument();
  expect(valueOf('User pool ID')).toContain('us-east-1_abc123');
  expect(valueOf('ARN')).toContain(ARN);
});

it('shows the name with its white space kept, the dates, the users and each setting by its word', () => {
  render(<PoolDetails pool={full} />);
  expect(valueOf('Name')).toContain('two  spaces');
  expect(valueOf('Created')).toBe(creationDateText(created));
  expect(valueOf('Last changed')).toBe(creationDateText(changed));
  expect(valueOf('Estimated users')).toBe('4');
  expect(valueOf('Users sign in with')).toBe('Email or phone number');
  expect(valueOf('Aliases')).toBe('preferred_username');
  expect(valueOf('Usernames')).toBe('Not case sensitive');
  expect(valueOf('Deletion protection')).toBe('On');
  expect(valueOf('Multi-factor authentication')).toBe('Optional');
  expect(valueOf('Tier')).toBe('Plus');
  expect(valueOf('Only administrators create users')).toBe('Yes');
  expect(valueOf('Verified automatically')).toBe('email');
});

it('shows each member of the password policy', () => {
  render(<PoolDetails pool={full} />);
  expect(valueOf('Minimum length')).toBe('10');
  expect(valueOf('Upper case letters')).toBe('Required');
  expect(valueOf('Lower case letters')).toBe('Not required');
  expect(valueOf('Numbers')).toBe('Required');
  expect(valueOf('Symbols')).toBe('Not required');
  expect(valueOf('Temporary password valid for')).toBe('1 day');
});

it('shows the tags, a tag without a value with "-"', () => {
  const { container } = render(<PoolDetails pool={full} />);
  const table = createWrapper(container).findTable();
  expect(table?.findRows()).toHaveLength(2);
  const cell = (row: number, column: number) => table?.findBodyCell(row, column)?.getElement().textContent;
  expect([
    [cell(1, 1), cell(1, 2)],
    [cell(2, 1), cell(2, 2)],
  ]).toEqual([
    ['team', 'core'],
    ['env', '-'],
  ]);
});

it('says "No tags" when there are none, "-" for each value the pool lacks, and shows no aliases row', () => {
  render(<PoolDetails pool={bare} />);
  expect(screen.getByText('No tags')).toBeInTheDocument();
  for (const label of [
    'Name',
    'ARN',
    'Created',
    'Last changed',
    'Estimated users',
    'Deletion protection',
    'Multi-factor authentication',
    'Tier',
    'Only administrators create users',
    'Verified automatically',
    'Minimum length',
    'Upper case letters',
    'Temporary password valid for',
  ]) {
    expect(valueOf(label)).toBe('-');
  }
  expect(valueOf('Users sign in with')).toBe('Username');
  expect(valueOf('Usernames')).toBe('Case sensitive');
  expect(screen.queryByText('Aliases')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Copy ARN' })).not.toBeInTheDocument();
});
