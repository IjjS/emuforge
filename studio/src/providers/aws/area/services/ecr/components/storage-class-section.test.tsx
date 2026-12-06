import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { classifyImageStatus } from '../image-api';
import { StorageClassSection } from './storage-class-section';

it.each([
  ['ACTIVE', true, false, false],
  ['ARCHIVED', false, true, false],
  ['ACTIVATING', false, false, true],
  ['UNKNOWN', true, true, false],
])('shows storage actions for %s', (status, archive, restore, activating) => {
  const update = vi.fn();
  render(<StorageClassSection status={classifyImageStatus(status)} unavailable={false} onUpdate={update} />);
  expect(
    screen.getByText(
      'Archived images keep their tags and manifest. Restoring makes an image active again; it is activating until then.',
    ),
  ).toBeInTheDocument();
  expect(Boolean(screen.queryByRole('button', { name: 'Archive' }))).toBe(archive);
  expect(Boolean(screen.queryByRole('button', { name: 'Restore' }))).toBe(restore);
  expect(Boolean(screen.queryByText('Restoring'))).toBe(activating);
  expect(Boolean(screen.queryByText('The image is being restored.'))).toBe(activating);
});

it.each([
  ['ACTIVE', 'ARCHIVE', 'Archive'],
  ['ARCHIVED', 'STANDARD', 'Restore'],
] as const)('keeps the %s action in place while working and ignores repeat presses', (status, target, label) => {
  const update = vi.fn();
  const props = { status: classifyImageStatus(status), unavailable: false, onUpdate: update };
  const { container, rerender } = render(<StorageClassSection {...props} />);
  const button = screen.getByRole('button', { name: label });
  button.focus();
  fireEvent.click(button);
  expect(update).toHaveBeenCalledExactlyOnceWith(target);
  rerender(<StorageClassSection {...props} pending={target} />);
  expect(createWrapper(container).findButton()?.findLoadingIndicator()?.getElement()).toBeInTheDocument();
  expect(button).toHaveFocus();
  fireEvent.click(button);
  expect(update).toHaveBeenCalledTimes(1);
});
