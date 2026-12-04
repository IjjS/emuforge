import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { IamTagsSection } from './role-sections';

it('shows the role tags as text and shows a dash when no tags exist', () => {
  const { rerender, container } = render(
    <IamTagsSection
      tags={[
        { key: 'team', value: '<b>studio</b>' },
        { key: 'environment', value: 'local' },
      ]}
    />,
  );
  expect(screen.getByRole('heading', { name: 'Tags' })).toBeInTheDocument();
  expect(screen.getByText('team')).toBeInTheDocument();
  expect(screen.getByText('<b>studio</b>')).toBeInTheDocument();
  expect(screen.getByText('environment')).toBeInTheDocument();
  expect(screen.getByText('local')).toBeInTheDocument();
  expect(container.querySelector('b')).toBeNull();

  rerender(<IamTagsSection tags={[]} />);
  expect(screen.getByText('-')).toBeInTheDocument();
});
