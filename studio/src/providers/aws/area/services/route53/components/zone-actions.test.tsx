import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { expect, it, vi } from 'vitest';

import { AreaFlash } from '../../../components/area-flash';
import { PageFlashContext } from '../../../components/page-flash';
import { useAreaFlash } from '../../../components/use-area-flash';
import { zonePath, ZONES_PATH } from '../paths';
import type { HostedZoneDetails } from '../zones-api';
import type { CommentDialog } from './comment-dialog';
import type { DeleteZoneDialog } from './delete-zone-dialog';
import { ZoneActions } from './zone-actions';

vi.mock('./comment-dialog', () => ({
  CommentDialog: ({ comment, onSaved }: Parameters<typeof CommentDialog>[0]) => (
    <div role="dialog" aria-label="Edit comment">
      <span>{comment}</span>
      <button onClick={onSaved}>Report saved</button>
    </div>
  ),
}));
vi.mock('./delete-zone-dialog', () => ({
  DeleteZoneDialog: ({ id, name, onDeleted, onGone }: Parameters<typeof DeleteZoneDialog>[0]) => (
    <div role="dialog" aria-label="Delete hosted zone?">
      <span>{id}</span>
      <span>{name}</span>
      <button onClick={() => onDeleted(name)}>Report deleted</button>
      <button onClick={onGone}>Close after missing read</button>
    </div>
  ),
}));

const zone: HostedZoneDetails = {
  id: 'Z0123456789ABCD',
  name: 'example.test.',
  comment: 'old',
  private: false,
  recordCount: 2,
  nameServers: [],
  vpcs: [],
};
const connection = { result: undefined, engineOrigin: 'http://127.0.0.1:8310' };

function open(value: HostedZoneDetails | undefined) {
  const onChanged = vi.fn();

  function Area() {
    const { pathname } = useLocation();
    const atList = pathname === ZONES_PATH;
    const flash = useAreaFlash(pathname, atList ? 1 : 0, true);
    return (
      <PageFlashContext.Provider value={flash.pageFlash}>
        {flash.shown && <AreaFlash result={flash.shown} onDismiss={flash.dismiss} onAnnounce={flash.announce} />}
        {atList ? <h1>Hosted zones</h1> : <ZoneActions zone={value} connection={connection} onChanged={onChanged} />}
      </PageFlashContext.Provider>
    );
  }

  render(
    <MemoryRouter initialEntries={[zonePath(zone.id)]}>
      <Area />
    </MemoryRouter>,
  );
  return onChanged;
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

it.each([
  { value: zone, available: true },
  { value: undefined, available: false },
])('updates header action availability with the zone read ($available)', ({ value, available }) => {
  open(value);
  for (const name of ['Edit comment', 'Delete']) {
    const button = screen.getByRole('button', { name });
    if (available) expect(button).toBeEnabled();
    else expect(button).toBeDisabled();
  }
});

it('opens the comment dialog with the read comment, then flashes and refreshes after saving', () => {
  const onChanged = open(zone);
  click('Edit comment');
  const dialog = screen.getByRole('dialog', { name: 'Edit comment' });
  expect(within(dialog).getByText('old')).toBeVisible();
  click('Report saved');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText('Comment saved.')).toBeVisible();
  expect(onChanged).toHaveBeenCalledOnce();
});

it('opens the delete dialog for the zone and hands the deletion result to the list', async () => {
  const onChanged = open(zone);
  click('Delete');
  const dialog = within(screen.getByRole('dialog', { name: 'Delete hosted zone?' }));
  expect(dialog.getByText(zone.id)).toBeVisible();
  expect(dialog.getByText(zone.name)).toBeVisible();
  click('Report deleted');
  expect(await screen.findByRole('heading', { name: 'Hosted zones' })).toBeVisible();
  expect(screen.getByText('deleted.', { exact: false })).toHaveTextContent('Hosted zone example.test. deleted.');
  expect(onChanged).not.toHaveBeenCalled();
});

it('goes to the list when the delete dialog closes after finding the zone gone', async () => {
  const onChanged = open(zone);
  click('Delete');
  click('Close after missing read');
  expect(await screen.findByRole('heading', { name: 'Hosted zones' })).toBeVisible();
  expect(onChanged).not.toHaveBeenCalled();
});
