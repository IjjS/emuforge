import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import { allocateAddress, listAddresses, type AllocatedAddress, type ElasticAddress } from '../address-api';

vi.mock('../address-api', async (original) => ({
  ...(await original<typeof import('../address-api')>()),
  allocateAddress: vi.fn(),
  listAddresses: vi.fn(),
}));

// The screens as the service registers them, whether or not `screens.ts` already collects them.
vi.mock('../screens', async (original) => {
  const { SCREENS } = await original<typeof import('../screens')>();
  const { addressScreens } = await import('../address-screens');
  return { SCREENS: [...SCREENS.filter((screen) => !addressScreens.includes(screen)), ...addressScreens] };
});

const endpoint = 'http://127.0.0.1:8311';
const list = '/aws/ec2/addresses';
const connection: AreaConnection = {
  engineOrigin: endpoint,
  result: { kind: 'connected', checkedAt: 0, emulator: { port: 9311, endpoint: 'https://127.0.0.1:9311' } },
};
const allocated: AllocatedAddress = { publicIp: '3.0.0.9', allocationId: 'eipalloc-9' };
const page = createWrapper(document.body);

function Area() {
  const { pathname } = useLocation();
  const [visit, setVisit] = useState({ pathname, count: 0 });
  if (pathname !== visit.pathname) setVisit({ pathname, count: visit.count + 1 });
  return (
    <AwsArea
      headerSelector="#top-bar"
      onPageTitle={() => undefined}
      onContentTarget={() => undefined}
      routeChanges={visit.count}
      connection={connection}
    />
  );
}

async function open() {
  const router = createMemoryRouter([{ path: '/aws/*', element: <Area /> }], {
    initialEntries: [`${list}/allocate`],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(page.findForm()).not.toBeNull());
  return router;
}

function formAction(name: 'Cancel' | 'Allocate Elastic IP address') {
  const action = page.findForm()?.findActions()?.findAllButtons()[name === 'Cancel' ? 0 : 1];
  if (action === undefined) throw new Error(`Missing ${name}`);
  expect(action.getElement()).toHaveTextContent(name);
  return action;
}
const submit = () => act(() => formAction('Allocate Elastic IP address').click());
const cancel = () => act(() => formAction('Cancel').click());

function editor() {
  const found = page.findAttributeEditor();
  if (found === null) throw new Error('Missing tags');
  return found;
}

function addTag(key: string, value: string) {
  act(() => editor().findAddButton().click());
  const row = editor().findRows().at(-1);
  act(() => row?.findField(1)?.findControl()?.findInput()?.setInputValue(key));
  act(() => row?.findField(2)?.findControl()?.findInput()?.setInputValue(value));
}

const tagRows = () =>
  editor()
    .findRows()
    .map((row) =>
      [1, 2].map((index) => row.findField(index)?.findControl()?.findInput()?.findNativeInput().getElement().value),
    );

const refusal = () => page.findForm()?.findContent()?.findAlert();
const success = () => page.findFlashbar()?.findItemsByType('success')[0]?.findContent()?.getElement();

async function answerDiscard(answer: 'Keep editing' | 'Discard') {
  await waitFor(() =>
    expect(page.findModal()?.findHeader().getElement()).toHaveTextContent('Discard what you entered?'),
  );
  const button = page.findModal()?.findFooter()?.findAllButtons()[answer === 'Keep editing' ? 0 : 1];
  expect(button?.getElement()).toHaveTextContent(answer);
  act(() => button?.click());
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.mocked(listAddresses).mockResolvedValue([]);
  vi.mocked(allocateAddress).mockResolvedValue(allocated);
});

afterEach(() => vi.unstubAllGlobals());

describe('allocate an Elastic IP address', () => {
  it('sends no setting for the defaults and names the result on the list before its row arrives', async () => {
    const read = deferred<ElasticAddress[]>();
    vi.mocked(listAddresses).mockReturnValue(read.promise);
    const router = await open();
    expect(page.findForm()?.findContent()?.getElement()).toHaveTextContent(
      'Use the default VPC domain and network border group.',
    );
    submit();
    await waitFor(() => expect(router.state.location.pathname).toBe(list));
    expect(allocateAddress).toHaveBeenCalledExactlyOnceWith(endpoint, {}, expect.any(AbortSignal));
    await waitFor(() => expect(success()).toHaveTextContent('Allocated 3.0.0.9 (eipalloc-9).'));
    expect(page.findTable()?.findLoadingText()).not.toBeNull();
    await act(async () => {
      read.resolve([{ ...allocated, tags: [{ key: 'team', value: 'core' }] }]);
      await read.promise;
    });
    await waitFor(() => expect(page.findTable()?.findRows()).toHaveLength(1));
    expect(success()).toHaveTextContent('Allocated 3.0.0.9 (eipalloc-9).');
  });

  it('keeps the result when the list answers at once', async () => {
    vi.mocked(listAddresses).mockResolvedValue([{ ...allocated, tags: [] }]);
    const router = await open();
    submit();
    await waitFor(() => expect(router.state.location.pathname).toBe(list));
    await waitFor(() => expect(page.findTable()?.findRows()).toHaveLength(1));
    expect(page.findTable()?.findRows()[0]?.getElement()).toHaveTextContent('eipalloc-9');
    await waitFor(() => expect(success()).toHaveTextContent('Allocated 3.0.0.9 (eipalloc-9).'));
  });

  it('sends the tags alone, in their order, an empty value included', async () => {
    const router = await open();
    addTag('team', 'core');
    addTag('empty', '');
    submit();
    await waitFor(() => expect(router.state.location.pathname).toBe(list));
    expect(allocateAddress).toHaveBeenCalledExactlyOnceWith(
      endpoint,
      {
        tags: [
          { key: 'team', value: 'core' },
          { key: 'empty', value: '' },
        ],
      },
      expect.any(AbortSignal),
    );
  });

  it('holds back a key without a name and a key used twice', async () => {
    await open();
    addTag('', 'core');
    addTag('team', 'a');
    addTag('team', 'b');
    submit();
    expect(editor().findRows()[0]?.findField(1)?.findError()?.getElement()).toHaveTextContent('Enter a key.');
    expect(editor().findRows()[2]?.findField(1)?.findError()?.getElement()).toHaveTextContent(
      'This key is already used.',
    );
    expect(allocateAddress).not.toHaveBeenCalled();
  });

  it('sends once while pending, then shows a reserved key’s refusal as text and keeps the rows', async () => {
    const write = deferred<AllocatedAddress>();
    vi.mocked(allocateAddress).mockReturnValue(write.promise);
    const router = await open();
    addTag('aws:team', 'core');
    submit();
    submit();
    expect(allocateAddress).toHaveBeenCalledOnce();
    expect(formAction('Cancel').isDisabled()).toBe(true);
    expect(success()).toBeUndefined();
    act(() =>
      write.reject(
        new RequestError({
          kind: 'other',
          operation: 'AllocateAddress',
          code: 'InvalidParameterValue',
          message: '<b>aws:</b> is reserved',
        }),
      ),
    );
    await waitFor(() =>
      expect(refusal()?.getElement()).toHaveTextContent('InvalidParameterValue: <b>aws:</b> is reserved'),
    );
    expect(refusal()?.findHeader()?.getElement()).toHaveTextContent('Allocate Elastic IP address failed');
    expect(tagRows()).toEqual([['aws:team', 'core']]);
    expect(router.state.location.pathname).toBe(`${list}/allocate`);
    vi.mocked(allocateAddress).mockResolvedValue(allocated);
    submit();
    await waitFor(() => expect(router.state.location.pathname).toBe(list));
  });

  it.each<[RequestFailure, string, boolean]>([
    [{ kind: 'access-denied', operation: 'AllocateAddress', message: 'No policy' }, 'Access denied', false],
    [
      { kind: 'engine-did-not-answer', operation: 'AllocateAddress' },
      `The EmuForge engine at ${endpoint} did not answer`,
      false,
    ],
    [
      { kind: 'emulator-did-not-answer', operation: 'AllocateAddress', message: 'Gone' },
      'The emulator did not answer',
      false,
    ],
    [{ kind: 'not-implemented', operation: 'AllocateAddress' }, 'Not implemented by the emulator', true],
  ])('shows %o as its own state', async (failure, header, unavailable) => {
    vi.mocked(allocateAddress).mockRejectedValue(new RequestError(failure));
    await open();
    submit();
    await waitFor(() => expect(refusal()?.findHeader()?.getElement()).toHaveTextContent(header));
    if (unavailable) expect(refusal()?.getElement()).toHaveTextContent('AllocateAddress');
    expect(formAction('Allocate Elastic IP address').isDisabled()).toBe(unavailable);
  });

  it('leaves at once untouched or restored, and asks before it discards a row', async () => {
    const router = await open();
    addTag('team', 'core');
    cancel();
    await answerDiscard('Keep editing');
    await waitFor(() => expect(page.findModal()).toBeNull());
    expect(tagRows()).toEqual([['team', 'core']]);
    cancel();
    await answerDiscard('Discard');
    await waitFor(() => expect(router.state.location.pathname).toBe(list));

    await act(() => router.navigate(`${list}/allocate`));
    await waitFor(() => expect(page.findForm()).not.toBeNull());
    addTag('team', 'core');
    act(() => editor().findRows()[0]?.findRemoveButton()?.click());
    cancel();
    await waitFor(() => expect(router.state.location.pathname).toBe(list));
    expect(allocateAddress).not.toHaveBeenCalled();
  });
});
