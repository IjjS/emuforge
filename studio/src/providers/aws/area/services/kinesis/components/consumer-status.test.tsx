import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { ConsumerStatus } from './consumer-status';

it.each([
  ['ACTIVE', 'Active', 'success'],
  ['CREATING', 'Creating', 'in-progress'],
  ['DELETING', 'Deleting', 'in-progress'],
])('shows %s as %s with a %s indicator', (status, text, type) => {
  const { container } = render(<ConsumerStatus status={status} />);
  const indicator = createWrapper(container).findStatusIndicator();
  const word = indicator?.findByClassName('aws-area-value-whole')?.getElement();
  expect(word).toHaveTextContent(text);
  expect(indicator?.getElement().className).toMatch(new RegExp(`\\bawsui_status-${type}_`));
});

it.each([
  ['UPDATING', 'UPDATING'],
  [undefined, '-'],
])('shows %s as %s without an icon', (status, text) => {
  const { container } = render(<ConsumerStatus status={status} />);
  expect(screen.getByText(text)).toBeVisible();
  expect(createWrapper(container).findStatusIndicator()).toBeNull();
});
