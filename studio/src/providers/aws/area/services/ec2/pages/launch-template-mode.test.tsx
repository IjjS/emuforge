import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import type { TokenPage } from '../../../components/use-token-listing';
import AwsArea from '../../../index';
import * as instances from '../api';
import * as choices from '../choices-api';
import * as output from '../console-api';
import * as direct from '../launch-api';
import * as api from '../template-launch-api';
import * as templates from '../template-list-api';

vi.mock('../api', async (original) => ({
  ...(await original<typeof instances>()),
  listInstances: vi.fn(),
  getInstance: vi.fn(),
  getTerminationProtection: vi.fn(),
}));

vi.mock('../choices-api', async (original) => ({
  ...(await original<typeof choices>()),
  getDefaultVpc: vi.fn(),
  listImageChoices: vi.fn(),
  listInstanceTypeChoices: vi.fn(),
}));

vi.mock('../console-api', async (original) => ({
  ...(await original<typeof output>()),
  getConsoleOutput: vi.fn(),
}));

vi.mock('../launch-api', async (original) => ({
  ...(await original<typeof direct>()),
  launchInstance: vi.fn(),
}));

vi.mock('../template-list-api', async (original) => ({
  ...(await original<typeof templates>()),
  listLaunchTemplates: vi.fn(),
}));

vi.mock('../template-launch-api', async (original) => ({
  ...(await original<typeof api>()),
  getDefaultTemplateVersion: vi.fn(),
  launchFromTemplate: vi.fn(),
}));

const ENDPOINT = 'http://127.0.0.1:8326';
const PATH = '/aws/ec2/instances/launch';
const LAUNCHED = 'Launched instance i-0new';
const connection: AreaConnection = {
  engineOrigin: ENDPOINT,
  result: { kind: 'connected', checkedAt: 0, emulator: { port: 9326, endpoint: 'https://127.0.0.1:9326' } },
};
const WEB: templates.LaunchTemplate = { id: 'lt-web', name: 'web', defaultVersion: 1, latestVersion: 3, tags: [] };
const JOBS: templates.LaunchTemplate = { id: 'lt-jobs', name: 'jobs', defaultVersion: 2, latestVersion: 2, tags: [] };
const VERSIONS: Record<string, api.DefaultTemplateVersion> = {
  'lt-web': { number: 1, description: 'first <b>stable</b>', imageId: 'ami-web', instanceType: 't3.micro' },
  'lt-jobs': { number: 2, imageId: 'ami-jobs' },
};
const FOUND: instances.InstanceRead = {
  found: true,
  instance: { id: 'i-0new', state: 'running', groups: [], volumes: [], tags: [] },
};

const page = createWrapper(document.body);
const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

function present<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`Missing ${what}`);
  return value;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function Area() {
  const { pathname } = useLocation();
  const [visit, setVisit] = useState({ path: pathname, count: 0 });
  if (pathname !== visit.path) setVisit({ path: pathname, count: visit.count + 1 });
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
  const router = createMemoryRouter([{ path: '/aws/*', element: <Area /> }], { initialEntries: [PATH] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole('heading', { level: 1, name: 'Launch instance' });
  return router;
}

const form = () => createWrapper(present(document.querySelector('form'), 'launch form'));
const radio = (name: string) => screen.getByRole('radio', { name });
const templateMode = () => fireEvent.click(radio('Use a launch template'));
const settingsMode = () => fireEvent.click(radio('Enter settings'));
const launchButton = () => screen.getByRole('button', { name: 'Launch instance' });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const alertText = () => text(form().findAlert()?.getElement());

function field(label: string) {
  return present(
    page.findAllFormFields().find((each) => text(each.findLabel()?.getElement()) === label),
    label,
  );
}

const select = (label = 'Launch template') =>
  present(createWrapper(field(label).getElement()).findSelect(), `${label} choice`);
const dropdownText = () => text(select().findDropdown().getElement());

async function choose(id: string, label?: string) {
  act(() => select(label).openDropdown());
  await waitFor(() => expect(select(label).findDropdown().findOptionByValue(id)).not.toBeNull());
  act(() => select(label).selectOptionByValue(id));
}

/** The default version's summary, by label; none while it is not shown. */
function summary(): Record<string, string> {
  const items = form().findKeyValuePairs()?.findItems() ?? [];
  return Object.fromEntries(
    items.map((item) => [text(item.findLabel()?.getElement()), text(item.findValue()?.getElement())]),
  );
}

const WEB_SUMMARY = {
  'Version number': '1',
  Description: 'first <b>stable</b>',
  'Image ID': 'ami-web',
  'Instance type': 't3.micro',
};

async function chooseWeb() {
  templateMode();
  await choose('lt-web');
  await waitFor(() => expect(summary()).toEqual(WEB_SUMMARY));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.mocked(templates.listLaunchTemplates).mockResolvedValue({ items: [WEB, JOBS] });
  vi.mocked(api.getDefaultTemplateVersion).mockImplementation(async (_at, id) => VERSIONS[id] ?? {});
  vi.mocked(api.launchFromTemplate).mockResolvedValue('i-0new');
  vi.mocked(direct.launchInstance).mockResolvedValue('i-0new');
  vi.mocked(choices.getDefaultVpc).mockResolvedValue({ id: 'vpc-d', isDefault: true });
  vi.mocked(choices.listImageChoices).mockResolvedValue({ choices: [{ id: 'ami-1', name: 'al2023' }] });
  vi.mocked(choices.listInstanceTypeChoices).mockResolvedValue({
    choices: [{ type: 't3.micro', architectures: ['x86_64'] }],
  });
  vi.mocked(instances.listInstances).mockResolvedValue({ instances: [] });
  vi.mocked(instances.getInstance).mockResolvedValue(FOUND);
  vi.mocked(instances.getTerminationProtection).mockResolvedValue(false);
  vi.mocked(output.getConsoleOutput).mockResolvedValue({ log: { kind: 'none' } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const FAILURES: [string, RequestFailure, string[]][] = [
  [
    'an access refusal',
    { kind: 'access-denied', operation: 'Op', message: 'no <i>policy</i>' },
    ['Access denied', 'Op was refused: no <i>policy</i>'],
  ],
  ['an engine failure', { kind: 'engine-did-not-answer', operation: 'Op' }, [`engine at ${ENDPOINT} did not answer`]],
  [
    'an emulator failure',
    { kind: 'emulator-did-not-answer', operation: 'Op', message: 'refused connection' },
    ['The emulator did not answer'],
  ],
  [
    'a service refusal',
    { kind: 'other', operation: 'Op', code: 'Broken', message: '<b>gone</b>' },
    ['Broken', '<b>gone</b>'],
  ],
];

describe('choosing how to launch', () => {
  it('opens on direct settings, which still check and launch as entered', async () => {
    const router = await open();
    expect(radio('Enter settings')).toBeChecked();
    fireEvent.click(launchButton());
    expect(text(field('Image').findError()?.getElement())).toBe('Choose an image.');
    expect(direct.launchInstance).not.toHaveBeenCalled();
    await choose('ami-1', 'Image');
    await choose('t3.micro', 'Instance type');
    fireEvent.click(launchButton());
    expect(await screen.findByText(LAUNCHED)).toBeVisible();
    expect(router.state.location.pathname).toBe('/aws/ec2/instances/instance/i-0new');
    expect(direct.launchInstance).toHaveBeenCalledExactlyOnceWith(
      ENDPOINT,
      { imageId: 'ami-1', instanceType: 't3.micro' },
      expect.any(AbortSignal),
    );
    expect(templates.listLaunchTemplates).not.toHaveBeenCalled();
    expect(api.launchFromTemplate).not.toHaveBeenCalled();
  });

  it('keeps both drafts when switching back and forth', async () => {
    await open();
    fireEvent.change(screen.getByRole('textbox', { name: 'Name - optional' }), { target: { value: 'web-1' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'User data - optional' }), { target: { value: 'echo hi' } });
    await choose('ami-1', 'Image');
    await chooseWeb();
    expect(screen.queryByRole('textbox', { name: 'Name - optional' })).not.toBeInTheDocument();
    settingsMode();
    expect(screen.getByRole('textbox', { name: 'Name - optional' })).toHaveValue('web-1');
    expect(screen.getByRole('textbox', { name: 'User data - optional' })).toHaveValue('echo hi');
    expect(text(select('Image').findTrigger().getElement())).toContain('al2023');
    templateMode();
    expect(text(select().findTrigger().getElement())).toContain('web');
    await waitFor(() => expect(summary()).toEqual(WEB_SUMMARY));
  });

  it('asks before discarding a changed mode or template, and keeps them on Keep editing', async () => {
    const router = await open();
    templateMode();
    press('Cancel');
    expect(await screen.findByText('Discard what you entered?')).toBeVisible();
    press('Keep editing');
    await waitFor(() => expect(screen.queryByText('Discard what you entered?')).not.toBeInTheDocument());
    await choose('lt-web');
    press('Cancel');
    fireEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(screen.queryByText('Discard what you entered?')).not.toBeInTheDocument());
    expect(text(select().findTrigger().getElement())).toContain('web');
    press('Cancel');
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/aws/ec2/instances'));
    expect(api.launchFromTemplate).not.toHaveBeenCalled();
  });

  it('leaves without asking when the first mode is chosen again', async () => {
    const router = await open();
    templateMode();
    settingsMode();
    press('Cancel');
    await waitFor(() => expect(router.state.location.pathname).toBe('/aws/ec2/instances'));
    expect(screen.queryByText('Discard what you entered?')).not.toBeInTheDocument();
  });
});

describe('the launch template choice', () => {
  it('explains the default version and that direct settings are not sent', async () => {
    await open();
    templateMode();
    expect(
      screen.getByText(
        'Launch one instance with the template’s default version. Settings entered for a direct launch won’t be sent.',
      ),
    ).toBeVisible();
    expect(screen.getByText('These instances are in your local emulator')).toBeVisible();
    fireEvent.click(launchButton());
    expect(text(field('Launch template').findError()?.getElement())).toBe('Choose a launch template.');
    expect(api.launchFromTemplate).not.toHaveBeenCalled();
    expect(api.getDefaultTemplateVersion).not.toHaveBeenCalled();
  });

  it('chooses by ID across pages, showing each name and default version', async () => {
    vi.mocked(templates.listLaunchTemplates).mockImplementation(async (_at, token) =>
      token === undefined ? { items: [WEB], next: 'page-two' } : { items: [JOBS] },
    );
    await open();
    templateMode();
    act(() => select().openDropdown());
    await waitFor(() => expect(select().findDropdown().findOptionByValue('lt-web')).not.toBeNull());
    expect(dropdownText()).toContain('web');
    expect(dropdownText()).toContain('lt-web · Default version 1');
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(select().findDropdown().findOptionByValue('lt-jobs')).not.toBeNull());
    expect(dropdownText()).toContain('lt-jobs · Default version 2');
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    expect(vi.mocked(templates.listLaunchTemplates).mock.calls).toEqual(
      [undefined, 'page-two'].map((token) => [ENDPOINT, token, expect.any(AbortSignal)]),
    );
    act(() => select().selectOptionByValue('lt-jobs'));
    await waitFor(() =>
      expect(summary()).toEqual({
        'Version number': '2',
        Description: '-',
        'Image ID': 'ami-jobs',
        'Instance type': '-',
      }),
    );
    expect(api.getDefaultTemplateVersion).toHaveBeenCalledExactlyOnceWith(ENDPOINT, 'lt-jobs', expect.any(AbortSignal));
  });

  it('shows loading, then that there are none', async () => {
    const answer = deferred<TokenPage<templates.LaunchTemplate>>();
    vi.mocked(templates.listLaunchTemplates).mockReturnValue(answer.promise);
    await open();
    templateMode();
    act(() => select().openDropdown());
    await waitFor(() => expect(dropdownText()).toContain('Loading launch templates'));
    await act(async () => answer.resolve({ items: [] }));
    await waitFor(() => expect(dropdownText()).toContain('No launch templates'));
  });

  it.each([
    ...FAILURES,
    [
      'an unimplemented operation',
      { kind: 'not-implemented', operation: 'DescribeLaunchTemplates' },
      ['Not implemented by the emulator', 'DescribeLaunchTemplates'],
    ] satisfies (typeof FAILURES)[number],
  ])('presents %s of the choices, then the templates on Retry', async (_name, failure, words) => {
    vi.mocked(templates.listLaunchTemplates).mockRejectedValueOnce(new RequestError(failure));
    await open();
    templateMode();
    act(() => select().openDropdown());
    await waitFor(() => {
      for (const word of words) expect(dropdownText()).toContain(word);
    });
    act(() => present(select().findErrorRecoveryButton(), 'retry').click());
    await waitFor(() => expect(select().findDropdown().findOptionByValue('lt-web')).not.toBeNull());
  });

  it('reads the choices and the chosen default version again on reopening', async () => {
    await open();
    await chooseWeb();
    vi.mocked(templates.listLaunchTemplates).mockResolvedValue({ items: [JOBS] });
    vi.mocked(api.getDefaultTemplateVersion).mockRejectedValueOnce(
      new RequestError({ kind: 'other', operation: 'Op', code: 'NotFound', message: 'lt-web is gone' }),
    );
    act(() => select().openDropdown());
    await waitFor(() => expect(select().findDropdown().findOptionByValue('lt-jobs')).not.toBeNull());
    expect(select().findDropdown().findOptionByValue('lt-web')).toBeNull();
    expect(await screen.findByText(/lt-web is gone/)).toBeVisible();
    expect(summary()).toEqual({});
    expect(launchButton()).toBeDisabled();
    act(() => select().selectOptionByValue('lt-jobs'));
    await waitFor(() => expect(summary()).toMatchObject({ 'Image ID': 'ami-jobs' }));
    expect(launchButton()).toBeEnabled();
  });
});

describe('the default version', () => {
  it('clears the earlier summary at once and ignores its late answer', async () => {
    const late = deferred<api.DefaultTemplateVersion>();
    const current = deferred<api.DefaultTemplateVersion>();
    await open();
    await chooseWeb();
    vi.mocked(api.getDefaultTemplateVersion).mockImplementation((_at, id) =>
      id === 'lt-web' ? late.promise : current.promise,
    );
    // Opening reads the shown template again; that answer is still on its way when another one is chosen.
    await choose('lt-jobs');
    expect(summary()).toEqual({});
    expect(screen.getByText('Loading default version')).toBeVisible();
    expect(launchButton()).toBeDisabled();
    fireEvent.submit(present(document.querySelector('form'), 'launch form'));
    await act(async () => late.resolve({ number: 9, imageId: 'ami-late' }));
    expect(summary()).toEqual({});
    await act(async () => current.resolve({ number: 2, imageId: 'ami-jobs' }));
    await waitFor(() => expect(summary()).toMatchObject({ 'Version number': '2', 'Image ID': 'ami-jobs' }));
    expect(api.launchFromTemplate).not.toHaveBeenCalled();
  });

  it.each(FAILURES)('holds the launch after %s until Retry succeeds', async (_name, failure, words) => {
    vi.mocked(api.getDefaultTemplateVersion).mockRejectedValueOnce(new RequestError(failure));
    await open();
    templateMode();
    await choose('lt-web');
    await waitFor(() => {
      for (const word of words) expect(text(form().getElement())).toContain(word);
    });
    expect(launchButton()).toBeDisabled();
    fireEvent.submit(present(document.querySelector('form'), 'launch form'));
    press('Retry');
    await waitFor(() => expect(summary()).toEqual(WEB_SUMMARY));
    expect(launchButton()).toBeEnabled();
    expect(api.launchFromTemplate).not.toHaveBeenCalled();
  });

  it('names the operation when the emulator does not implement the read', async () => {
    vi.mocked(api.getDefaultTemplateVersion).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: 'DescribeLaunchTemplateVersions' }),
    );
    await open();
    templateMode();
    await choose('lt-web');
    expect(
      await screen.findByText('The emulator answered 501 Not Implemented for DescribeLaunchTemplateVersions.'),
    ).toBeVisible();
    expect(launchButton()).toBeDisabled();
  });
});

describe('launching from a template', () => {
  it('sends the ID alone, once, whatever was entered for a direct launch', async () => {
    const answer = deferred<string>();
    vi.mocked(api.launchFromTemplate).mockReturnValue(answer.promise);
    const router = await open();
    fireEvent.change(screen.getByRole('textbox', { name: 'Name - optional' }), { target: { value: 'web-1' } });
    await choose('ami-1', 'Image');
    await chooseWeb();
    fireEvent.click(launchButton());
    const pending = await screen.findByRole('button', { name: 'Launching' });
    fireEvent.click(pending);
    fireEvent.submit(present(document.querySelector('form'), 'launch form'));
    expect(screen.queryByText(LAUNCHED)).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe(PATH);
    await act(async () => answer.resolve('i-0new'));
    expect(await screen.findByText(LAUNCHED)).toBeVisible();
    expect(router.state.location.pathname).toBe('/aws/ec2/instances/instance/i-0new');
    expect(api.launchFromTemplate).toHaveBeenCalledExactlyOnceWith(ENDPOINT, 'lt-web', expect.any(AbortSignal));
    expect(direct.launchInstance).not.toHaveBeenCalled();
  });

  // The console output is read once the instance is there, so it never answers before the instance does.
  it.each([
    [['protection', 'instance', 'console']],
    [['instance', 'console', 'protection']],
    [['instance', 'protection', 'console']],
  ] as const)('keeps the returned instance and the result while its reads answer in the order %j', async (order) => {
    const answers = {
      instance: deferred<instances.InstanceRead>(),
      protection: deferred<boolean>(),
      console: deferred<output.ConsoleOutput>(),
    };
    vi.mocked(instances.getInstance).mockReturnValue(answers.instance.promise);
    vi.mocked(instances.getTerminationProtection).mockReturnValue(answers.protection.promise);
    vi.mocked(output.getConsoleOutput).mockReturnValue(answers.console.promise);
    const settle = {
      instance: () => answers.instance.resolve(FOUND),
      protection: () => answers.protection.resolve(true),
      console: () => answers.console.resolve({ log: { kind: 'text', text: 'boot finished' } }),
    };
    const router = await open();
    const expectLaunched = () => {
      expect(router.state.location.pathname).toBe('/aws/ec2/instances/instance/i-0new');
      expect(screen.getByText(LAUNCHED)).toBeVisible();
    };
    await chooseWeb();
    fireEvent.click(launchButton());
    expect(await screen.findByText(LAUNCHED)).toBeVisible();
    await waitFor(() => expect(instances.getInstance).toHaveBeenCalledTimes(1));
    expect(instances.getTerminationProtection).toHaveBeenCalledTimes(1);
    expect(output.getConsoleOutput).not.toHaveBeenCalled();
    for (const read of order) {
      await act(async () => settle[read]());
      if (read === 'instance') {
        await waitFor(() =>
          expect(output.getConsoleOutput).toHaveBeenCalledExactlyOnceWith(ENDPOINT, 'i-0new', expect.any(AbortSignal)),
        );
      }
      expectLaunched();
    }
    expect(await screen.findByText('boot finished')).toBeVisible();
    expect(await screen.findByText('Changed with ModifyInstanceAttribute.')).toBeVisible();
    expectLaunched();
  });

  it('keeps the result when every read of the instance answers at once', async () => {
    vi.mocked(output.getConsoleOutput).mockResolvedValue({ log: { kind: 'text', text: 'boot finished' } });
    const router = await open();
    await chooseWeb();
    fireEvent.click(launchButton());
    expect(await screen.findByText('boot finished')).toBeVisible();
    expect(router.state.location.pathname).toBe('/aws/ec2/instances/instance/i-0new');
    expect(screen.getByText(LAUNCHED)).toBeVisible();
  });

  it.each(FAILURES)('keeps the mode and the choice after %s, with no direct launch', async (_name, failure, words) => {
    vi.mocked(api.launchFromTemplate).mockRejectedValueOnce(new RequestError(failure));
    const router = await open();
    await chooseWeb();
    fireEvent.click(launchButton());
    await waitFor(() => {
      for (const word of words) expect(alertText()).toContain(word);
    });
    expect(router.state.location.pathname).toBe(PATH);
    expect(radio('Use a launch template')).toBeChecked();
    expect(text(select().findTrigger().getElement())).toContain('web');
    expect(direct.launchInstance).not.toHaveBeenCalled();
    await waitFor(() => expect(launchButton()).toBeEnabled());
    fireEvent.click(launchButton());
    expect(await screen.findByText(LAUNCHED)).toBeVisible();
  });

  it('drops the summary of a template that was deleted before the launch', async () => {
    const gone = new RequestError({ kind: 'other', operation: 'Op', code: 'NotFound', message: 'lt-web is gone' });
    await open();
    await chooseWeb();
    vi.mocked(api.launchFromTemplate).mockRejectedValue(gone);
    vi.mocked(api.getDefaultTemplateVersion).mockRejectedValue(gone);
    fireEvent.click(launchButton());
    await waitFor(() => expect(alertText()).toContain('lt-web is gone'));
    await waitFor(() => expect(summary()).toEqual({}));
    expect(launchButton()).toBeDisabled();
    expect(radio('Use a launch template')).toBeChecked();
    expect(direct.launchInstance).not.toHaveBeenCalled();
  });

  it('is unavailable once the emulator says it does not implement the launch', async () => {
    vi.mocked(api.launchFromTemplate).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: 'RunInstances' }),
    );
    await open();
    await chooseWeb();
    fireEvent.click(launchButton());
    await waitFor(() => expect(alertText()).toContain('Not implemented by the emulator'));
    expect(alertText()).toContain('RunInstances');
    expect(launchButton()).toBeDisabled();
  });
});
