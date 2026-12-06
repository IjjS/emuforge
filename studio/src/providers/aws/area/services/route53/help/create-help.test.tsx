import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { CreateHelp } from './create-help';

it('explains the two required fields and what the emulator gives a new zone', () => {
  render(<CreateHelp />);
  expect(screen.getByRole('heading', { name: 'Create hosted zone' })).toBeInTheDocument();
  expect(
    screen.getByText('A public zone needs a name. A private zone also needs one VPC that the emulator holds.'),
  ).toBeInTheDocument();
  expect(
    screen.getByText('The emulator gives a new zone four name servers, an NS record and an SOA record.'),
  ).toBeInTheDocument();
});
