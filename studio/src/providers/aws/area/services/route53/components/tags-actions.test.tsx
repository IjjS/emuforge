import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { PageFlashContext } from '../../../components/page-flash';
import type { ZoneTag } from '../tags-api';
import type { ManageTagsDialog } from './manage-tags-dialog';
import { TagsActions } from './tags-actions';

vi.mock('./manage-tags-dialog', () => ({
  ManageTagsDialog: ({ tags, onSaved, onDismiss }: Parameters<typeof ManageTagsDialog>[0]) => (
    <div role="dialog" aria-label="Manage tags">
      {tags.map(({ key, value }) => (
        <p key={key}>
          {key}={value}
        </p>
      ))}
      <button onClick={onSaved}>Report saved</button>
      <button onClick={onDismiss}>Close unchanged</button>
    </div>
  ),
}));

const tags = [{ key: 'env', value: 'dev' }];

function open(value: ZoneTag[] | undefined) {
  const onChanged = vi.fn();
  const show = vi.fn();
  render(
    <PageFlashContext.Provider value={{ show, handOver: vi.fn() }}>
      <TagsActions
        zoneId="Z0123456789ABCD"
        tags={value}
        connection={{ engineOrigin: 'http://127.0.0.1:8310', result: undefined }}
        onChanged={onChanged}
      />
    </PageFlashContext.Provider>,
  );
  return { onChanged, show };
}

it('enables editing when tags have been read, even if the list is empty', () => {
  open([]);
  expect(screen.getByRole('button', { name: 'Manage tags' })).toBeEnabled();
});

it('disables editing without a successful tags read', () => {
  open(undefined);
  expect(screen.getByRole('button', { name: 'Manage tags' })).toBeDisabled();
});

it('opens with the read tags, then flashes and refreshes on save', () => {
  const { onChanged, show } = open(tags);
  fireEvent.click(screen.getByRole('button', { name: 'Manage tags' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Manage tags' }));
  expect(dialog.getByText('env=dev')).toBeVisible();
  fireEvent.click(dialog.getByRole('button', { name: 'Report saved' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(show).toHaveBeenCalledExactlyOnceWith([{ type: 'success', content: 'Tags saved.' }]);
  expect(onChanged).toHaveBeenCalledOnce();
});

it('closes an unchanged dialog without flashing or refreshing', () => {
  const { onChanged, show } = open(tags);
  fireEvent.click(screen.getByRole('button', { name: 'Manage tags' }));
  fireEvent.click(screen.getByRole('button', { name: 'Close unchanged' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(show).not.toHaveBeenCalled();
  expect(onChanged).not.toHaveBeenCalled();
});
