import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

import type { useResourceTags } from '../queries';
import { TagsTable } from './tags-table';

function open(tags: Partial<ReturnType<typeof useResourceTags>> = {}, disabled = false) {
  const refresh = vi.fn();
  const manage = vi.fn();
  render(
    <MemoryRouter>
      <TagsTable
        connection={{ engineOrigin: 'http://127.0.0.1:8323', result: undefined }}
        tags={{ value: undefined, loading: false, failure: undefined, refresh, ...tags }}
        things="rule tags"
        disabled={disabled}
        onManage={manage}
      />
    </MemoryRouter>,
  );
  return { refresh, manage, manageButton: screen.getByRole('button', { name: 'Manage tags' }) };
}

it('shows the tag keys and values with their whitespace intact', () => {
  const { manage, manageButton } = open({ value: { ' cost  center ': ' Team  A ' } });
  const table = within(screen.getByRole('table', { name: 'Tags' }));
  expect(table.getByRole('columnheader', { name: 'Key' })).toBeVisible();
  expect(table.getByRole('columnheader', { name: 'Value' })).toBeVisible();
  expect(table.getByRole('rowheader').textContent).toBe(' cost  center ');
  expect(table.getByRole('cell').textContent).toBe(' Team  A ');
  fireEvent.click(manageButton);
  expect(manage).toHaveBeenCalledOnce();
});

it.each([
  [{ loading: true }, 'Loading tags'],
  [{ value: {} }, 'No tags'],
])('renders the tag read state %j and disables Manage tags as given', (tags, message) => {
  const { manage, manageButton } = open(tags, true);
  expect(screen.getByText(message, { exact: true })).toBeVisible();
  expect(manageButton).toBeDisabled();
  fireEvent.click(manageButton);
  expect(manage).not.toHaveBeenCalled();
});

it('shows the shared failure and retries the tags read', () => {
  const { refresh } = open({
    failure: { kind: 'other', operation: 'ListTagsForResource', code: 'ValidationException', message: 'Bad ARN' },
  });
  const failure = within(screen.getByRole('table', { name: 'Tags' })).getByRole('cell');
  expect(within(failure).getByText('The rule tags could not be read')).toBeVisible();
  expect(failure).toHaveTextContent('ValidationException: Bad ARN');
  fireEvent.click(within(failure).getByRole('button', { name: 'Retry' }));
  expect(refresh).toHaveBeenCalledOnce();
});
