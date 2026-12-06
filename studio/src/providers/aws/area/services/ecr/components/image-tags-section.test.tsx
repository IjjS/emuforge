import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { ImageTagsSection } from './image-tags-section';

it('shows each tag with its own removal action, or the empty state', () => {
  const remove = vi.fn();
  const { container, rerender } = render(<ImageTagsSection tags={['one', 'two']} onRemove={remove} />);
  const table = createWrapper(container).findTable();
  expect(table?.findBodyCell(1, 1)?.getElement()).toHaveTextContent('one');
  expect(table?.findBodyCell(2, 1)?.getElement()).toHaveTextContent('two');
  fireEvent.click(screen.getByRole('button', { name: 'Remove tag two' }));
  expect(remove).toHaveBeenCalledExactlyOnceWith('two');
  expect(screen.getByRole('button', { name: 'Remove tag one' })).toBeEnabled();
  rerender(<ImageTagsSection tags={[]} onRemove={remove} />);
  expect(screen.getByText('No tags')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Remove tag/ })).not.toBeInTheDocument();
});
