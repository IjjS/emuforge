import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { ClientSecret } from './client-secret';

const SECRET = 'S3cr3t-value-0123456789';

it('says "None" with no "Show" when the client has no secret', () => {
  render(<ClientSecret secret={undefined} />);
  expect(screen.getByText('None')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Show' })).not.toBeInTheDocument();
});

it('hides the secret at first: its value is not in the document', () => {
  const { container } = render(<ClientSecret secret={SECRET} />);
  expect(container).not.toHaveTextContent(SECRET);
  expect(screen.getByRole('button', { name: 'Show' })).toBeInTheDocument();
});

it('shows the value as text with a copy control named for the client secret and "Hide", and "Hide" hides it again', () => {
  const { container } = render(<ClientSecret secret={SECRET} />);
  fireEvent.click(screen.getByRole('button', { name: 'Show' }));
  expect(container).toHaveTextContent(SECRET);
  expect(screen.getByRole('button', { name: 'Copy client secret' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
  expect(container).not.toHaveTextContent(SECRET);
  expect(screen.getByRole('button', { name: 'Show' })).toBeInTheDocument();
});

it('is hidden again when mounted again', () => {
  const first = render(<ClientSecret secret={SECRET} />);
  fireEvent.click(screen.getByRole('button', { name: 'Show' }));
  first.unmount();
  const { container } = render(<ClientSecret secret={SECRET} />);
  expect(container).not.toHaveTextContent(SECRET);
});
