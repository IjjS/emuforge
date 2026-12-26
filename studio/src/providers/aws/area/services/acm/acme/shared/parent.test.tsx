import { ACMClient } from '@aws-sdk/client-acm';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { present } from '../../../../../../../test/home-test-kit';
import type { AreaConnection } from '../../../../components/emulator-line';
import { useParentEndpoint, withParentEndpoint } from './parent-endpoint';
import { ParentField, ParentScope } from './parent-field';

const FIRST = 'arn:aws:acm:us-east-1:000000000000:acme-endpoint/first/%2F &one';
const SECOND = 'arn:aws:acm:us-east-1:000000000000:acme-endpoint/second';
const PATH = '/children';
const connection: AreaConnection = {
  engineOrigin: 'http://127.0.0.1:8318',
  result: { kind: 'connected', checkedAt: 0, emulator: { port: 9318, endpoint: 'https://127.0.0.1:9318' } },
};

type Request = (input: unknown, signal: AbortSignal) => Promise<unknown>;
const list = vi.fn<Request>();
/** Each read a child makes, by its parent. */
const childRead = vi.fn<(arn: string) => void>();

beforeEach(() => {
  list.mockReset().mockImplementation((input) => Promise.resolve(pages(input)));
  childRead.mockReset();
  vi.spyOn(
    ACMClient.prototype as unknown as {
      send: (command: { input: unknown }, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) =>
    command.constructor.name === 'ListAcmeEndpointsCommand'
      ? list(command.input, abortSignal)
      : Promise.reject(new Error(`Unexpected ${command.constructor.name}`)),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

const summary = (AcmeEndpointArn: string, Status = 'ACTIVE') => ({
  AcmeEndpointArn,
  Status,
  EndpointUrl: `https://127.0.0.1:21005/${Status}/directory`,
});

/** The first endpoint on the first page and the second on the next. */
function pages(input: unknown) {
  return (input as { NextToken?: string }).NextToken === undefined
    ? { AcmeEndpoints: [summary(FIRST)], NextToken: ' more+/= ' }
    : { AcmeEndpoints: [summary(SECOND, 'CREATING')] };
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

/** Stands for a list of an endpoint's children: it names the endpoint it was opened for. */
function Children({ arn }: { arn: string }) {
  const [opened] = useState(() => {
    childRead(arn);
    return arn;
  });
  return <p>Children of {opened}</p>;
}

function ScopedPage() {
  const parent = useParentEndpoint(connection.engineOrigin);
  const [entered, setEntered] = useState('');
  return (
    <>
      <ParentField parent={parent} connection={connection} />
      <input aria-label="Entered" value={entered} onChange={(event) => setEntered(event.target.value)} />
      <button onClick={parent.refresh}>Refresh</button>
      <div role="region" aria-label="Scope">
        <ParentScope parent={parent} connection={connection}>
          {({ arn }) => <Children arn={arn} />}
        </ParentScope>
      </div>
    </>
  );
}

function open(address = PATH) {
  const router = createMemoryRouter([{ path: PATH, element: <ScopedPage /> }], { initialEntries: [address] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const field = () => present(createWrapper().findFormField(), 'endpoint field');
const select = () => present(field().findControl()?.findSelect(), 'endpoint choice');
const options = () => select().findDropdown().findOptions();
const dropdown = () => present(select().findDropdown().findOpenDropdown(), 'open list').getElement();
/** What the page shows in the place of the children. */
const scope = () => screen.getByRole('region', { name: 'Scope' });
const scopeStatus = () => createWrapper(scope()).findStatusIndicator()?.getElement().textContent;
const waitForLoading = () => waitFor(() => expect(scopeStatus()).toBe('Loading ACME endpoint…'));
const waitForMissing = () =>
  waitFor(() => expect(scope().textContent).toBe('The local emulator could not find this ACME endpoint.'));
const childrenOf = (arn: string) => screen.findByText(`Children of ${arn}`);
const noChildren = () => expect(screen.queryByText(/^Children of/)).not.toBeInTheDocument();
const firstPageReads = () => list.mock.calls.filter(([input]) => !('NextToken' in (input as object))).length;

function loadMore() {
  const footer = present(select().findDropdownFooter(), 'end of the list').getElement();
  const button = present(createWrapper(footer).findButton(), 'Load more').getElement();
  expect(button).toHaveAccessibleName('Load more');
  fireEvent.click(button);
}

async function openPicker(count = 1) {
  select().openDropdown();
  await waitFor(() => expect(options()).toHaveLength(count));
}

it('shows no child and asks for the endpoint, reading nothing until the list opens', () => {
  open();
  expect(scope().textContent).toBe('Choose an endpoint first.');
  expect(select().findTrigger().getElement()).toHaveTextContent('Choose an ACME endpoint');
  noChildren();
  expect(list).not.toHaveBeenCalled();
  expect(childRead).not.toHaveBeenCalled();
});

it('offers every page by ARN, status and URL and shows the children of the chosen endpoint', async () => {
  const router = open();
  await openPicker();
  expect(options()[0]?.getElement()).toHaveTextContent(FIRST);
  expect(options()[0]?.findDescription()?.getElement().textContent).toBe(
    'ACTIVE · https://127.0.0.1:21005/ACTIVE/directory',
  );
  loadMore();
  await waitFor(() => expect(options()).toHaveLength(2));
  expect(options()[1]?.findDescription()?.getElement()).toHaveTextContent('CREATING');
  expect(list.mock.calls.map(([input]) => input)).toStrictEqual([
    { MaxResults: 10 },
    { MaxResults: 10, NextToken: ' more+/= ' },
  ]);
  select().selectOptionByValue(SECOND);
  await childrenOf(SECOND);
  expect(`${router.state.location.pathname}${router.state.location.search}`).toBe(withParentEndpoint(PATH, SECOND));
  expect(field().findConstraint()?.getElement().textContent).toBe(
    `${SECOND} · CREATING · https://127.0.0.1:21005/CREATING/directory`,
  );
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});

it.each([
  [FIRST, 'ACTIVE', 1],
  [SECOND, 'CREATING', 2],
])('finds the preselected %s on its page before any child is read', async (arn, status, reads) => {
  const answer = hold();
  list.mockReturnValueOnce(answer.promise);
  open(withParentEndpoint(PATH, arn));
  await waitForLoading();
  expect(select().findTrigger().getElement()).toHaveTextContent(arn);
  expect(childRead).not.toHaveBeenCalled();
  await act(() => answer.resolve(pages({})));
  await childrenOf(arn);
  expect(field().findConstraint()?.getElement()).toHaveTextContent(
    `${arn} · ${status} · https://127.0.0.1:21005/${status}/directory`,
  );
  expect(list).toHaveBeenCalledTimes(reads);
});

it('keeps a missing endpoint chosen and explained, and lets another be chosen', async () => {
  const gone = `${FIRST}-gone`;
  open(withParentEndpoint(PATH, gone));
  await waitForMissing();
  expect(select().findTrigger().getElement()).toHaveTextContent(gone);
  expect(field().findError()?.getElement()).toHaveTextContent("Not in the emulator's list. Choose another");
  noChildren();
  expect(childRead).not.toHaveBeenCalled();
  await openPicker();
  select().selectOptionByValue(FIRST);
  await childrenOf(FIRST);
  expect(field().findError()).toBeNull();
});

it('shows nothing of the previous endpoint while another is looked for, by the picker or by history', async () => {
  const router = open(withParentEndpoint(PATH, FIRST));
  await childrenOf(FIRST);
  await openPicker();
  loadMore();
  await waitFor(() => expect(options()).toHaveLength(2));
  const late = hold();
  list.mockReturnValueOnce(late.promise);
  select().selectOptionByValue(SECOND);
  await waitForLoading();
  noChildren();

  await act(() => router.navigate(-1));
  await childrenOf(FIRST);
  await act(() => late.resolve({ AcmeEndpoints: [summary(SECOND)] }));
  expect(screen.getByText(`Children of ${FIRST}`)).toBeInTheDocument();
  await act(() => router.navigate(1));
  await childrenOf(SECOND);
  expect(screen.queryByText(`Children of ${FIRST}`)).not.toBeInTheDocument();
  expect(childRead.mock.calls.flat()).toEqual([FIRST, FIRST, SECOND]);
});

it('hides the children of an endpoint that Refresh no longer finds', async () => {
  open(withParentEndpoint(PATH, FIRST));
  await childrenOf(FIRST);
  list.mockResolvedValue({ AcmeEndpoints: [] });
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await waitForMissing();
  noChildren();
});

it('describes the endpoints as they are now each time the list opens', async () => {
  open();
  await openPicker();
  select().closeDropdown();
  list.mockResolvedValue({ AcmeEndpoints: [summary(FIRST, 'FAILED'), summary(SECOND)] });
  await openPicker(2);
  expect(options()[0]?.findDescription()?.getElement()).toHaveTextContent('FAILED');
  expect(firstPageReads()).toBe(2);
});

it('explains an empty list and keeps what was entered', async () => {
  list.mockResolvedValue({ AcmeEndpoints: [] });
  open();
  fireEvent.change(screen.getByLabelText('Entered'), { target: { value: 'kept' } });
  select().openDropdown();
  await waitFor(() =>
    expect(dropdown()).toHaveTextContent('No ACME endpoints to choose from. Create an ACME endpoint first.'),
  );
  expect(screen.getByLabelText('Entered')).toHaveValue('kept');
});

it.each<[string, unknown, RegExp, string | undefined]>([
  ['a refusal', refusal(400, 'InvalidArgs', 'Listing refused'), /InvalidArgs: Listing refused/, undefined],
  ['a denial', refusal(403, 'AccessDeniedException', 'Not allowed'), /Access denied.*Not allowed/, undefined],
  ['a silent engine', new TypeError('network'), /did not answer/, 'Reconnect to the engine, then retry in the list.'],
  [
    'a silent emulator',
    refusal(503, 'EmulatorUnavailable', 'Stopped'),
    /The emulator did not answer/,
    'Start the local emulator, then retry in the list.',
  ],
  [
    'an unsupported listing',
    refusal(501, 'NotImplemented', 'No'),
    /501 Not Implemented for ListAcmeEndpoints/,
    'ListAcmeEndpoints is not implemented by the emulator.',
  ],
])('says why the list failed with %s and brings the choices back on Retry', async (_, failure, reason, guidance) => {
  list.mockRejectedValueOnce(failure);
  open();
  fireEvent.change(screen.getByLabelText('Entered'), { target: { value: 'kept' } });
  select().openDropdown();
  await waitFor(() => expect(select().findStatusIndicator()?.getElement()).toHaveTextContent(reason));
  await waitFor(() => expect(field().findConstraint()?.getElement().textContent).toBe(guidance));
  present(select().findErrorRecoveryButton(), 'Retry').click();
  await waitFor(() => expect(options()).toHaveLength(1));
  expect(dropdown()).not.toHaveTextContent(reason);
  expect(field().findConstraint()).toBeNull();
  expect(screen.getByLabelText('Entered')).toHaveValue('kept');
});

it.each<[string, unknown, string]>([
  ['a refusal', refusal(400, 'InvalidArgs', 'Listing refused'), 'InvalidArgs: Listing refused'],
  ['a denial', refusal(403, 'AccessDeniedException', 'Not allowed'), 'Not allowed'],
  ['a silent engine', new TypeError('network'), 'Reconnect to the engine and retry.'],
  ['a silent emulator', refusal(503, 'EmulatorUnavailable', 'Stopped'), 'Start the local emulator and retry.'],
])('keeps the preselected endpoint through %s and finds it on Retry', async (_, failure, text) => {
  list.mockRejectedValueOnce(failure);
  open(withParentEndpoint(PATH, FIRST));
  const alert = await waitFor(() => within(scope()).getByRole('alert'));
  expect(createWrapper(alert).findStatusIndicator()).not.toBeNull();
  expect(alert).toHaveTextContent(text);
  expect(select().findTrigger().getElement()).toHaveTextContent(FIRST);
  noChildren();
  fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
  await childrenOf(FIRST);
});

it('names the listing a preselected endpoint needs when the emulator does not implement it', async () => {
  list.mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
  open(withParentEndpoint(PATH, FIRST));
  await waitFor(() => expect(scopeStatus()).toBe('Not implemented by the emulator'));
  expect(scope()).toHaveTextContent('501 Not Implemented for ListAcmeEndpoints');
  noChildren();
});
