import { ACMClient } from '@aws-sdk/client-acm';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { present } from '../../../../../../../test/home-test-kit';
import { AreaRootContext } from '../../../../area-root';
import { AreaFlash } from '../../../../components/area-flash';
import type { AreaConnection } from '../../../../components/emulator-line';
import { PageFlashContext } from '../../../../components/page-flash';
import { useAreaFlash } from '../../../../components/use-area-flash';
import { useResourceRead } from '../../shared/queries';
import { ResourceTags, useResourceTags } from './tags';

const ENDPOINT = 'arn:aws:acm:us-east-1:000000000000:acme-endpoint/tagged/%2F';
const KINDS = [
  ['ACME endpoint', ENDPOINT],
  ['domain validation', `${ENDPOINT}/acme-domain-validation/one`],
  ['external account binding', `${ENDPOINT}/acme-external-account-binding/one`],
] as const;
const connection: AreaConnection = {
  engineOrigin: 'http://127.0.0.1:8318',
  result: { kind: 'connected', checkedAt: 0, emulator: { port: 9318, endpoint: 'https://127.0.0.1:9318' } },
};

type Request = (input: unknown, signal: AbortSignal) => Promise<unknown>;
const requests = {
  ListTagsForResource: vi.fn<Request>(),
  TagResource: vi.fn<Request>(),
  UntagResource: vi.fn<Request>(),
};
const { ListTagsForResource: tags, TagResource: save, UntagResource: remove } = requests;
/** The page's own read of the resource the tags belong to. */
const detail = vi.fn<(arn: string) => Promise<string>>();

beforeEach(() => {
  for (const [operation, request] of Object.entries(requests)) {
    request.mockReset().mockRejectedValue(new Error(`Unexpected ${operation}`));
  }
  tags.mockResolvedValue(held({ stage: 'local', team: 'one' }));
  detail.mockReset().mockResolvedValue('read');
  vi.spyOn(
    ACMClient.prototype as unknown as {
      send: (command: { input: unknown }, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) => {
    const operation = command.constructor.name.replace(/Command$/, '') as keyof typeof requests;
    return requests[operation](command.input, abortSignal);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function held(record: Record<string, string>) {
  return { Tags: Object.entries(record).map(([Key, Value]) => ({ Key, Value })) };
}

function refusal(status: number, name: string, message: string) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode: status } };
}

function hold() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

/** A detail page as each of the three kinds has one: its own read, its tags and a Refresh of both. */
function DetailPage({ arn, kind }: { arn: string; kind: string }) {
  const read = useResourceRead(connection.engineOrigin, arn, 'Describe', (_, target) => detail(target));
  const tagRead = useResourceTags(connection.engineOrigin, arn);
  function handleRefresh() {
    read.refresh();
    tagRead.refresh();
  }
  return (
    <>
      <p>Detail: {read.value ?? 'loading'}</p>
      <button onClick={handleRefresh}>Refresh</button>
      <ResourceTags arn={arn} kind={kind} read={tagRead} connection={connection} onChanged={handleRefresh} />
    </>
  );
}

function Area({ arn, kind }: { arn: string; kind: string }) {
  const root = useRef<HTMLDivElement>(null);
  const flash = useAreaFlash('/aws/acm', 0, true);
  return (
    <div ref={root}>
      <AreaRootContext.Provider value={root}>
        <PageFlashContext.Provider value={flash.pageFlash}>
          {flash.shown && <AreaFlash result={flash.shown} onDismiss={flash.dismiss} onAnnounce={flash.announce} />}
          <DetailPage key={arn} arn={arn} kind={kind} />
        </PageFlashContext.Provider>
      </AreaRootContext.Provider>
    </div>
  );
}

async function openPage([kind, arn]: (typeof KINDS)[number] = KINDS[0]) {
  const client = new QueryClient();
  const page = (props: { arn: string; kind: string }) => (
    <QueryClientProvider client={client}>
      <RouterProvider key={props.arn} router={createMemoryRouter([{ path: '/', element: <Area {...props} /> }])} />
    </QueryClientProvider>
  );
  const view = render(page({ arn, kind }));
  await screen.findByText('Detail: read');
  return { show: ([nextKind, next]: (typeof KINDS)[number]) => view.rerender(page({ arn: next, kind: nextKind })) };
}

const inputs = (request: typeof tags) => request.mock.calls.map(([input]) => input);
const flash = () => present(createWrapper().findFlashbar()?.findItems()[0], 'flash').getElement();
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
const dialogButton = async (name: string | RegExp) =>
  within(await screen.findByRole('dialog')).findByRole('button', { name });
const press = async (name: string | RegExp) => fireEvent.click(await dialogButton(name));
const box = (name: string) => screen.findByRole('textbox', { name });
const setText = async (name: string, value: string) => fireEvent.change(await box(name), { target: { value } });

/** The rows shown, once they are read. */
async function shown() {
  await waitFor(() => expect(screen.queryByText('Loading tags…')).not.toBeInTheDocument());
  const table = present(createWrapper().findTable(), 'tags table');
  return Object.fromEntries(
    table
      .findRows()
      .map((_, index) => [1, 2].map((column) => table.findBodyCell(index + 1, column)?.getElement().textContent)),
  ) as Record<string, string>;
}

async function openEditor() {
  await shown();
  fireEvent.click(screen.getByRole('button', { name: /^Edit tags/ }));
  await box('Value of team');
}

async function openRemoval(key: string) {
  fireEvent.click(await screen.findByRole('button', { name: `Remove tag ${key}` }));
  return screen.findByRole('dialog');
}

describe.each(KINDS)('the tags of one %s', (kind, arn) => {
  it('are read, changed by key and removed by key alone on its exact ARN', async () => {
    save.mockResolvedValue({});
    remove.mockResolvedValue({});
    await openPage([kind, arn] as (typeof KINDS)[number]);
    expect(await shown()).toEqual({ stage: 'local', team: 'one' });
    expect(inputs(tags)).toStrictEqual([{ ResourceArn: arn }]);

    await openEditor();
    await setText('Value of team', 'two');
    await press('Add tag');
    await setText('Key 3', 'alone');
    tags.mockResolvedValue(held({ alone: '', stage: 'local', team: 'two' }));
    await press('Save tags');
    await screen.findByText('Tags updated.');
    expect(await shown()).toEqual({ alone: '', stage: 'local', team: 'two' });
    expect(inputs(save)).toStrictEqual([{ ResourceArn: arn, Tags: [{ Key: 'team', Value: 'two' }, { Key: 'alone' }] }]);
    await closed();

    const dialog = await openRemoval('stage');
    expect(dialog).toHaveTextContent(`Remove tag stage from ${arn} in your local emulator?`);
    expect(remove).not.toHaveBeenCalled();
    tags.mockResolvedValue({ Tags: [] });
    await press('Remove tag');
    await closed();
    expect(await screen.findByText(`No tags for this ${kind}.`)).toBeInTheDocument();
    expect(inputs(remove)).toStrictEqual([{ ResourceArn: arn, TagKeys: ['stage'] }]);
  });

  describe.each(['the tags', 'the detail'])('with %s read again first', (first) => {
    it.each([
      ['an added tag', { stage: 'local', team: 'one', added: 'new' }],
      ['an overwritten tag', { stage: 'local', team: 'new' }],
      ['a removed tag', { stage: 'local' }],
    ])('keep the receipt and the current rows of %s', async (change, after) => {
      save.mockResolvedValue({});
      remove.mockResolvedValue({});
      await openPage([kind, arn] as (typeof KINDS)[number]);
      if (change === 'a removed tag') {
        await openRemoval('team');
      } else {
        await openEditor();
        if (change === 'an added tag') {
          await press('Add tag');
          await setText('Key 3', 'added');
          await setText('Value 3', 'new');
        } else {
          await setText('Value of team', 'new');
        }
      }
      const [tagRead, detailRead] = [hold(), hold()];
      tags.mockReturnValueOnce(tagRead.promise);
      detail.mockReturnValueOnce(detailRead.promise as Promise<string>);
      await press(change === 'a removed tag' ? 'Remove tag' : 'Save tags');
      await screen.findByText('Tags updated.');
      await closed();
      const answers = [() => tagRead.resolve(held(after)), () => detailRead.resolve('read again')];
      if (first === 'the detail') answers.reverse();
      for (const answer of answers) {
        await act(() => answer());
        expect(flash()).toHaveTextContent('Tags updated.');
      }
      await screen.findByText('Detail: read again');
      expect(await shown()).toEqual(after);
    });
  });
});

it('keeps what one write did apart from the refusal of the next', async () => {
  save.mockResolvedValue({});
  remove.mockRejectedValueOnce(refusal(400, 'ValidationException', 'Not now'));
  await openPage();
  await openEditor();
  await setText('Value of team', 'two');
  tags.mockResolvedValue(held({ stage: 'local', team: 'two' }));
  await press('Save tags');
  await screen.findByText('Tags updated.');
  await closed();
  await openRemoval('stage');
  await press('Remove tag');
  await screen.findByText('Could not remove the tag.');
  expect(screen.getByRole('dialog')).toHaveTextContent('UntagResource failed. ValidationException: Not now');
  expect(flash()).toHaveTextContent('Tags updated.');
  expect(await shown()).toEqual({ stage: 'local', team: 'two' });
  await press('Cancel');
  await closed();

  save.mockRejectedValueOnce(refusal(403, 'AccessDeniedException', 'Not allowed'));
  remove.mockResolvedValue({});
  await openRemoval('stage');
  tags.mockResolvedValue(held({ team: 'two' }));
  await press('Remove tag');
  await closed();
  await openEditor();
  await setText('Value of team', 'three');
  await press('Save tags');
  await screen.findByText('Could not update tags.');
  expect(screen.getByRole('dialog')).toHaveTextContent('Not allowed');
  expect(await box('Value of team')).toHaveValue('three');
  expect(await shown()).toEqual({ team: 'two' });
});

it('shows an outside change after Refresh, on the resource it belongs to alone', async () => {
  const { show } = await openPage();
  await shown();
  tags.mockResolvedValue(held({ outside: 'new' }));
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await screen.findByRole('rowheader', { name: 'outside' });
  expect(await shown()).toEqual({ outside: 'new' });

  const late = hold();
  tags.mockReturnValueOnce(late.promise);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await waitFor(() => expect(tags).toHaveBeenCalledTimes(3));
  tags.mockResolvedValue(held({ other: 'resource' }));
  show(KINDS[1]);
  await screen.findByRole('rowheader', { name: 'other' });
  await act(() => late.resolve(held({ late: 'answer' })));
  expect(await shown()).toEqual({ other: 'resource' });
  expect(inputs(tags).at(-1)).toStrictEqual({ ResourceArn: KINDS[1][1] });
});

describe('a failed read', () => {
  it.each([
    ['a denial', refusal(403, 'AccessDeniedException', 'Denied locally'), ['Access denied', 'Denied locally']],
    ['a refusal', refusal(400, 'ValidationException', 'Refused'), ['Could not load tags.', 'Refused']],
    ['a silent engine', new TypeError('network'), ['Reconnect to the engine and retry.']],
    ['a silent emulator', refusal(503, 'EmulatorUnavailable', 'Stopped'), ['Start the local emulator and retry.']],
  ])('shows %s and recovers on Retry', async (_, failure, texts) => {
    tags.mockRejectedValueOnce(failure);
    await openPage();
    const alert = await screen.findByRole('alert');
    for (const text of texts) expect(alert).toHaveTextContent(text);
    expect(screen.queryByText(/^No tags for/)).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await screen.findByRole('rowheader', { name: 'team' });
  });

  it('names an operation the emulator does not implement', async () => {
    tags.mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    await openPage();
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(document.body).toHaveTextContent('501 Not Implemented for ListTagsForResource');
  });
});

describe.each([
  ['saving', openEditor, () => screen.getByRole('button', { name: 'Edit tags' }), save],
  ['removing', () => openRemoval('team'), () => screen.getByRole('button', { name: 'Remove tag team' }), remove],
] as const)('%s', (_, openDialog, opener, request) => {
  it.each(['Cancel', 'Escape'])('writes nothing on %s and gives focus back', async (way) => {
    await openPage();
    await shown();
    opener().focus();
    await openDialog();
    const inside = await dialogButton('Cancel');
    inside.focus();
    if (way === 'Cancel') fireEvent.click(inside);
    else fireEvent.keyDown(inside, { key: 'Escape', code: 'Escape', keyCode: 27 });
    await closed();
    await waitFor(() => expect(opener()).toHaveFocus());
    expect(request).not.toHaveBeenCalled();
  });
});
