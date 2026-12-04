import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import type { PolicyDetail } from '../api';
import { DetailsSection } from './policy-sections';

const policy: PolicyDetail = {
  name: 'team-read',
  arn: 'arn:aws:iam::000000000000:policy/team/team-read',
  type: 'Customer managed',
  path: '/team/',
};

it('spaces the Policy details and Tags containers as separate sections', () => {
  const { container } = render(<DetailsSection policy={policy} />);

  const spacing = createWrapper(container).findSpaceBetween()?.getElement();
  expect(spacing).toBeInTheDocument();
  const sections = createWrapper(spacing).findAllContainers();
  expect(sections.map((section) => section.findHeader()?.getElement().textContent)).toEqual(['Policy details', 'Tags']);
});

it('shows the policy path and tag pairs as text, with a dash for missing tags', () => {
  const { container, rerender } = render(
    <DetailsSection
      policy={{
        ...policy,
        tags: [
          { key: 'team', value: '<b>studio</b>' },
          { key: 'env', value: 'local' },
        ],
      }}
    />,
  );
  expect(screen.getByText('Path')).toBeInTheDocument();
  const wrapper = createWrapper(container);
  const path = wrapper
    .findKeyValuePairs()
    ?.findItems()
    .find((item) => item.findLabel()?.getElement().textContent === 'Path');
  expect(path?.findValue()?.getElement()).toHaveTextContent('/team/');
  expect(screen.getByRole('heading', { name: 'Tags' })).toBeInTheDocument();
  for (const text of ['team', '<b>studio</b>', 'env', 'local']) {
    expect(screen.getByText(text)).toBeInTheDocument();
  }

  rerender(<DetailsSection policy={policy} />);
  expect(wrapper.findAllContainers().at(-1)?.findContent().getElement()).toHaveTextContent(/^\s*-\s*$/);
});
