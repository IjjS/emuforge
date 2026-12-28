import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { present } from '../../../../../../test/home-test-kit';
import { creationDateText } from '../../../components/format-date';
import { WORK_GROUPS_PATH } from '../paths';
import { FakeAthena, paged, refused, renderAthena, type Pages } from '../shared/athena-kit.test';
import { WorkGroupsPage } from './list';

const LIST = 'ListWorkGroups';

const pages: Pages = ({ pathname, connection }) =>
  pathname === WORK_GROUPS_PATH ? <WorkGroupsPage connection={connection} /> : <p>Elsewhere</p>;

let athena: FakeAthena;

beforeEach(() => {
  athena = new FakeAthena().install();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const press = (name: string) => act(async () => fireEvent.click(screen.getByRole('button', { name })));
const listed = (...names: string[]) => Response.json({ WorkGroups: names.map((Name) => ({ Name })) });
const table = () => present(createWrapper().findTable(), 'the table');
const rows = () =>
  table()
    .findRows()
    .map((row) => [...row.getElement().children].map(({ textContent }) => textContent));
const shows = (...names: string[]) => waitFor(() => expect(rows().map(([name]) => name)).toEqual(names));

describe('the Work groups list', () => {
  it('shows what the emulator lists of each group, in its order', async () => {
    const CreationTime = 1_798_419_221;
    athena.handlers[LIST] = paged('WorkGroups', [
      [
        {
          Name: 'reports',
          State: 'DISABLED',
          Description: 'two  spaces',
          EngineVersion: { SelectedEngineVersion: 'AUTO', EffectiveEngineVersion: 'Athena engine version 3' },
          CreationTime,
        },
        {
          Name: 'primary',
          State: 'ENABLED',
          Description: '',
          EngineVersion: { SelectedEngineVersion: 'v3', EffectiveEngineVersion: 'v3' },
        },
        { Name: 'bare' },
      ],
    ]);
    renderAthena(athena, WORK_GROUPS_PATH, pages);
    await shows('reports', 'primary', 'bare');
    expect(
      table()
        .findColumnHeaders()
        .map((header) => header.getElement().textContent),
    ).toEqual(['Name', 'State', 'Description', 'Engine version', 'Created']);
    expect(rows()).toEqual([
      [
        'reports',
        'DISABLED',
        'two  spaces',
        'AUTOEffective: Athena engine version 3',
        creationDateText(new Date(CreationTime * 1000)),
      ],
      ['primary', 'ENABLED', '-', 'v3', '-'],
      ['bare', '-', '-', '-', '-'],
    ]);
  });

  it('links each name to its own address, dots included, and leads to creation', async () => {
    athena.handlers[LIST] = () => listed('.', '..', 'a.b', 'primary');
    const view = renderAthena(athena, WORK_GROUPS_PATH, pages);
    await shows('.', '..', 'a.b', 'primary');
    const hrefs = table()
      .findRows()
      .map((row) => row.find('a')?.getElement().getAttribute('href'));
    expect(hrefs).toEqual(['v.', 'v..', 'va.b', 'vprimary'].map((segment) => `${WORK_GROUPS_PATH}/item/${segment}`));
    await act(async () => fireEvent.click(screen.getByRole('link', { name: '..' })));
    expect(view.address()).toBe(`${WORK_GROUPS_PATH}/item/v..`);
    await view.go(-1);
    await act(async () => fireEvent.click(screen.getByRole('link', { name: 'Create work group' })));
    expect(view.address()).toBe(`${WORK_GROUPS_PATH}/new`);
  });

  it('goes through the pages by their tokens and reads the shown one again', async () => {
    athena.handlers[LIST] = paged('WorkGroups', [[{ Name: 'a' }], [{ Name: 'b' }]]);
    renderAthena(athena, WORK_GROUPS_PATH, pages);
    await shows('a');
    await press('Next page');
    await shows('b');
    athena.handlers[LIST] = paged('WorkGroups', [[{ Name: 'a' }], [{ Name: 'b' }, { Name: 'made outside' }]]);
    await press('Refresh');
    await shows('b', 'made outside');
    await press('Previous page');
    await shows('a');
    const second = { MaxResults: 25, NextToken: 't1' };
    expect(athena.asks(LIST)).toEqual([{ MaxResults: 25 }, second, second, { MaxResults: 25 }]);
  });

  it('starts again from the first page with another page size', async () => {
    athena.handlers[LIST] = paged('WorkGroups', [[{ Name: 'a' }], [{ Name: 'b' }]]);
    renderAthena(athena, WORK_GROUPS_PATH, pages);
    await shows('a');
    await press('Next page');
    await shows('b');
    const preferences = present(createWrapper().findCollectionPreferences(), 'the preferences');
    await act(async () => preferences.findTriggerButton().click());
    const modal = present(preferences.findModal(), 'the dialog');
    await act(async () =>
      present(modal.findPageSizePreference()?.findOptions()[0] ?? null, '5')
        .findNativeInput()
        .click(),
    );
    await act(async () => present(modal.findConfirmButton(), 'Confirm').click());
    await shows('a');
    expect(athena.asks(LIST).at(-1)).toEqual({ MaxResults: 5 });
  });

  it('offers the way back from a further page that came back empty', async () => {
    athena.handlers[LIST] = paged('WorkGroups', [[{ Name: 'a' }], []]);
    renderAthena(athena, WORK_GROUPS_PATH, pages);
    await shows('a');
    await press('Next page');
    await screen.findByText('No work groups found on this page.');
    await press('Previous');
    await shows('a');
  });
});

describe('the states of the Work groups list', () => {
  it('says that it reads, and that nothing is there', async () => {
    const answer = athena.hold(LIST);
    renderAthena(athena, WORK_GROUPS_PATH, pages);
    await screen.findByText('Loading work groups…');
    expect(screen.queryByText('No work groups found.')).toBeNull();
    await answer(0, listed());
    await screen.findByText('No work groups found.');
  });

  it.each([
    [
      'refused',
      () => refused('InvalidRequestException', 'Not now.'),
      /Could not load work groups\..*InvalidRequestException: Not now\./,
    ],
    [
      'denied',
      () => refused('AccessDeniedException', 'No permission.'),
      /Access denied.*ListWorkGroups was refused: No permission\./,
    ],
  ])('shows why a refresh was %s in the place of the old rows, and recovers', async (_what, answer, reason) => {
    athena.handlers[LIST] = () => listed('old');
    renderAthena(athena, WORK_GROUPS_PATH, pages);
    await shows('old');
    athena.handlers[LIST] = answer;
    await press('Refresh');
    await waitFor(() => expect(table().getElement().textContent).toMatch(reason));
    expect(table().getElement().textContent).not.toMatch(/old|No work groups found/);
    athena.handlers[LIST] = () => listed('new');
    await press('Retry');
    await shows('new');
  });

  it('names the operation the emulator does not implement, with nothing to retry', async () => {
    athena.handlers[LIST] = () => refused('NotImplemented', 'Not implemented.', 501);
    renderAthena(athena, WORK_GROUPS_PATH, pages);
    await screen.findByText('Not implemented by the emulator');
    screen.getByText(/501 Not Implemented for ListWorkGroups, so Studio cannot show the work groups\./);
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('tells an engine that does not answer from an emulator that does not', async () => {
    athena.handlers[LIST] = () => Promise.reject(new TypeError('Failed to fetch'));
    renderAthena(athena, WORK_GROUPS_PATH, pages);
    await waitFor(() => expect(table().getElement().textContent).toMatch(/The EmuForge engine at .* did not answer/));
    screen.getByText('Could not load work groups.');
    athena.handlers[LIST] = () => refused('EmulatorUnavailable', 'Connection refused.', 502);
    await press('Retry');
    await screen.findByText('The emulator did not answer');
    athena.handlers[LIST] = () => listed('back');
    await press('Retry');
    await shows('back');
  });

  it('shows nothing of the target before, not even its late answer', async () => {
    athena.handlers[LIST] = () => listed('first');
    const view = renderAthena(athena, WORK_GROUPS_PATH, pages);
    await shows('first');
    const answer = athena.hold(LIST);
    await press('Refresh');
    await view.switchTarget('second');
    await screen.findByText('Loading work groups…');
    expect(rows()).toEqual([]);
    await answer(0, listed('late'));
    await screen.findByText('Loading work groups…');
    expect(rows()).toEqual([]);
    await answer(1, listed('second'));
    await shows('second');
  });
});
