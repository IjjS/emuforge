import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import { listExclusions } from '../exclusions-api';
import { readAccountSetting } from '../registry-account-api';
import { putRegistryPolicy, readRegistryPolicy, type RegistryPolicyRead } from '../registry-policy-api';
import { DESCRIBE_REGISTRY, readReplication, type ReplicationRead } from '../registry-replication-api';
import { readScanning } from '../registry-scanning-api';
import { readSigning, type SigningRead } from '../registry-signing-api';
import { listRepositories } from '../repositories-api';

vi.mock('../exclusions-api', async (original) => ({
  ...(await original<typeof import('../exclusions-api')>()),
  listExclusions: vi.fn(),
}));
vi.mock('../registry-account-api', async (original) => ({
  ...(await original<typeof import('../registry-account-api')>()),
  readAccountSetting: vi.fn(),
}));
vi.mock('../registry-policy-api', async (original) => ({
  ...(await original<typeof import('../registry-policy-api')>()),
  readRegistryPolicy: vi.fn(),
  putRegistryPolicy: vi.fn(),
}));
vi.mock('../registry-replication-api', async (original) => ({
  ...(await original<typeof import('../registry-replication-api')>()),
  readReplication: vi.fn(),
}));
vi.mock('../registry-scanning-api', async (original) => ({
  ...(await original<typeof import('../registry-scanning-api')>()),
  readScanning: vi.fn(),
}));
vi.mock('../registry-signing-api', async (original) => ({
  ...(await original<typeof import('../registry-signing-api')>()),
  readSigning: vi.fn(),
}));
vi.mock('../repositories-api', async (original) => ({
  ...(await original<typeof import('../repositories-api')>()),
  listRepositories: vi.fn(),
}));

const endpoint = 'http://127.0.0.1:8318';
const registryId = '012345678901';
const otherRegistryId = '000000000002';
const initialPolicy = '{"Version":"2012-10-17","Id":"first","Statement":[]}';
const savedPolicy = '{"Version":"2012-10-17","Id":"saved","Statement":[]}';
const newTargetPolicy = '{"Version":"2012-10-17","Id":"new-target","Statement":[]}';
const settingsTitle = 'Registry settings';
const exclusionsTitle = 'Pull time update exclusions';
const settingsPath = '/aws/ecr/registry-settings';
const exclusionsPath = '/aws/ecr/pull-time-update-exclusions';
const accountValues = { BASIC_SCAN_TYPE_VERSION: 'AWS_NATIVE', REGISTRY_POLICY_SCOPE: 'V1', BLOB_MOUNTING: 'DISABLED' };

const policy = vi.mocked(readRegistryPolicy);
const replication = vi.mocked(readReplication);
const scanning = vi.mocked(readScanning);
const signing = vi.mocked(readSigning);
const account = vi.mocked(readAccountSetting);
const exclusions = vi.mocked(listExclusions);
const writePolicy = vi.mocked(putRegistryPolicy);

function policyAt(policyText: string, id = registryId): RegistryPolicyRead {
  return { kind: 'set', registryId: id, policyText };
}

function connected(target: string, port: number): AreaConnection {
  return {
    engineOrigin: endpoint,
    result: { kind: 'connected', checkedAt: 0, target, emulator: { port, endpoint: `https://127.0.0.1:${port}` } },
  };
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.mocked(listRepositories).mockReset().mockResolvedValue({ items: [] });
  exclusions.mockReset().mockResolvedValue({ items: [] });
  policy.mockReset().mockResolvedValue(policyAt(initialPolicy));
  replication.mockReset().mockResolvedValue({ registryId, rules: [] });
  scanning.mockReset().mockResolvedValue({ registryId, scanningConfiguration: { scanType: 'BASIC', rules: [] } });
  signing.mockReset().mockResolvedValue({ kind: 'absent' });
  account.mockReset().mockImplementation(async (_, name) => ({ name, value: accountValues[name] }));
  writePolicy.mockReset().mockImplementation(async (_, draft) => {
    policy.mockResolvedValue(policyAt(draft));
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function visit(path = settingsPath) {
  const client = new QueryClient();
  const onPageTitle = vi.fn();
  const onContentTarget = vi.fn();

  function Area({ connection, targetGeneration }: { connection: AreaConnection; targetGeneration: number }) {
    const { pathname } = useLocation();
    const [visit, setVisit] = useState({ pathname, changes: 0 });
    if (visit.pathname !== pathname) setVisit({ pathname, changes: visit.changes + 1 });
    return (
      <AwsArea
        headerSelector="#top-bar"
        onPageTitle={onPageTitle}
        onContentTarget={onContentTarget}
        routeChanges={visit.changes}
        connection={connection}
        targetGeneration={targetGeneration}
      />
    );
  }

  function view(connection: AreaConnection, targetGeneration: number) {
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Area connection={connection} targetGeneration={targetGeneration} />
        </MemoryRouter>
      </QueryClientProvider>
    );
  }

  const { rerender } = render(view(connected('first', 9318), 0));
  return { switchTarget: () => rerender(view(connected('second', 9319), 1)) };
}

function expectNotice(text: string) {
  expect(screen.getByRole('region', { name: 'Local emulator notice' })).toHaveTextContent(text);
}

function headerControls(title: string) {
  const header = createWrapper()
    .findAllHeaders()
    .find((candidate) => candidate.findHeadingText().getElement().textContent === title);
  if (header === undefined) throw new Error(`Expected the ${title} header`);
  return within(header.getElement());
}

function follow(from: string, to: string, href: string) {
  const link = headerControls(from).getByRole('link', { name: to });
  expect(link).toHaveAttribute('href', href);
  fireEvent.click(link);
}

function refreshReplication() {
  fireEvent.click(headerControls('Replication').getByRole('button', { name: 'Refresh replication' }));
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

it('opens both settings pages through their content links and reads their current values on return', async () => {
  visit('/aws/ecr/repositories');
  await screen.findByText('No repositories');
  expectNotice('These repositories are in your local emulator');
  follow('Repositories', settingsTitle, settingsPath);

  expect(await screen.findByRole('heading', { name: settingsTitle, level: 1 })).toBeVisible();
  expectNotice('These registry settings are in your local emulator');
  expect(await screen.findByText(initialPolicy)).toBeVisible();
  expect(await screen.findByText('No replication rules')).toBeVisible();
  expect(await screen.findByText('No scanning rules')).toBeVisible();
  expect(await screen.findByText('No signing configuration')).toBeVisible();
  expect(await screen.findByText('AWS_NATIVE')).toBeVisible();

  follow(settingsTitle, exclusionsTitle, exclusionsPath);
  expect(await screen.findByRole('heading', { name: exclusionsTitle, level: 1 })).toBeVisible();
  expectNotice('These pull time update exclusions are in your local emulator');
  expect(await screen.findByText('No pull time update exclusions')).toBeVisible();

  policy.mockResolvedValue(policyAt(savedPolicy));
  follow(exclusionsTitle, settingsTitle, settingsPath);
  expect(await screen.findByText(savedPolicy)).toBeVisible();
  expect(screen.queryByText(initialPolicy)).not.toBeInTheDocument();
  expectNotice('These registry settings are in your local emulator');
  expect(await screen.findByText('AWS_NATIVE')).toBeVisible();
  for (const read of [policy, replication, scanning, signing]) {
    expect(read.mock.calls).toEqual([
      [endpoint, expect.any(AbortSignal)],
      [endpoint, expect.any(AbortSignal)],
    ]);
  }
  for (const name of Object.keys(accountValues)) {
    expect(account.mock.calls.filter(([, calledName]) => calledName === name)).toEqual([
      [endpoint, name, expect.any(AbortSignal)],
      [endpoint, name, expect.any(AbortSignal)],
    ]);
  }

  const arn = `arn:aws:iam::${registryId}:role/team/build`;
  exclusions.mockResolvedValue({ items: [arn] });
  follow(settingsTitle, exclusionsTitle, exclusionsPath);
  const table = createWrapper().findTable();
  await waitFor(() => expect(table?.findBodyCell(1, 2)?.getElement()).toHaveTextContent(arn));
  expect(exclusions.mock.calls).toEqual([
    [endpoint, undefined, expect.any(AbortSignal)],
    [endpoint, undefined, expect.any(AbortSignal)],
  ]);
});

it('keeps sibling reads, refreshes and a successful write independent', async () => {
  const delayedReplication = deferred<ReplicationRead>();
  const delayedSigning = deferred<SigningRead>();
  replication.mockReturnValueOnce(delayedReplication.promise);
  signing.mockReturnValueOnce(delayedSigning.promise);
  visit();

  expect(await screen.findByText(initialPolicy)).toBeVisible();
  expect(screen.getByText('Loading replication…')).toBeVisible();
  expect(screen.getByText('Loading signing configuration…')).toBeVisible();
  expect(await screen.findByText('No scanning rules')).toBeVisible();
  expect(await screen.findByText('AWS_NATIVE')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Edit registry policy' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Edit registry policy' }));
  const input = await dialog.findByRole('textbox', { name: 'Registry policy' });
  fireEvent.change(input, { target: { value: savedPolicy } });

  await act(async () => {
    delayedReplication.reject(
      new RequestError({ kind: 'other', operation: DESCRIBE_REGISTRY, code: 'ServerException' }),
    );
  });
  expect(await screen.findByText('The replication configuration could not be read')).toBeVisible();
  expect(input).toHaveValue(savedPolicy);
  fireEvent.click(dialog.getByRole('button', { name: 'Save changes' }));
  const flash = await screen.findByText('Registry policy saved.');
  expect(flash).toBeVisible();
  expect(writePolicy).toHaveBeenCalledExactlyOnceWith(endpoint, savedPolicy, expect.any(AbortSignal));
  expect(await screen.findByText(savedPolicy)).toBeVisible();

  await act(async () => delayedSigning.resolve({ kind: 'absent' }));
  expect(await screen.findByRole('button', { name: 'Create signing configuration' })).toBeEnabled();
  expect(flash).toBeVisible();

  refreshReplication();
  expect(await screen.findByText('No replication rules')).toBeVisible();
  expect(screen.queryByText('The replication configuration could not be read')).not.toBeInTheDocument();
  replication.mockResolvedValue({ registryId, rules: [{ destinations: [{ region: 'us-west-2', registryId }] }] });
  refreshReplication();
  expect(await screen.findByRole('cell', { name: 'us-west-2' })).toBeVisible();
  expect(screen.queryByText('No replication rules')).not.toBeInTheDocument();
  expect(screen.getByText(savedPolicy)).toBeVisible();
  expect(screen.getByText('No scanning rules')).toBeVisible();
  expect(screen.getByText('No signing configuration')).toBeVisible();
  expect(screen.getByText('AWS_NATIVE')).toBeVisible();
  expect(flash).toBeVisible();
  expect(replication).toHaveBeenCalledTimes(3);
  expect(policy).toHaveBeenCalledTimes(3);
  expect(scanning).toHaveBeenCalledTimes(1);
  expect(signing).toHaveBeenCalledTimes(1);
  expect(account).toHaveBeenCalledTimes(3);
});

it('discards a draft and ignores reads from the previous target on the same engine origin', async () => {
  const oldReplication = deferred<ReplicationRead>();
  const newPolicy = deferred<RegistryPolicyRead>();
  replication.mockReturnValueOnce(oldReplication.promise);
  const { switchTarget } = visit();

  await screen.findByText(initialPolicy);
  fireEvent.click(screen.getByRole('button', { name: 'Edit registry policy' }));
  const modal = await screen.findByRole('dialog', { name: 'Edit registry policy' });
  const editor = await within(modal).findByRole('textbox', { name: 'Registry policy' });
  fireEvent.change(editor, { target: { value: savedPolicy } });
  expect(editor).toHaveValue(savedPolicy);

  policy.mockReturnValueOnce(newPolicy.promise);
  replication.mockResolvedValue({ registryId: otherRegistryId, rules: [{ destinations: [] }] });
  scanning.mockResolvedValue({
    registryId: otherRegistryId,
    scanningConfiguration: { scanType: 'ENHANCED', rules: [] },
  });
  switchTarget();

  expect(modal).not.toBeInTheDocument();
  expect(screen.queryByText(initialPolicy)).not.toBeInTheDocument();
  expect(screen.queryByDisplayValue(savedPolicy)).not.toBeInTheDocument();
  expect(await screen.findByText('No destinations')).toBeVisible();
  expect(replication.mock.calls[0]?.[1].aborted).toBe(true);
  expect(screen.getByText('Loading registry policy…')).toBeVisible();

  await act(async () => newPolicy.resolve(policyAt(newTargetPolicy, otherRegistryId)));
  expect(await screen.findByText(newTargetPolicy)).toBeVisible();
  await act(async () => {
    oldReplication.resolve({ registryId, rules: [{ destinations: [{ region: 'us-west-1', registryId }] }] });
  });
  await waitFor(() => expect(replication).toHaveBeenCalledTimes(2));
  expect(screen.queryByText('us-west-1')).not.toBeInTheDocument();
  expect(screen.queryByText(registryId)).not.toBeInTheDocument();
  expect(screen.getByText('No destinations')).toBeVisible();
  expect(screen.getByText(newTargetPolicy)).toBeVisible();
  expect(await screen.findByText('ENHANCED')).toBeVisible();
  expect(writePolicy).not.toHaveBeenCalled();
});
