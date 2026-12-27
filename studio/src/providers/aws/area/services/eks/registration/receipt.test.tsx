import { EKSClient } from '@aws-sdk/client-eks';
import { IAMClient } from '@aws-sdk/client-iam';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { createMemoryRouter, Link, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { creationDateText } from '../../../components/format-date';
import { HandOverNoteContext, PageFlashContext, usePageFlash } from '../../../components/page-flash';
import { useAreaFlash } from '../../../components/use-area-flash';
import { matchesPattern, patternParams } from '../../../screen-paths';
import { clusterPath, CLUSTERS_PATH, REGISTER_CLUSTER_PATH } from '../contracts';
import { SCREENS } from '../screens';

// The registration and the pages it leads to, in a frame that holds the area's flash and mounts the page again for
// another target, as the area does. The two activation values below stand for the emulator's one-time ones.

const ENGINE = 'http://127.0.0.1:9981';
const NAME = 'edge/%2F';
const DETAIL = clusterPath(NAME);
const ID = 'one-time-id';
const CODE = 'one-time-code';
const LATER_ID = 'id-read-later';
const EXPIRES = new Date('2026-12-04T08:00:00Z');
const WARNING = 'The activation code is returned only at registration. Save it before leaving this page.';
const roleArn = (name: string) => `arn:aws:iam::000000000000:role/${name}`;

type Input = Record<string, unknown>;
type Answer = Record<string, unknown>;

const calls: { operation: string; input: Input }[] = [];
const respond = vi.fn<(operation: string, input: Input) => Answer | Promise<Answer>>();

const trusting = (service: string) =>
  JSON.stringify({ Statement: [{ Effect: 'Allow', Action: 'sts:AssumeRole', Principal: { Service: service } }] });
const role = (name: string, service = 'ssm.amazonaws.com') => ({
  RoleName: name,
  Arn: roleArn(name),
  Path: '/eks/',
  Description: `The ${name} role`,
  AssumeRolePolicyDocument: trusting(service),
});

const registered = (name: unknown) => ({
  name,
  arn: 'arn:aws:eks:us-east-1:000000000000:cluster/edge',
  status: 'PENDING',
  connectorConfig: { provider: 'GKE', roleArn: roleArn('connector'), activationExpiry: EXPIRES },
});
const receiptOf = (name: unknown) => {
  const cluster = registered(name);
  return {
    cluster: { ...cluster, connectorConfig: { ...cluster.connectorConfig, activationId: ID, activationCode: CODE } },
  };
};
const readOf = (name: unknown) => {
  const cluster = registered(name);
  return { cluster: { ...cluster, connectorConfig: { ...cluster.connectorConfig, activationId: LATER_ID } } };
};

function held(operation: string, input: Input): Answer {
  switch (operation) {
    case 'ListRoles':
      return { Roles: [role('connector'), role('eks-role', 'eks.amazonaws.com')] };
    case 'RegisterCluster':
      return receiptOf(input.name);
    case 'DescribeCluster':
      return readOf(input.name);
    case 'ListTagsForResource':
      return { tags: { team: 'edge' } };
    case 'ListClusters':
      return { clusters: [NAME] };
    default:
      throw new Error(`Unexpected ${operation}`);
  }
}

function answering(answers: Record<string, (input: Input) => Answer | Promise<Answer>>) {
  respond.mockImplementation((operation, input) => (answers[operation] ?? ((asked) => held(operation, asked)))(input));
}

beforeEach(() => {
  calls.length = 0;
  respond.mockReset().mockImplementation(held);
  for (const client of [EKSClient, IAMClient]) {
    vi.spyOn(
      client.prototype as unknown as { send: (command: { input: Input }) => Promise<unknown> },
      'send',
    ).mockImplementation(async (command) => {
      const operation = command.constructor.name.replace(/Command$/, '');
      calls.push({ operation, input: command.input });
      return respond(operation, command.input);
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

let generation = 0;
let rerenderFrame: () => void = () => undefined;

function NewerResult() {
  const flash = usePageFlash();
  return <button onClick={() => flash.show([{ type: 'info', content: 'A newer result' }])}>Publish</button>;
}

function Frame() {
  const { pathname } = useLocation();
  const root = useRef<HTMLDivElement>(null);
  const [, setRenders] = useState(0);
  const [visit, setVisit] = useState({ pathname, routeChanges: 0 });
  if (visit.pathname !== pathname) setVisit({ pathname, routeChanges: visit.routeChanges + 1 });
  const flash = useAreaFlash(pathname, visit.routeChanges, true, generation);
  const opened = SCREENS.flatMap(({ paths, Page }) =>
    paths
      .filter((path) => matchesPattern(path, pathname))
      .map((path) => ({ Page, params: patternParams(path, pathname) ?? {} })),
  )[0];
  return (
    <div
      ref={(element) => {
        root.current = element;
        rerenderFrame = () => setRenders((count) => count + 1);
      }}
    >
      <AreaRootContext value={root}>
        <PageFlashContext value={flash.pageFlash}>
          <HandOverNoteContext value={flash.note}>
            <output aria-label="Address">{pathname}</output>
            <div data-testid="flash">
              {flash.shown?.items.map(({ key, item }) => (
                <p key={key}>{item.content}</p>
              ))}
            </div>
            <NewerResult />
            {[CLUSTERS_PATH, REGISTER_CLUSTER_PATH, DETAIL, clusterPath('other')].map((to) => (
              <Link key={to} to={to}>{`Go to ${to}`}</Link>
            ))}
            <div key={`${pathname} ${String(generation)}`}>
              {opened && (
                <opened.Page connection={{ result: undefined, engineOrigin: ENGINE }} params={opened.params} />
              )}
            </div>
          </HandOverNoteContext>
        </PageFlashContext>
      </AreaRootContext>
    </div>
  );
}

function open(path = REGISTER_CLUSTER_PATH) {
  generation = 0;
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false } },
  });
  const router = createMemoryRouter([{ path: '*', element: <Frame /> }], { initialEntries: [path] });
  const view = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return {
    ...view,
    client,
    router,
    switchTarget: () =>
      act(() => {
        client.clear();
        generation = 1;
        rerenderFrame();
      }),
  };
}

function hold() {
  let resolve!: (value: Answer) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<Answer>((settle, refuse) => {
    resolve = settle;
    reject = refuse;
  });
  return {
    promise,
    resolve,
    answer: (value: Answer) => act(async () => resolve(value)),
    refuse: (failure: RequestFailure) => act(async () => reject(new RequestError(failure))),
  };
}

const sent = (operation: string) => calls.filter((call) => call.operation === operation).map(({ input }) => input);
const address = () => screen.getByLabelText('Address').textContent;
const flashText = () => screen.getByTestId('flash').textContent;
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name));
const go = (to: string) => fireEvent.click(screen.getByRole('link', { name: `Go to ${to}` }));

function field(label: string) {
  const found = createWrapper()
    .findAllFormFields()
    .find((each) => each.findLabel()?.getElement().textContent === label);
  if (!found) throw new Error(`No field ${label}`);
  return found;
}
const errorOf = (label: string) => field(label).findError()?.getElement().textContent;
function select(label: string) {
  const found = createWrapper(field(label).getElement()).findSelect();
  if (!found) throw new Error(`No choice in ${label}`);
  return found;
}
function input(label: string) {
  const found = createWrapper(field(label).getElement()).findInput();
  if (!found) throw new Error(`No input in ${label}`);
  return found;
}
const optionTexts = (label: string) =>
  select(label)
    .findDropdown()
    .findOptions()
    .map((option) => option.getElement().textContent);
async function chooseRole(name = 'connector') {
  select('Connector role').openDropdown();
  await waitFor(() => expect(select('Connector role').findDropdown().findOptionByValue(roleArn(name))).not.toBeNull());
  select('Connector role').selectOptionByValue(roleArn(name));
}
function chooseProvider(provider: string) {
  select('Provider').openDropdown();
  select('Provider').selectOptionByValue(provider);
}
async function fill() {
  input('Cluster name').setInputValue(NAME);
  chooseProvider('GKE');
  await chooseRole();
}
const discardDialog = () => screen.findByRole('dialog', { name: 'Discard what you entered?' });

function askToDismiss() {
  // A press focuses the button, which the dialog gives focus back to.
  button('Dismiss activation details').focus();
  press('Dismiss activation details');
  return screen.findByRole('dialog', { name: 'Dismiss activation details?' });
}

const receiptShown = () => screen.queryByRole('heading', { name: 'Activation details' }) !== null;
const secretsShown = () => [ID, CODE].map((value) => document.body.innerHTML.includes(value));
const HIDDEN = [false, false];
const SHOWN = [true, true];

async function register() {
  const view = open();
  await fill();
  press('Register cluster');
  await waitFor(() => expect(address()).toBe(DETAIL));
  return view;
}

describe('the registration form', () => {
  it('names what is missing at each field and sends nothing', () => {
    open();
    expect(screen.getByRole('heading', { level: 1, name: 'Register cluster' })).toBeInTheDocument();
    expect(screen.getByText('This saves a registration. Studio does not connect to the cluster.')).toBeInTheDocument();
    expect(screen.getByText('Choose a role that trusts ssm.amazonaws.com.')).toBeInTheDocument();
    press('Add tag');
    expect(errorOf('Cluster name')).toBeUndefined();

    press('Register cluster');
    expect(errorOf('Cluster name')).toBe('Enter cluster name.');
    expect(errorOf('Provider')).toBe('Choose provider.');
    expect(errorOf('Connector role')).toBe('Choose connector role.');
    expect(errorOf('Key')).toBe('Enter a key.');
    expect(screen.getByText('4 fields need attention.')).toBeInTheDocument();
    expect(input('Cluster name').findNativeInput().getElement()).toHaveFocus();
    expect(sent('RegisterCluster')).toEqual([]);
  });

  it('offers the nine providers, and sends the exact name, provider, role and tags alone', async () => {
    open();
    input('Cluster name').setInputValue(NAME);
    select('Provider').openDropdown();
    const providers = ['EKS_ANYWHERE', 'ANTHOS', 'GKE', 'AKS', 'OPENSHIFT', 'TANZU', 'RANCHER', 'EC2', 'OTHER'];
    expect(optionTexts('Provider')).toEqual(providers.map((each) => `${each}Sends ${each} for provider.`));
    select('Provider').selectOptionByValue('OTHER');
    await chooseRole();
    press('Add tag');
    input('Key').setInputValue('aws:team');
    press('Register cluster');
    await waitFor(() => expect(address()).toBe(DETAIL));
    expect(sent('RegisterCluster')).toStrictEqual([
      { name: NAME, connectorConfig: { provider: 'OTHER', roleArn: roleArn('connector') }, tags: { 'aws:team': '' } },
    ]);
  });

  it('leaves tags out when there are none', async () => {
    await register();
    expect(sent('RegisterCluster')).toStrictEqual([
      { name: NAME, connectorConfig: { provider: 'GKE', roleArn: roleArn('connector') } },
    ]);
  });

  it('lists only trusting roles across pages, and reads them again on each opening', async () => {
    let made = false;
    answering({
      ListRoles: ({ Marker }) => {
        if (Marker === undefined)
          return { Roles: [role('eks-role', 'eks.amazonaws.com')], IsTruncated: true, Marker: 'm1' };
        if (Marker === 'm1') return { Roles: [role('connector')], IsTruncated: true, Marker: 'm2' };
        return { Roles: made ? [role('edge'), role('made-later')] : [role('edge')] };
      },
    });
    open();
    select('Connector role').openDropdown();
    await waitFor(() => expect(optionTexts('Connector role')).toHaveLength(1));
    expect(optionTexts('Connector role')[0]).toBe(`connector${roleArn('connector')} · /eks/ · The connector role`);
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(optionTexts('Connector role')).toHaveLength(2));
    select('Connector role').closeDropdown();

    made = true;
    select('Connector role').openDropdown();
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(optionTexts('Connector role')).toHaveLength(3));
    expect(optionTexts('Connector role')[2]).toContain('made-later');
    expect(sent('ListRoles').map(({ Marker }) => Marker)).toEqual([undefined, 'm1', 'm2', undefined, 'm1', 'm2']);
  });

  it('reads the roles again on Retry without submitting the form around them', async () => {
    const operation = 'ListRoles';
    answering({
      ListRoles: () => Promise.reject(new RequestError({ kind: 'access-denied', operation, message: 'No roles.' })),
    });
    open();
    input('Cluster name').setInputValue(NAME);
    select('Connector role').openDropdown();
    await waitFor(() => expect(select('Connector role').findDropdown().getElement()).toHaveTextContent('No roles.'));
    respond.mockImplementation(held);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(optionTexts('Connector role')).toHaveLength(1));
    expect(errorOf('Provider')).toBeUndefined();
    expect(input('Cluster name').getInputValue()).toBe(NAME);
    expect(sent('RegisterCluster')).toEqual([]);
  });

  it('leaves at once on Cancel when nothing differs', () => {
    open();
    input('Cluster name').setInputValue('e');
    input('Cluster name').setInputValue('');
    press('Cancel');
    expect(address()).toBe(CLUSTERS_PATH);
  });

  it('asks on Cancel before it drops what was entered', async () => {
    open();
    chooseProvider('GKE');
    press('Cancel');
    fireEvent.click(within(await discardDialog()).getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(address()).toBe(REGISTER_CLUSTER_PATH);
    expect(select('Provider').findTrigger().getElement()).toHaveTextContent('GKE');
    press('Cancel');
    fireEvent.click(within(await discardDialog()).getByRole('button', { name: 'Discard' }));
    expect(address()).toBe(CLUSTERS_PATH);
    expect(sent('RegisterCluster')).toEqual([]);
  });

  const operation = 'RegisterCluster';
  it.each<[string, RequestFailure, string]>([
    [
      'a role that no longer trusts the service',
      { kind: 'other', operation, code: 'InvalidParameterException', message: 'The role is not trusted.' },
      'The role is not trusted.',
    ],
    ['a denial', { kind: 'access-denied', operation, message: 'No policy allows it.' }, 'No policy allows it.'],
  ])('is sent once while pending, then keeps the draft and the reason of %s', async (_what, failure, text) => {
    const write = hold();
    answering({ RegisterCluster: () => write.promise });
    open();
    await fill();
    press('Register cluster');
    const submit = screen.getByRole('button', { name: /^Register cluster/ });
    expect(submit).toHaveFocus();
    fireEvent.click(submit);
    fireEvent.submit(submit.closest('form') as HTMLFormElement);
    expect(sent('RegisterCluster')).toHaveLength(1);

    await write.refuse(failure);
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(submit).toHaveFocus();
    expect(address()).toBe(REGISTER_CLUSTER_PATH);
    expect(input('Cluster name').getInputValue()).toBe(NAME);
    expect(select('Provider').findTrigger().getElement()).toHaveTextContent('GKE');
    expect(select('Connector role').findTrigger().getElement()).toHaveTextContent('connector');

    respond.mockImplementation(held);
    press('Register cluster');
    await waitFor(() => expect(address()).toBe(DETAIL));
    expect(sent('RegisterCluster')).toHaveLength(2);
  });

  it('becomes unavailable once the emulator does not implement it', async () => {
    answering({ RegisterCluster: () => Promise.reject(new RequestError({ kind: 'not-implemented', operation })) });
    open();
    await fill();
    press('Register cluster');
    expect(await screen.findByRole('alert')).toHaveTextContent('Not implemented by the emulator');
    const submit = screen.getByRole('button', { name: /^Register cluster/ });
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    fireEvent.submit(submit.closest('form') as HTMLFormElement);
    expect(sent('RegisterCluster')).toHaveLength(1);
    expect(input('Cluster name').getInputValue()).toBe(NAME);
  });
});

describe('the one-time receipt', () => {
  it('comes concealed with the result, and stays through pending, failed, retried and refreshed reads', async () => {
    const first = hold();
    answering({ DescribeCluster: () => first.promise });
    await register();
    expect(flashText()).toBe(`Registered ${NAME}.`);
    expect(screen.getByText('Loading cluster')).toBeInTheDocument();
    expect(screen.getByText(WARNING)).toBeInTheDocument();
    expect(secretsShown()).toEqual(HIDDEN);

    press('Show activation details');
    expect(secretsShown()).toEqual(SHOWN);
    expect(button('Copy Activation ID')).toBeInTheDocument();
    expect(button('Copy Activation code')).toBeInTheDocument();
    expect(document.body).toHaveTextContent(creationDateText(EXPIRES));
    press('Hide activation details');
    expect(secretsShown()).toEqual(HIDDEN);

    await first.refuse({ kind: 'engine-did-not-answer', operation: 'DescribeCluster' });
    expect(await screen.findByRole('alert')).toHaveTextContent('The engine is not answering.');
    press('Show activation details');
    expect(secretsShown()).toEqual(SHOWN);

    respond.mockImplementation(held);
    press('Retry');
    expect(await screen.findByRole('heading', { name: 'Registration' })).toBeInTheDocument();
    expect(secretsShown()).toEqual(SHOWN);
    // The ID the read brought is another matter, with its own request to show it.
    expect(document.body.innerHTML).not.toContain(LATER_ID);
    press('Show activation ID');
    expect(screen.getByText(LATER_ID)).toBeInTheDocument();

    press('Publish');
    press('Refresh');
    await waitFor(() => expect(sent('DescribeCluster')).toHaveLength(3));
    expect(flashText()).toBe('A newer result');
    expect(secretsShown()).toEqual(SHOWN);
  });

  it('is there after a read that answers at once, with the result', async () => {
    await register();
    expect(await screen.findByRole('heading', { name: 'Registration' })).toBeInTheDocument();
    expect(flashText()).toBe(`Registered ${NAME}.`);
    expect(receiptShown()).toBe(true);
    expect(secretsShown()).toEqual(HIDDEN);
  });

  it('is in no address, history entry, flash, cached answer or storage', async () => {
    const { client, router } = await register();
    await screen.findByRole('heading', { name: 'Registration' });
    press('Show activation details');
    const cached = client
      .getQueryCache()
      .getAll()
      .map((query) => query.state.data);
    const mutations = client
      .getMutationCache()
      .getAll()
      .map((mutation) => mutation.state);
    const kept = [
      router.state.location,
      window.history.state as unknown,
      cached,
      mutations,
      { ...localStorage },
      { ...sessionStorage },
    ];
    for (const value of [ID, CODE]) {
      expect(JSON.stringify(kept)).not.toContain(value);
      expect(flashText()).not.toContain(value);
    }
  });

  it.each(['Cancel', 'Close dialog'])(
    'stays as it was, shown or hidden, when the dismissal ends with %s',
    async (end) => {
      await register();
      await screen.findByRole('heading', { name: 'Registration' });
      for (const [reveal, secrets] of [
        [undefined, HIDDEN],
        ['Show activation details', SHOWN],
      ] as const) {
        if (reveal !== undefined) press(reveal);
        const dialog = await askToDismiss();
        expect(dialog).toHaveTextContent('The activation code cannot be shown again after this.');
        expect(secretsShown()).toEqual(secrets);
        fireEvent.click(within(dialog).getByRole('button', { name: end }));
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(button('Dismiss activation details')).toHaveFocus();
        expect(receiptShown()).toBe(true);
        expect(secretsShown()).toEqual(secrets);
      }
      press('Hide activation details');
      expect(secretsShown()).toEqual(HIDDEN);
      press('Show activation details');
      expect(secretsShown()).toEqual(SHOWN);
    },
  );

  it('is gone for good once its dismissal is confirmed, with focus left on the page', async () => {
    await register();
    await screen.findByRole('heading', { name: 'Registration' });
    press('Show activation details');
    const dialog = await askToDismiss();
    expect(receiptShown()).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(receiptShown()).toBe(false);
    expect(secretsShown()).toEqual(HIDDEN);
    expect(screen.getByRole('group', { name: `Cluster ${NAME}` })).toHaveFocus();
    press('Refresh');
    await waitFor(() => expect(sent('DescribeCluster')).toHaveLength(2));
    expect(receiptShown()).toBe(false);
  });

  it.each<[string, (view: ReturnType<typeof open>) => unknown]>([
    ['leaving and coming back', () => (go(CLUSTERS_PATH), go(DETAIL))],
    [
      'going back and forward',
      async ({ router }) => (await act(() => router.navigate(-1)), act(() => router.navigate(1))),
    ],
    ['a look at another cluster', () => (go(clusterPath('other')), go(DETAIL))],
    ['a target change', ({ switchTarget }) => switchTarget()],
    ['a document the browser kept', () => fireEvent(window, new Event('pagehide'))],
    ['a reload', ({ unmount }) => (unmount(), open(DETAIL))],
  ])('cannot be recovered after %s', async (_what, leave) => {
    const view = await register();
    await screen.findByRole('heading', { name: 'Registration' });
    press('Show activation details');
    expect(secretsShown()).toEqual(SHOWN);
    await leave(view);
    expect(await screen.findByRole('heading', { name: 'Registration' })).toBeInTheDocument();
    expect(address()).toBe(DETAIL);
    expect(receiptShown()).toBe(false);
    expect(secretsShown()).toEqual(HIDDEN);
    expect(button('Show activation ID')).toBeInTheDocument();
  });

  it('is not shown on the page of another cluster', async () => {
    await register();
    go(clusterPath('other'));
    expect(await screen.findByRole('heading', { level: 1, name: 'other' })).toBeInTheDocument();
    expect(receiptShown()).toBe(false);
  });

  it.each<[string, (view: ReturnType<typeof open>) => unknown, string]>([
    ['leaving', () => go(CLUSTERS_PATH), CLUSTERS_PATH],
    ['opening the cluster by its own link', () => go(DETAIL), DETAIL],
    ['leaving and coming back', () => (go(CLUSTERS_PATH), go(REGISTER_CLUSTER_PATH)), REGISTER_CLUSTER_PATH],
    ['a target change', ({ switchTarget }) => switchTarget(), REGISTER_CLUSTER_PATH],
  ])('is dropped with a success that comes after %s', async (_what, leave, at) => {
    const write = hold();
    answering({ RegisterCluster: () => write.promise });
    const view = open();
    await fill();
    press('Register cluster');
    leave(view);
    await write.answer(receiptOf(NAME));
    expect(address()).toBe(at);
    expect(flashText()).toBe('');
    go(CLUSTERS_PATH);
    go(DETAIL);
    await screen.findByRole('heading', { name: 'Registration' });
    expect(receiptShown()).toBe(false);
    expect(secretsShown()).toEqual(HIDDEN);
  });

  it('is dropped when the move to the cluster is interrupted by another one', async () => {
    const write = hold();
    answering({ RegisterCluster: () => write.promise });
    const { router } = open();
    await fill();
    press('Register cluster');
    // Both moves are made before the page can follow the first.
    await act(async () => {
      write.resolve(receiptOf(NAME));
      await write.promise;
      await router.navigate(CLUSTERS_PATH);
    });
    expect(address()).toBe(CLUSTERS_PATH);
    go(DETAIL);
    await screen.findByRole('heading', { name: 'Registration' });
    expect(receiptShown()).toBe(false);
    expect(secretsShown()).toEqual(HIDDEN);
  });
});

it('a failed read of the tags stays there, and the registration stays in use', async () => {
  const operation = 'ListTagsForResource';
  answering({
    ListTagsForResource: () =>
      Promise.reject(new RequestError({ kind: 'access-denied', operation, message: 'No tags.' })),
  });
  await register();
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('No tags.');
  expect(receiptShown()).toBe(true);
  press('Show activation ID');
  expect(screen.getByText(LATER_ID)).toBeInTheDocument();
  respond.mockImplementation(held);
  fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('checkbox', { name: 'Select tag team' })).toBeInTheDocument();
  expect(sent('DescribeCluster')).toHaveLength(1);
});
