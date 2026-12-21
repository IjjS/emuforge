import {
  BadRequestException,
  ListConfigurationSetsCommand,
  SESv2Client,
  type ListConfigurationSetsResponse,
} from '@aws-sdk/client-sesv2';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../test/area-preload';
import { CREATE_IDENTITY_PATH } from '../paths';
import { ConfigurationSetField } from './configuration-set-field';

const { AreaLayout } = await preloadArea(() => import('../../../area-layout'));
const engineOrigin = 'http://127.0.0.1:8310';
const emulator = { port: 9310, endpoint: 'https://127.0.0.1:9310' };
const list =
  vi.fn<
    (input: ListConfigurationSetsCommand['input'], signal: AbortSignal) => Promise<ListConfigurationSetsResponse>
  >();
const missing = "Not in the emulator's list";

beforeEach(() => {
  list.mockReset();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.spyOn(
    SESv2Client.prototype as {
      send: (command: ListConfigurationSetsCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) => list(command.input, abortSignal));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function open(mode: 'create' | 'edit', start?: string) {
  const change = vi.fn<(value: string | undefined) => void>();
  function Form() {
    const [value, setValue] = useState(start);
    return (
      <>
        <label>
          Name
          <input defaultValue="Staged change" />
        </label>
        <ConfigurationSetField
          connection={{ engineOrigin, result: undefined }}
          mode={mode}
          start={start}
          value={value}
          onChange={(next) => {
            change(next);
            setValue(next);
          }}
        />
      </>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Form />
    </QueryClientProvider>,
  );
  return change;
}

function select() {
  const field = createWrapper()
    .findAllFormFields()
    .find((item) => item.findLabel()?.getElement().textContent === 'Default configuration set');
  const selector = field?.findControl()?.findSelect();
  if (selector == null) throw new Error('Expected a configuration set selector.');
  return selector;
}

const trigger = () => select().findTrigger().getElement();
const option = (value: string) => select().findDropdown().findOptionByValue(value)?.getElement();
const openChoices = () => act(() => select().openDropdown());
const choose = (value: string) => act(() => select().selectOptionByValue(value));
const loadMore = () => fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
const inputs = () => list.mock.calls.map(([input]) => input);
const expectChoice = (value: string) => waitFor(() => expect(option(value)).toBeInTheDocument());

function hold() {
  let resolve!: (answer: ListConfigurationSetsResponse) => void;
  const pending = new Promise<ListConfigurationSetsResponse>((settle) => {
    resolve = settle;
  });
  return { pending, resolve };
}

it('reads only on opening, keeps opaque tokens and sees new names each time it opens', async () => {
  const first = hold();
  const token = ' next +/%2F= ';
  list
    .mockReturnValueOnce(first.pending)
    .mockResolvedValueOnce({ ConfigurationSets: ['later'] })
    .mockResolvedValueOnce({ ConfigurationSets: ['new-outside-set'] });
  const change = open('create');
  expect(trigger()).toHaveTextContent('Leave the identity without a default configuration set.');
  expect(list).not.toHaveBeenCalled();

  openChoices();
  expect(await screen.findByText('Loading configuration sets')).toBeInTheDocument();
  await waitFor(() => expect(inputs()).toStrictEqual([{ PageSize: 25 }]));
  await act(() => first.resolve({ ConfigurationSets: ['outside-set', 'None'], NextToken: token }));
  await expectChoice('outside-set');
  expect(option('outside-set')).toHaveTextContent(/^outside-set$/);
  expect(option('')).toHaveTextContent('Leave the identity without a default configuration set.');

  loadMore();
  await expectChoice('later');
  expect(option('outside-set')).toBeInTheDocument();
  expect(inputs()).toStrictEqual([{ PageSize: 25 }, { PageSize: 25, NextToken: token }]);
  choose('None');
  expect(change).toHaveBeenLastCalledWith('None');
  expect(trigger()).toHaveTextContent(/^None$/);

  openChoices();
  await expectChoice('new-outside-set');
  expect(option('outside-set')).toBeUndefined();
  expect(option('later')).toBeUndefined();
  expect(inputs()).toStrictEqual([{ PageSize: 25 }, { PageSize: 25, NextToken: token }, { PageSize: 25 }]);
  choose('');
  expect(change).toHaveBeenLastCalledWith(undefined);
});

it('shows the empty listing with an edit-specific description of None', async () => {
  list.mockResolvedValueOnce({});
  open('edit');
  expect(trigger()).toHaveTextContent('Remove the default configuration set.');
  openChoices();
  expect(await screen.findByText('No configuration sets')).toBeInTheDocument();
  expect(option('')).toHaveTextContent('Remove the default configuration set.');
});

it('retries the failed later page without losing earlier choices or form values', async () => {
  const token = 'try+again==';
  const refusal = 'Configuration sets on this page could not be read';
  list
    .mockResolvedValueOnce({ ConfigurationSets: ['first'], NextToken: token })
    .mockRejectedValueOnce(new BadRequestException({ $metadata: { httpStatusCode: 400 }, message: refusal }))
    .mockResolvedValueOnce({ ConfigurationSets: ['second'] });
  const change = open('edit', 'first');
  openChoices();
  await expectChoice('first');
  loadMore();
  await screen.findByText(`The configuration sets could not be loaded: BadRequestException: ${refusal}`);
  expect(option('first')).toBeInTheDocument();
  expect(trigger()).toHaveTextContent('first');
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Staged change');
  expect(change).not.toHaveBeenCalled();

  const retry = select().findErrorRecoveryButton();
  expect(retry?.getElement()).toHaveAccessibleName('Retry');
  act(() => retry?.click());
  await expectChoice('second');
  expect(option('first')).toBeInTheDocument();
  expect(inputs()).toStrictEqual([
    { PageSize: 25 },
    { PageSize: 25, NextToken: token },
    { PageSize: 25, NextToken: token },
  ]);
});

it('shows the named unavailable operation when listing returns 501', async () => {
  list.mockRejectedValueOnce({ name: 'NotImplemented', $metadata: { httpStatusCode: 501 } });
  const change = open('edit', 'held-name');
  openChoices();
  await screen.findByText(/Not implemented by the emulator.*501 Not Implemented for ListConfigurationSets/);
  expect(trigger()).toHaveTextContent('held-name');
  expect(trigger()).not.toHaveTextContent(missing);
  expect(change).not.toHaveBeenCalled();
});

it.each(['found later', 'missing'])('keeps a starting name until it is replaced when %s', async (outcome) => {
  const start = 'starting-name';
  list
    .mockResolvedValueOnce({ ConfigurationSets: ['first'], NextToken: 'next' })
    .mockResolvedValueOnce({ ConfigurationSets: [outcome === 'found later' ? start : 'other'] });
  const change = open('edit', start);
  expect(trigger()).toHaveTextContent(start);
  expect(trigger()).not.toHaveTextContent(missing);
  openChoices();
  await expectChoice('first');
  expect(trigger()).not.toHaveTextContent(missing);
  expect(option(start)).toBeUndefined();

  loadMore();
  if (outcome === 'found later') {
    await expectChoice(start);
    expect(trigger()).not.toHaveTextContent(missing);
  } else {
    await expectChoice('other');
    expect(trigger()).toHaveTextContent(missing);
  }
  expect(trigger()).toHaveTextContent(start);
  expect(change).not.toHaveBeenCalled();
  choose('first');
  expect(change).toHaveBeenLastCalledWith('first');
  expect(trigger()).toHaveTextContent('first');
  expect(trigger()).not.toHaveTextContent(missing);
});

it('drops the old selection and an unfinished choice read when the area changes target', async () => {
  const old = hold();
  list
    .mockResolvedValueOnce({ ConfigurationSets: ['original-set'] })
    .mockReturnValueOnce(old.pending)
    .mockResolvedValueOnce({ ConfigurationSets: ['replacement-set'] });
  const client = new QueryClient();
  const onPageTitle = vi.fn();
  const onContentTarget = vi.fn();

  function area(generation: number, target: string) {
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[CREATE_IDENTITY_PATH]}>
          <AreaLayout
            connection={{ engineOrigin, result: { kind: 'connected', emulator, target, checkedAt: 0 } }}
            targetGeneration={generation}
            headerSelector="header"
            onPageTitle={onPageTitle}
            onContentTarget={onContentTarget}
            routeChanges={0}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
  }

  const view = render(area(0, 'Original'));
  await screen.findByRole('heading', { level: 1, name: 'Create email identity' });
  openChoices();
  await expectChoice('original-set');
  choose('original-set');
  expect(trigger()).toHaveTextContent('original-set');
  openChoices();
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));

  view.rerender(area(1, 'Replacement'));
  expect(trigger()).toHaveTextContent('Leave the identity without a default configuration set.');
  openChoices();
  await expectChoice('replacement-set');
  await act(() => old.resolve({ ConfigurationSets: ['obsolete-set'], NextToken: 'obsolete-token' }));
  expect(list.mock.calls[1]?.[1].aborted).toBe(true);
  expect(option('original-set')).toBeUndefined();
  expect(option('obsolete-set')).toBeUndefined();
  expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  expect(inputs()).toStrictEqual([{ PageSize: 25 }, { PageSize: 25 }, { PageSize: 25 }]);
});
