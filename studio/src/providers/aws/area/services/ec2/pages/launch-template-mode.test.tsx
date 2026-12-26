import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { createContext, useContext, useState } from 'react';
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
const LAUNCHED_PATH = '/aws/ec2/instances/instance/i-0new';
const DISCARD = 'Discard what you entered?';
const connection: AreaConnection = {
  engineOrigin: ENDPOINT,
  result: { kind: 'connected', checkedAt: 0, emulator: { port: 9326, endpoint: 'https://127.0.0.1:9326' } },
};
const NOT_STARTED: AreaConnection = {
  engineOrigin: ENDPOINT,
  result: {
    kind: 'emulator-unreachable',
    reason: 'not_started',
    message: 'No emulator listens there',
    checkedAt: 0,
    emulator: { port: 9326, endpoint: 'https://127.0.0.1:9326' },
  },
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

const Connection = createContext(connection);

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
      connection={useContext(Connection)}
    />
  );
}

async function open() {
  const router = createMemoryRouter([{ path: '/aws/*', element: <Area /> }], { initialEntries: [PATH] });
  const client = new QueryClient();
  const tree = (at: AreaConnection) => (
    <Connection value={at}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </Connection>
  );
  const view = render(tree(connection));
  await waitFor(() =>
    expect(page.findAllHeaders().map((each) => text(each.findHeadingText().getElement()))).toContain('Launch instance'),
  );
  return { router, client, connect: (at: AreaConnection) => view.rerender(tree(at)) };
}

const form = () => createWrapper(present(document.querySelector('form'), 'launch form'));
const submit = () => fireEvent.submit(form().getElement());
const modeInput = (mode: 'settings' | 'template') =>
  present(form().findTiles()?.findInputByValue(mode), `${mode} mode`).getElement();
const templateMode = () => fireEvent.click(modeInput('template'));
const settingsMode = () => fireEvent.click(modeInput('settings'));

/** The form's own buttons, by their place: Cancel, then the launch. */
function formButton(which: 'cancel' | 'launch') {
  const buttons = form().findForm()?.findActions()?.findAllButtons() ?? [];
  return present(buttons[which === 'cancel' ? 0 : 1], `${which} button`);
}
const cancel = () => act(() => formButton('cancel').click());
const launch = () => act(() => formButton('launch').click());
const launchButton = () => formButton('launch').getElement();
const alertText = () => text(form().findAlert()?.getElement());

/** The page's one success, by its content; none while nothing succeeded. */
const success = () => page.findFlashbar()?.findItemsByType('success')[0]?.findContent()?.getElement();
const expectSuccess = () => waitFor(() => expect(success()).toHaveTextContent(LAUNCHED));

const modalTitle = () => text(page.findModal()?.findHeader().getElement());
async function answerDiscard(answer: 'keep' | 'discard') {
  await waitFor(() => expect(modalTitle()).toBe(DISCARD));
  const buttons = page.findModal()?.findFooter()?.findAllButtons() ?? [];
  const button = present(buttons[answer === 'keep' ? 0 : 1], `${answer} button`);
  expect(button.getElement()).toHaveTextContent(answer === 'keep' ? 'Keep editing' : 'Discard');
  act(() => button.click());
  await waitFor(() => expect(page.findModal()).toBeNull());
}

function container(title: string) {
  return page.findAllContainers().find((each) => text(each.findHeader()?.getElement()).startsWith(title));
}
const templateContent = () => present(container('Launch template'), 'launch template section').findContent();
const versionLoading = () =>
  templateContent()
    .findAllStatusIndicators()
    .some((each) => text(each.getElement()) === 'Loading default version');
/** Retry of the default version's read, the only button of the section outside its choice. */
const versionRetry = () => templateContent().findButton();

function field(label: string) {
  return present(
    page.findAllFormFields().find((each) => text(each.findLabel()?.getElement()) === label),
    label,
  );
}

const select = (label = 'Launch template') =>
  present(createWrapper(field(label).getElement()).findSelect(), `${label} choice`);
const dropdownText = () => text(select().findDropdown().getElement());
const nameInput = () => present(field('Name - optional').findControl()?.findInput(), 'name');
const userData = () => present(field('User data - optional').findControl()?.findTextarea(), 'user data');
/** Closes the template choice and lets the field retire its list, as it does before a user can open it again. */
async function closeChoices() {
  await act(async () => {
    select().closeDropdown();
    await Promise.resolve();
  });
}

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

const lacking = (operation: string) => new RequestError({ kind: 'not-implemented', operation });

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
    const { router } = await open();
    expect(modeInput('settings')).toBeChecked();
    launch();
    expect(text(field('Image').findError()?.getElement())).toBe('Choose an image.');
    expect(direct.launchInstance).not.toHaveBeenCalled();
    await choose('ami-1', 'Image');
    await choose('t3.micro', 'Instance type');
    launch();
    await expectSuccess();
    expect(router.state.location.pathname).toBe(LAUNCHED_PATH);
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
    act(() => nameInput().setInputValue('web-1'));
    act(() => userData().setTextareaValue('echo hi'));
    await choose('ami-1', 'Image');
    await chooseWeb();
    expect(page.findAllFormFields().map((each) => text(each.findLabel()?.getElement()))).not.toContain(
      'Name - optional',
    );
    settingsMode();
    expect(nameInput().getInputValue()).toBe('web-1');
    expect(userData().getTextareaValue()).toBe('echo hi');
    expect(text(select('Image').findTrigger().getElement())).toContain('al2023');
    templateMode();
    expect(text(select().findTrigger().getElement())).toContain('web');
    await waitFor(() => expect(summary()).toEqual(WEB_SUMMARY));
  });

  it('asks before discarding a changed mode or template, and keeps them on Keep editing', async () => {
    const { router } = await open();
    templateMode();
    cancel();
    await answerDiscard('keep');
    expect(modeInput('template')).toBeChecked();
    await choose('lt-web');
    cancel();
    await answerDiscard('keep');
    expect(text(select().findTrigger().getElement())).toContain('web');
    cancel();
    await answerDiscard('discard');
    await waitFor(() => expect(router.state.location.pathname).toBe('/aws/ec2/instances'));
    expect(api.launchFromTemplate).not.toHaveBeenCalled();
  });

  it('leaves without asking when the first mode is chosen again', async () => {
    const { router } = await open();
    templateMode();
    settingsMode();
    cancel();
    await waitFor(() => expect(router.state.location.pathname).toBe('/aws/ec2/instances'));
    expect(page.findModal()).toBeNull();
  });
});

describe('the launch template choice', () => {
  it('explains the default version and that direct settings are not sent', async () => {
    await open();
    templateMode();
    expect(form().findTiles()?.findItemByValue('template')?.findDescription()?.getElement()).toHaveTextContent(
      'Launch one instance with the template’s default version. Settings entered for a direct launch won’t be sent.',
    );
    expect(page.findAlert()?.getElement()).toHaveTextContent('These instances are in your local emulator');
    launch();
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
    const more = () => select().findDropdownFooter()?.findButton() ?? null;
    expect(more()?.getElement()).toHaveTextContent('Load more');
    act(() => more()?.click());
    await waitFor(() => expect(select().findDropdown().findOptionByValue('lt-jobs')).not.toBeNull());
    expect(dropdownText()).toContain('lt-jobs · Default version 2');
    expect(more()).toBeNull();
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

  it.each(FAILURES)('presents %s of the choices, then the templates on Retry', async (_name, failure, words) => {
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

  it('names DescribeLaunchTemplates answered 501, keeps the choice made and reads no more templates', async () => {
    await open();
    await chooseWeb();
    vi.mocked(templates.listLaunchTemplates).mockRejectedValue(lacking('DescribeLaunchTemplates'));
    const words = '501 Not Implemented for DescribeLaunchTemplates';
    act(() => select().openDropdown());
    await waitFor(() =>
      expect(text(field('Launch template').findControl()?.getElement())).toContain(
        `Not implemented by the emulatorThe emulator answered ${words}, so Studio cannot show the launch templates.`,
      ),
    );
    expect(select().findErrorRecoveryButton()).toBeNull();
    expect(select().findDropdownFooter()?.findButton() ?? null).toBeNull();
    const reads = vi.mocked(templates.listLaunchTemplates).mock.calls.length;
    expect(reads).toBe(2);
    for (let opening = 0; opening < 2; opening += 1) {
      await closeChoices();
      act(() => select().openDropdown());
      await waitFor(() => expect(dropdownText()).toContain(words));
    }
    expect(templates.listLaunchTemplates).toHaveBeenCalledTimes(reads);
    // The other read still answers, so the template chosen before can be launched.
    expect(text(select().findTrigger().getElement())).toContain('web');
    await waitFor(() => expect(summary()).toEqual(WEB_SUMMARY));
    expect(launchButton()).toBeEnabled();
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
    await waitFor(() => expect(text(templateContent().getElement())).toContain('lt-web is gone'));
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
    expect(versionLoading()).toBe(true);
    expect(launchButton()).toBeDisabled();
    submit();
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
    submit();
    expect(versionRetry()?.getElement()).toHaveTextContent('Retry');
    act(() => versionRetry()?.click());
    await waitFor(() => expect(summary()).toEqual(WEB_SUMMARY));
    expect(launchButton()).toBeEnabled();
    expect(api.launchFromTemplate).not.toHaveBeenCalled();
  });

  /** The preview is unavailable, and neither the choice, another template, the mode nor a submission reads it again. */
  async function expectNoMorePreviews() {
    const words = 'The emulator answered 501 Not Implemented for DescribeLaunchTemplateVersions.';
    const expectUnavailable = () => {
      expect(text(templateContent().getElement())).toContain(`Not implemented by the emulator${words}`);
      expect(versionRetry()).toBeNull();
      expect(versionLoading()).toBe(false);
      expect(summary()).toEqual({});
      expect(launchButton()).toBeDisabled();
    };
    await waitFor(expectUnavailable);
    const reads = vi.mocked(api.getDefaultTemplateVersion).mock.calls.length;
    const lists = vi.mocked(templates.listLaunchTemplates).mock.calls.length;
    act(() => select().openDropdown());
    // The choice itself is still read on opening.
    await waitFor(() => expect(templates.listLaunchTemplates).toHaveBeenCalledTimes(lists + 1));
    expectUnavailable();
    await closeChoices();
    await choose('lt-jobs');
    await waitFor(() => expect(text(select().findTrigger().getElement())).toContain('jobs'));
    expectUnavailable();
    settingsMode();
    templateMode();
    expectUnavailable();
    submit();
    expect(api.getDefaultTemplateVersion).toHaveBeenCalledTimes(reads);
    expect(api.launchFromTemplate).not.toHaveBeenCalled();
  }

  it('names DescribeLaunchTemplateVersions answered 501 and reads no default version again', async () => {
    vi.mocked(api.getDefaultTemplateVersion).mockRejectedValue(lacking('DescribeLaunchTemplateVersions'));
    await open();
    templateMode();
    await choose('lt-web');
    await expectNoMorePreviews();
    expect(api.getDefaultTemplateVersion).toHaveBeenCalledOnce();
  });

  it('does the same when the read on reopening the choice is answered 501', async () => {
    await open();
    await chooseWeb();
    vi.mocked(api.getDefaultTemplateVersion).mockRejectedValue(lacking('DescribeLaunchTemplateVersions'));
    act(() => select().openDropdown());
    await waitFor(() => expect(api.getDefaultTemplateVersion).toHaveBeenCalledTimes(2));
    await closeChoices();
    await expectNoMorePreviews();
    expect(api.getDefaultTemplateVersion).toHaveBeenCalledTimes(2);
  });

  it('reads the default version again once a lost connection is back', async () => {
    vi.mocked(api.getDefaultTemplateVersion).mockRejectedValueOnce(lacking('DescribeLaunchTemplateVersions'));
    const { connect } = await open();
    templateMode();
    await choose('lt-web');
    await waitFor(() => expect(text(templateContent().getElement())).toContain('Not implemented by the emulator'));
    connect(NOT_STARTED);
    expect(api.getDefaultTemplateVersion).toHaveBeenCalledOnce();
    connect(connection);
    await waitFor(() => expect(summary()).toEqual(WEB_SUMMARY));
    expect(api.getDefaultTemplateVersion).toHaveBeenCalledTimes(2);
    expect(launchButton()).toBeEnabled();
  });
});

describe('launching from a template', () => {
  it('sends the ID alone, once, whatever was entered for a direct launch', async () => {
    const answer = deferred<string>();
    vi.mocked(api.launchFromTemplate).mockReturnValue(answer.promise);
    const { router } = await open();
    act(() => nameInput().setInputValue('web-1'));
    await choose('ami-1', 'Image');
    await chooseWeb();
    launch();
    await waitFor(() => expect(launchButton()).toHaveTextContent('Launching'));
    launch();
    submit();
    expect(success()).toBeUndefined();
    expect(router.state.location.pathname).toBe(PATH);
    await act(async () => answer.resolve('i-0new'));
    await expectSuccess();
    expect(router.state.location.pathname).toBe(LAUNCHED_PATH);
    expect(api.launchFromTemplate).toHaveBeenCalledExactlyOnceWith(ENDPOINT, 'lt-web', expect.any(AbortSignal));
    expect(direct.launchInstance).not.toHaveBeenCalled();
  });

  // The value's own words; the control that changes it stands after them.
  const PROTECTED = expect.stringMatching(/^OnChanged with ModifyInstanceAttribute\./) as unknown as string;
  const LOADING = { instance: 'Loading instance', protection: undefined, console: undefined };
  const ALL_SHOWN = { instance: 'i-0new', protection: PROTECTED, console: 'boot finished' };

  /** What the instance's page shows of its three reads; `undefined` for a part that is not on the page. */
  function shown() {
    const details = container('Instance details')?.findContent().findKeyValuePairs()?.findItems();
    const value = (label: string) =>
      details?.find((item) => text(item.findLabel()?.getElement()) === label)?.findValue();
    const protection = value('Termination protection');
    const log = container('Console output')?.findContent();
    return {
      instance:
        details === undefined
          ? text(
              page
                .findContentLayout()
                ?.findContent()
                ?.findContainer()
                ?.findContent()
                .findStatusIndicator()
                ?.getElement(),
            )
          : value('Instance ID')?.findCopyToClipboard()?.findDisplayedText()?.getElement().textContent,
      protection:
        protection === undefined ? undefined : text((protection?.findStatusIndicator() ?? protection)?.getElement()),
      console: log === undefined ? undefined : text(log.getElement()),
    };
  }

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
    const { router, client } = await open();
    const expectLaunched = () => {
      expect(router.state.location.pathname).toBe(LAUNCHED_PATH);
      expect(success()).toHaveTextContent(LAUNCHED);
    };
    await chooseWeb();
    launch();
    await expectSuccess();
    await waitFor(() => expect(shown()).toEqual(LOADING));
    await waitFor(() => expect(client.isFetching()).toBe(2));
    expect(instances.getInstance).toHaveBeenCalledTimes(1);
    expect(instances.getTerminationProtection).toHaveBeenCalledTimes(1);
    expect(output.getConsoleOutput).not.toHaveBeenCalled();
    expectLaunched();
    const answered = new Set<keyof typeof settle>();
    for (const read of order) {
      await act(async () => settle[read]());
      answered.add(read);
      const there = answered.has('instance');
      // Each reply shows on the page before the next one is released. Until the instance is there its page only says
      // that it loads, so a protection reply before it shows as that read ended, and at once with the instance.
      await waitFor(() =>
        expect(shown()).toEqual(
          there
            ? {
                instance: 'i-0new',
                protection: answered.has('protection') ? PROTECTED : 'Loading',
                console: answered.has('console') ? 'boot finished' : 'Loading console output…',
              }
            : LOADING,
        ),
      );
      // The console output is asked for with the instance's page, so it is in flight from then on.
      await waitFor(() => expect(client.isFetching()).toBe(there ? 3 - answered.size : 1));
      expect(output.getConsoleOutput).toHaveBeenCalledTimes(there ? 1 : 0);
      expectLaunched();
    }
    expect(output.getConsoleOutput).toHaveBeenCalledExactlyOnceWith(ENDPOINT, 'i-0new', expect.any(AbortSignal));
    expect(shown()).toEqual(ALL_SHOWN);
    expectLaunched();
  });

  it('keeps the result when every read of the instance answers at once', async () => {
    vi.mocked(instances.getTerminationProtection).mockResolvedValue(true);
    vi.mocked(output.getConsoleOutput).mockResolvedValue({ log: { kind: 'text', text: 'boot finished' } });
    const { router } = await open();
    await chooseWeb();
    launch();
    await waitFor(() => expect(shown()).toEqual(ALL_SHOWN));
    expect(router.state.location.pathname).toBe(LAUNCHED_PATH);
    expect(success()).toHaveTextContent(LAUNCHED);
  });

  it.each(FAILURES)('keeps the mode and the choice after %s, with no direct launch', async (_name, failure, words) => {
    vi.mocked(api.launchFromTemplate).mockRejectedValueOnce(new RequestError(failure));
    const { router } = await open();
    await chooseWeb();
    launch();
    await waitFor(() => {
      for (const word of words) expect(alertText()).toContain(word);
    });
    expect(router.state.location.pathname).toBe(PATH);
    expect(modeInput('template')).toBeChecked();
    expect(text(select().findTrigger().getElement())).toContain('web');
    expect(direct.launchInstance).not.toHaveBeenCalled();
    await waitFor(() => expect(launchButton()).toBeEnabled());
    launch();
    await expectSuccess();
  });

  it('drops the summary of a template that was deleted before the launch', async () => {
    const gone = new RequestError({ kind: 'other', operation: 'Op', code: 'NotFound', message: 'lt-web is gone' });
    await open();
    await chooseWeb();
    vi.mocked(api.launchFromTemplate).mockRejectedValue(gone);
    vi.mocked(api.getDefaultTemplateVersion).mockRejectedValue(gone);
    launch();
    await waitFor(() => expect(alertText()).toContain('lt-web is gone'));
    await waitFor(() => expect(summary()).toEqual({}));
    expect(launchButton()).toBeDisabled();
    expect(modeInput('template')).toBeChecked();
    expect(direct.launchInstance).not.toHaveBeenCalled();
  });

  it('is unavailable once the emulator says it does not implement the launch', async () => {
    vi.mocked(api.launchFromTemplate).mockRejectedValue(lacking('RunInstances'));
    await open();
    await chooseWeb();
    launch();
    await waitFor(() => expect(alertText()).toContain('Not implemented by the emulator'));
    expect(alertText()).toContain('RunInstances');
    expect(launchButton()).toBeDisabled();
    launch();
    submit();
    expect(api.launchFromTemplate).toHaveBeenCalledOnce();
  });
});
