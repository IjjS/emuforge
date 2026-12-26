import {
  EKSClient,
  type ClusterVersionInformation,
  type DescribeClusterVersionsCommand,
  type DescribeClusterVersionsResponse,
} from '@aws-sdk/client-eks';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { NOT_IN_LIST } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import type { EditorSubject } from '../contracts';
import type { ClusterRecord } from '../requests/clusters';
import {
  OptionalSettings,
  optionalSettingsChanged,
  SettingsSection,
  settingsModel,
  VersionFields,
  type SettingsDraft,
} from './index';

type Input = DescribeClusterVersionsCommand['input'];

const CONNECTION: AreaConnection = { result: undefined, engineOrigin: 'http://127.0.0.1:9961' };
const UNSET = 'Leave this setting out of the request.';

const XL = {
  tierName: 'tier-xl',
  apiRequestConcurrency: 2000,
  podSchedulingRatePerSecond: 167,
  clusterDatabaseSizeGb: 16,
};
const NEWEST: ClusterVersionInformation = {
  clusterVersion: '1.37',
  kubernetesPatchVersion: '1.37.0',
  versionStatus: 'STANDARD_SUPPORT',
  controlPlaneScalingTiers: [XL, { tierName: 'tier-2xl' }],
};
const DEFAULT: ClusterVersionInformation = {
  clusterVersion: '1.36',
  kubernetesPatchVersion: '1.36.2',
  versionStatus: 'STANDARD_SUPPORT',
  defaultVersion: true,
  controlPlaneScalingTiers: [XL],
};
const EXTENDED: ClusterVersionInformation = {
  clusterVersion: '1.33',
  kubernetesPatchVersion: '1.33.9',
  versionStatus: 'EXTENDED_SUPPORT',
  controlPlaneScalingTiers: [{ tierName: 'tier-2xl' }],
};
const UNSUPPORTED: ClusterVersionInformation = { clusterVersion: '1.29', versionStatus: 'UNSUPPORTED' };
const CATALOGUE = [NEWEST, DEFAULT, EXTENDED, UNSUPPORTED];

const versions = vi.fn<(input: Input) => Promise<DescribeClusterVersionsResponse>>();

/** The catalogue in two pages, the extended version on the second. */
async function answer({ defaultOnly, clusterVersions, nextToken }: Input): Promise<DescribeClusterVersionsResponse> {
  if (defaultOnly) return { clusterVersions: [DEFAULT] };
  if (clusterVersions) {
    return { clusterVersions: CATALOGUE.filter(({ clusterVersion = '' }) => clusterVersions.includes(clusterVersion)) };
  }
  return nextToken === undefined
    ? { clusterVersions: [NEWEST, DEFAULT], nextToken: 'v2' }
    : { clusterVersions: [EXTENDED, UNSUPPORTED] };
}

beforeEach(() => {
  versions.mockReset().mockImplementation(answer);
  vi.spyOn(
    EKSClient.prototype as unknown as { send: (command: DescribeClusterVersionsCommand) => Promise<unknown> },
    'send',
  ).mockImplementation((command) => {
    if (command.constructor.name !== 'DescribeClusterVersionsCommand') {
      throw new Error(`Unexpected ${command.constructor.name}`);
    }
    return versions(command.input);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const refusal = (kind: 'other' | 'not-implemented') =>
  new RequestError(
    kind === 'other'
      ? { kind, operation: 'DescribeClusterVersions', code: 'ServerException', message: 'Try later' }
      : { kind, operation: 'DescribeClusterVersions' },
  );

const edit = (cluster: Partial<ClusterRecord>): EditorSubject => ({
  mode: 'edit',
  cluster: { name: 'orders', version: '1.36', ...cluster },
});

/** The section as the page holds it. `sent` is the request part of the last accepted submission. */
function mount(subject: EditorSubject = { mode: 'create' }, Section: typeof SettingsSection = SettingsSection) {
  const submitted = vi.fn();
  function Page() {
    const [start] = useState(() => settingsModel.initial(subject));
    const [draft, setDraft] = useState(start);
    const [tried, setTried] = useState(false);
    const [disabled, setDisabled] = useState(false);
    const errors = settingsModel.errors(subject, draft);
    return (
      <>
        <Section
          connection={CONNECTION}
          subject={subject}
          draft={draft}
          onChange={setDraft}
          errors={tried ? errors : {}}
          disabled={disabled}
        />
        <output aria-label="Changed">{String(settingsModel.isChanged(start, draft))}</output>
        <button
          onClick={() => {
            setTried(true);
            if (Object.keys(errors).length > 0) return;
            submitted(
              subject.mode === 'create'
                ? settingsModel.createFragment(draft)
                : settingsModel.updateFragment(start, draft),
              settingsModel.confirmations(start, draft),
            );
          }}
        >
          Submit
        </button>
        <button onClick={() => setDisabled(true)}>Hold</button>
      </>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <Page />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const submit = () => {
    submitted.mockClear();
    press('Submit');
  };
  return {
    sent: (): unknown => {
      submit();
      expect(submitted).toHaveBeenCalledTimes(1);
      return submitted.mock.calls[0]?.[0];
    },
    confirmed: (): unknown => {
      submit();
      return submitted.mock.calls[0]?.[1];
    },
    refused: () => {
      submit();
      expect(submitted).not.toHaveBeenCalled();
    },
  };
}

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const changed = () => screen.getByLabelText('Changed').textContent;
const inputs = () => versions.mock.calls.map(([input]) => input);

const labels = () =>
  createWrapper()
    .findAllFormFields()
    .map((each) => each.findLabel()?.getElement().textContent);

/** The field of `label`, marked optional or not. */
function findField(label: string) {
  return createWrapper()
    .findAllFormFields()
    .find((each) => each.findLabel()?.getElement().textContent?.replace(' - optional', '') === label);
}

function field(label: string) {
  const found = findField(label);
  if (!found) throw new Error(`No field ${label}`);
  return found;
}

function select(label: string) {
  const found = field(label).findControl()?.findSelect();
  if (!found) throw new Error(`No select ${label}`);
  return found;
}

const shown = (label: string) => select(label).findTrigger().getElement().textContent ?? '';
const errorOf = (label: string) => field(label).findError()?.getElement().textContent;
const open = (label: string) => act(async () => select(label).openDropdown());
const close = (label: string) => act(async () => select(label).closeDropdown());
const dropdown = (label: string) => select(label).findDropdown();
const footer = (label: string) => dropdown(label).findFooterRegion()?.getElement().textContent;

/** The offered values with their descriptions, in order. */
async function offers(label: string) {
  await open(label);
  const list = dropdown(label)
    .findOptions()
    .map((option) => [option.findLabel().getElement().textContent, option.findDescription()?.getElement().textContent]);
  await close(label);
  return list;
}

async function choose(label: string, value: string) {
  await open(label);
  await waitFor(() => expect(dropdown(label).findOptionByValue(value)).not.toBeNull());
  await act(async () => select(label).selectOptionByValue(value));
}

async function loadMore() {
  await act(async () => press('Load more'));
}

async function chooseVersion(version: string) {
  await open(VERSION);
  await waitFor(() => expect(dropdown(VERSION).findOptionByValue('1.37')).not.toBeNull());
  if (version === '1.33') {
    await loadMore();
    await waitFor(() => expect(dropdown(VERSION).findOptionByValue('1.33')).not.toBeNull());
  }
  await act(async () => select(VERSION).selectOptionByValue(version));
  await detailsRead();
}

const detailsRead = () => waitFor(() => expect(screen.queryByText('Loading version details')).not.toBeInTheDocument());

const VERSION = 'Kubernetes version';
const SUPPORT = 'Support type';
const TIER = 'Control plane scaling tier';
const MODE = 'Authentication mode';
const CREATOR = 'Creator administrator access';
const ZONAL = 'Zonal shift';
const PROTECTION = 'Deletion protection';

describe('optional settings', () => {
  const VERSION_LABELS = [VERSION, SUPPORT, TIER];
  const OTHER_LABELS = [MODE, CREATOR, 'Logging', ZONAL, PROTECTION];
  const networkHeadings = () => screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);
  const marked = (names: readonly string[]) => names.map((name) => `${name} - optional`);

  it('marks each setting of a new cluster, but no field inside a choice', async () => {
    mount();
    await detailsRead();
    await choose(MODE, 'API');
    expect(labels()).toEqual(marked([...VERSION_LABELS, ...OTHER_LABELS]));
    expect(networkHeadings()).toEqual(marked(['Remote node networks', 'Remote pod networks']));

    fireEvent.click(screen.getByRole('radio', { name: 'Choose log types' }));
    press('Add node network');
    expect(labels().filter((label) => !label?.endsWith(' - optional'))).toEqual([
      'Enabled log types',
      'CIDR blocks of node network 1',
    ]);
  });

  it('marks nothing on an edit', async () => {
    mount(edit({}));
    await detailsRead();
    expect(labels()).toEqual([SUPPORT, TIER, MODE, 'Logging', ZONAL, PROTECTION]);
    expect(networkHeadings()).toEqual(['Remote node networks', 'Remote pod networks']);
  });

  it('come apart from the version and what depends on it', async () => {
    mount({ mode: 'create' }, VersionFields);
    await detailsRead();
    expect(labels()).toEqual(marked(VERSION_LABELS));
    cleanup();

    versions.mockClear();
    const page = mount({ mode: 'create' }, OptionalSettings);
    expect(labels()).toEqual(marked([MODE, 'Logging', ZONAL, PROTECTION]));
    expect(screen.getByRole('button', { name: 'Add pod network' })).toBeInTheDocument();
    await choose(ZONAL, 'true');
    expect(page.sent()).toEqual({ zonalShiftConfig: { enabled: true } });
    expect(versions).not.toHaveBeenCalled();
  });

  it('tell their own changes from those of the version', () => {
    const start = settingsModel.initial({ mode: 'create' });
    const holds = (changes: Partial<SettingsDraft>) => optionalSettingsChanged(start, { ...start, ...changes });
    expect(holds({})).toBe(false);
    expect(
      holds({ version: { clusterVersion: '1.37' }, supportType: { value: 'STANDARD' }, tier: { value: 'tier-xl' } }),
    ).toBe(false);
    for (const changes of [
      { authenticationMode: 'API' },
      { creatorAdmin: false },
      { logTypes: [] },
      { zonalShift: false },
      { deletionProtection: false },
      { nodeNetworks: [{ key: 1, cidrs: [{ key: 2, value: '' }] }] },
      { podNetworks: [{ key: 1, cidrs: [{ key: 2, value: '' }] }] },
    ] satisfies Partial<SettingsDraft>[]) {
      expect(holds(changes)).toBe(true);
    }
  });
});

describe('version in effect', () => {
  it('reads the default version, then the selected one, and sends only a selected version', async () => {
    const page = mount();
    expect(screen.getByText('Loading version details')).toBeInTheDocument();
    expect(await screen.findByText("The emulator's default is 1.36.")).toBeInTheDocument();
    expect(inputs()).toEqual([{ defaultOnly: true }]);
    expect(shown(VERSION)).toBe(`Use emulator default${UNSET}`);
    expect(page.sent()).toEqual({});
    expect(changed()).toBe('false');

    await chooseVersion('1.37');
    expect(inputs().at(-1)).toEqual({ clusterVersions: ['1.37'] });
    expect(page.sent()).toEqual({ version: '1.37' });
    expect(changed()).toBe('true');

    await choose(VERSION, '');
    await detailsRead();
    expect(inputs().at(-1)).toEqual({ defaultOnly: true });
    expect(page.sent()).toEqual({});
  });

  it('reads the current version on an edit and offers no version to choose', async () => {
    const page = mount(edit({ version: '1.33' }));
    await detailsRead();
    expect(inputs()).toEqual([{ clusterVersions: ['1.33'] }]);
    expect(findField(VERSION)).toBeUndefined();
    expect(screen.getByText('1.33')).toBeInTheDocument();
    expect(
      screen.getByText(
        'To move to another version, use Change version in the Updates and insights tab of the cluster page.',
      ),
    ).toBeInTheDocument();
    expect(page.sent()).toEqual({});
  });

  it('drops the answer for a version that is no longer chosen', async () => {
    let answerNewest!: (value: DescribeClusterVersionsResponse) => void;
    versions.mockImplementation((input) =>
      input.clusterVersions?.[0] === '1.37' ? new Promise((resolve) => (answerNewest = resolve)) : answer(input),
    );
    mount();
    await detailsRead();
    await choose(VERSION, '1.37');
    expect(screen.getByText('Loading version details')).toBeInTheDocument();
    await choose(VERSION, '1.36');
    await detailsRead();
    await act(async () => answerNewest({ clusterVersions: [NEWEST] }));
    expect((await offers(TIER)).map(([label]) => label)).toEqual(['Use emulator default', 'standard', 'tier-xl']);
  });
});

describe('version choices', () => {
  it('describes each supported version, continues by token and reads again on reopening', async () => {
    mount();
    await detailsRead();
    versions.mockClear();
    await open(VERSION);
    await waitFor(() => expect(dropdown(VERSION).findOptions()).toHaveLength(3));
    const newest = dropdown(VERSION).findOptionByValue('1.37');
    expect(newest?.getElement()).toHaveTextContent('Patch 1.37.0 · STANDARD_SUPPORT');
    expect(newest?.getElement()).not.toHaveTextContent('Default version');
    expect(dropdown(VERSION).findOptionByValue('1.36')?.getElement()).toHaveTextContent('Default version');

    await loadMore();
    await waitFor(() => expect(dropdown(VERSION).findOptions()).toHaveLength(4));
    expect(dropdown(VERSION).findOptionByValue('1.33')?.getElement()).toHaveTextContent(
      'Patch 1.33.9 · EXTENDED_SUPPORT',
    );
    expect(dropdown(VERSION).findOptionByValue('1.29')).toBeNull();
    expect(inputs()).toEqual([{}, { nextToken: 'v2' }]);

    await act(async () => select(VERSION).findFilteringInput()?.setInputValue('9.9'));
    await waitFor(() => expect(dropdown(VERSION).getElement()).toHaveTextContent('No Kubernetes versions match'));
    await close(VERSION);

    versions.mockResolvedValue({ clusterVersions: [{ ...EXTENDED, clusterVersion: '1.38' }] });
    await open(VERSION);
    await waitFor(() => expect(dropdown(VERSION).findOptionByValue('1.38')).not.toBeNull());
    expect(dropdown(VERSION).findOptionByValue('1.37')).toBeNull();
  });

  it('tells loading, a failure and an empty catalogue apart', async () => {
    mount();
    await detailsRead();
    let fail!: (reason: unknown) => void;
    versions.mockImplementationOnce(() => new Promise((_resolve, reject) => (fail = reject)));
    await open(VERSION);
    expect(footer(VERSION)).toContain('Loading Kubernetes versions');
    await act(async () => fail(refusal('other')));
    await waitFor(() => expect(footer(VERSION)).toContain('The Kubernetes versions could not be loaded'));
    expect(footer(VERSION)).toContain('Try later');

    versions.mockResolvedValue({ clusterVersions: [] });
    await act(async () => select(VERSION).findErrorRecoveryButton()?.click());
    await waitFor(() => expect(footer(VERSION)).toContain('No Kubernetes versions'));
    expect(inputs().slice(-2)).toEqual([{}, {}]);
  });
});

describe('choices that follow the version', () => {
  it('keeps valid choices, asks to replace lost ones and restores them with their version', async () => {
    const page = mount();
    await detailsRead();
    expect(await offers(SUPPORT)).toEqual([
      ['Use emulator default', UNSET],
      ['STANDARD', 'Sends STANDARD for support type.'],
      ['EXTENDED', 'Sends EXTENDED for support type.'],
    ]);
    expect(await offers(TIER)).toEqual([
      ['Use emulator default', UNSET],
      ['standard', 'Uses the standard control plane tier.'],
      ['tier-xl', 'API request concurrency 2000 · 167 pods scheduled per second · 16 GB cluster database'],
    ]);
    await choose(SUPPORT, 'STANDARD');
    await choose(TIER, 'tier-xl');
    const chosen = {
      upgradePolicy: { supportType: 'STANDARD' },
      controlPlaneScalingConfig: { tier: 'tier-xl' },
    };

    await chooseVersion('1.37');
    expect(page.sent()).toEqual({ version: '1.37', ...chosen });

    await chooseVersion('1.33');
    expect(errorOf(SUPPORT)).toContain('Choose a support type for 1.33.');
    expect(errorOf(TIER)).toContain('Choose a scaling tier for 1.33.');
    expect((await offers(SUPPORT)).map(([label]) => label)).toEqual(['Use emulator default', 'EXTENDED']);
    expect((await offers(TIER)).map(([label]) => label)).toEqual(['Use emulator default', 'standard', 'tier-2xl']);
    page.refused();

    await chooseVersion('1.37');
    expect(shown(SUPPORT)).toContain('STANDARD');
    expect(page.sent()).toEqual({ version: '1.37', ...chosen });

    await chooseVersion('1.33');
    await choose(SUPPORT, 'EXTENDED');
    await choose(TIER, '');
    expect(errorOf(TIER)).toBeUndefined();
    expect(page.sent()).toEqual({ version: '1.33', upgradePolicy: { supportType: 'EXTENDED' } });
    await chooseVersion('1.37');
    expect(page.sent()).toEqual({ version: '1.37', upgradePolicy: { supportType: 'EXTENDED' } });
  });

  it('permits both support types and keeps an unlisted tier on an edit', async () => {
    const page = mount(
      edit({
        version: '1.33',
        upgradePolicy: { supportType: 'EXTENDED' },
        controlPlaneScalingConfig: { tier: 'tier-8xl' },
      }),
    );
    await detailsRead();
    expect((await offers(SUPPORT)).map(([label]) => label)).toEqual(['STANDARD', 'EXTENDED']);
    expect(shown(TIER)).toBe(`tier-8xl${NOT_IN_LIST}`);
    expect(page.sent()).toEqual({});

    await choose(SUPPORT, 'STANDARD');
    expect(page.sent()).toEqual({ upgradePolicy: { supportType: 'STANDARD' } });
    await choose(SUPPORT, 'EXTENDED');
    await choose(TIER, 'tier-2xl');
    expect(page.sent()).toEqual({ controlPlaneScalingConfig: { tier: 'tier-2xl' } });
    await choose(TIER, 'tier-8xl');
    expect(page.sent()).toEqual({});
    expect(changed()).toBe('false');
  });

  it('holds back an unchecked choice while the details fail, and checks it after Retry', async () => {
    const page = mount();
    await detailsRead();
    await choose(SUPPORT, 'STANDARD');
    await choose(TIER, 'tier-xl');
    versions.mockImplementation(async (input) => {
      if (input.clusterVersions) throw refusal('other');
      return answer(input);
    });
    await chooseVersion('1.37');
    expect(await screen.findByText('DescribeClusterVersions failed.')).toBeInTheDocument();
    page.refused();
    expect(errorOf(SUPPORT)).toContain('The details of 1.37 are needed to check this choice.');
    expect(errorOf(TIER)).toContain('The details of 1.37 are needed to check this choice.');
    await open(TIER);
    expect(footer(TIER)).toContain('The scaling tiers could not be loaded.');

    versions.mockImplementation(answer);
    await act(async () => select(TIER).findErrorRecoveryButton()?.click());
    await waitFor(() => expect(screen.queryByText('DescribeClusterVersions failed.')).not.toBeInTheDocument());
    await detailsRead();
    await waitFor(() => expect(errorOf(TIER)).toBeUndefined());
    expect(page.sent()).toMatchObject({ version: '1.37', controlPlaneScalingConfig: { tier: 'tier-xl' } });
  });

  it('offers no Retry for an operation the emulator does not implement', async () => {
    versions.mockRejectedValue(refusal('not-implemented'));
    mount();
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    await open(TIER);
    expect(select(TIER).findErrorRecoveryButton()).toBeNull();
    expect(dropdown(TIER).findOptionByValue('standard')).not.toBeNull();
  });

  it('says when the emulator lists no details or no provisioned tiers', async () => {
    versions.mockResolvedValue({ clusterVersions: [] });
    mount(edit({ version: '1.28' }));
    expect(await screen.findByText('The emulator returned no details for 1.28.')).toBeInTheDocument();
    await open(TIER);
    expect(footer(TIER)).toContain('The emulator lists no provisioned tiers for 1.28.');
  });
});

describe('logging', () => {
  const TYPES = ['api', 'audit', 'authenticator', 'controllerManager', 'scheduler'];
  const box = (type: string) => screen.getByRole<HTMLInputElement>('checkbox', { name: `${type} Enabled log types` });
  const toggle = (type: string) => fireEvent.click(box(type));

  it('sends the full enabled set or an empty list, unlike an untouched setting', async () => {
    const page = mount();
    await detailsRead();
    expect(page.sent()).toEqual({});
    fireEvent.click(screen.getByRole('radio', { name: 'Choose log types' }));
    for (const type of TYPES) {
      expect(screen.getByText(`Sends ${type} for enabled log types.`)).toBeInTheDocument();
      toggle(type);
    }
    expect(page.sent()).toEqual({ logging: { clusterLogging: [{ types: TYPES, enabled: true }] } });
    toggle('audit');
    toggle('authenticator');
    toggle('controllerManager');
    expect(page.sent()).toEqual({ logging: { clusterLogging: [{ types: ['api', 'scheduler'], enabled: true }] } });
    toggle('api');
    toggle('scheduler');
    expect(page.sent()).toEqual({ logging: { clusterLogging: [] } });
    fireEvent.click(screen.getByRole('radio', { name: 'Use emulator default' }));
    expect(page.sent()).toEqual({});
  });

  it('starts an edit from the enabled types and compares sets', async () => {
    const page = mount(
      edit({
        logging: {
          clusterLogging: [
            { types: ['api', 'audit'], enabled: true },
            { types: ['authenticator', 'controllerManager', 'scheduler'], enabled: false },
          ],
        },
      }),
    );
    await detailsRead();
    expect(TYPES.filter((type) => box(type).checked)).toEqual(['api', 'audit']);
    toggle('api');
    expect(page.sent()).toEqual({ logging: { clusterLogging: [{ types: ['audit'], enabled: true }] } });
    toggle('api');
    expect(page.sent()).toEqual({});
    toggle('api');
    toggle('audit');
    expect(page.sent()).toEqual({ logging: { clusterLogging: [] } });
  });
});

describe('access', () => {
  it('offers creator access in the API modes only and keeps an explicit false', async () => {
    const page = mount();
    await detailsRead();
    expect(await offers(MODE)).toEqual([
      ['Use emulator default', UNSET],
      ['CONFIG_MAP', 'Sends CONFIG_MAP for authentication mode.'],
      ['API_AND_CONFIG_MAP', 'Sends API_AND_CONFIG_MAP for authentication mode.'],
      ['API', 'Sends API for authentication mode.'],
    ]);
    expect(findField(CREATOR)).toBeUndefined();
    await choose(MODE, 'CONFIG_MAP');
    expect(findField(CREATOR)).toBeUndefined();
    expect(page.sent()).toEqual({ accessConfig: { authenticationMode: 'CONFIG_MAP' } });

    await choose(MODE, 'API_AND_CONFIG_MAP');
    expect(page.sent()).toEqual({ accessConfig: { authenticationMode: 'API_AND_CONFIG_MAP' } });
    expect(await offers(CREATOR)).toEqual([
      ['Use emulator default', UNSET],
      ['On', 'Sends true for creator administrator access.'],
      ['Off', 'Sends false for creator administrator access.'],
    ]);
    await choose(CREATOR, 'false');
    await choose(MODE, 'API');
    const off = { bootstrapClusterCreatorAdminPermissions: false };
    expect(page.sent()).toEqual({ accessConfig: { authenticationMode: 'API', ...off } });
    await choose(MODE, 'CONFIG_MAP');
    expect(page.sent()).toEqual({ accessConfig: { authenticationMode: 'CONFIG_MAP' } });
    await choose(MODE, '');
    expect(page.sent()).toEqual({});
    await choose(MODE, 'API_AND_CONFIG_MAP');
    expect(page.sent()).toEqual({ accessConfig: { authenticationMode: 'API_AND_CONFIG_MAP', ...off } });
    expect(page.confirmed()).toEqual([]);
  });

  it('moves an edit forward only, directly to API too, and asks for confirmation', async () => {
    const page = mount(edit({ accessConfig: { authenticationMode: 'CONFIG_MAP' } }));
    await detailsRead();
    expect((await offers(MODE)).map(([label]) => label)).toEqual(['CONFIG_MAP', 'API_AND_CONFIG_MAP', 'API']);
    expect(screen.getByText('You cannot return to the earlier authentication mode.')).toBeInTheDocument();
    await choose(MODE, 'API');
    expect(findField(CREATOR)).toBeUndefined();
    expect(page.sent()).toEqual({ accessConfig: { authenticationMode: 'API' } });
    expect(page.confirmed()).toEqual([{ kind: 'authentication', from: 'CONFIG_MAP', to: 'API' }]);
    await choose(MODE, 'CONFIG_MAP');
    expect(page.sent()).toEqual({});
    expect(page.confirmed()).toEqual([]);
  });

  it('offers a cluster in the middle mode only what follows', async () => {
    mount(edit({ accessConfig: { authenticationMode: 'API_AND_CONFIG_MAP' } }));
    await detailsRead();
    expect((await offers(MODE)).map(([label]) => label)).toEqual(['API_AND_CONFIG_MAP', 'API']);
  });
});

describe('isolated changes', () => {
  const STORED = edit({
    upgradePolicy: { supportType: 'STANDARD' },
    zonalShiftConfig: { enabled: true },
    controlPlaneScalingConfig: { tier: 'standard' },
    deletionProtection: true,
  });

  it.each([
    [SUPPORT, 'EXTENDED', 'STANDARD', { upgradePolicy: { supportType: 'EXTENDED' } }],
    [ZONAL, 'false', 'true', { zonalShiftConfig: { enabled: false } }],
    [TIER, 'tier-xl', 'standard', { controlPlaneScalingConfig: { tier: 'tier-xl' } }],
    [PROTECTION, 'false', 'true', { deletionProtection: false }],
  ])('sends %s alone and nothing once it is back', async (label, value, start, fragment) => {
    const page = mount(STORED);
    await detailsRead();
    await choose(label, value);
    expect(page.sent()).toEqual(fragment);
    expect(changed()).toBe('true');
    await choose(label, start);
    expect(page.sent()).toEqual({});
    expect(changed()).toBe('false');
  });

  it('sends an explicit false on create, says what protection does and describes both switches', async () => {
    const page = mount();
    await detailsRead();
    expect(screen.getByText('Turn off deletion protection before deleting this cluster.')).toBeInTheDocument();
    for (const [label, setting] of [
      [ZONAL, 'zonal shift'],
      [PROTECTION, 'deletion protection'],
    ] as const) {
      expect(await offers(label)).toEqual([
        ['Use emulator default', UNSET],
        ['On', `Sends true for ${setting}.`],
        ['Off', `Sends false for ${setting}.`],
      ]);
      await choose(label, 'false');
    }
    expect(page.sent()).toEqual({ zonalShiftConfig: { enabled: false }, deletionProtection: false });
  });

  it('keeps a setting the cluster was returned without until one is chosen', async () => {
    const page = mount(edit({ deletionProtection: false }));
    await detailsRead();
    expect((await offers(ZONAL))[0]).toEqual(['Keep current setting', UNSET]);
    expect((await offers(PROTECTION)).map(([label]) => label)).toEqual(['On', 'Off']);
    await choose(ZONAL, 'false');
    expect(page.sent()).toEqual({ zonalShiftConfig: { enabled: false } });
  });
});

describe('remote networks', () => {
  const cidr = (name: string) => screen.getByRole('textbox', { name });
  const enter = (name: string, value: string) => fireEvent.change(cidr(name), { target: { value } });

  it('sends both current lists on a nested change, then two empty lists', async () => {
    const page = mount(
      edit({
        remoteNetworkConfig: {
          remoteNodeNetworks: [{ cidrs: ['10.80.0.0/16', '10.82.0.0/16'] }, { cidrs: ['10.84.0.0/16'] }],
          remotePodNetworks: [{ cidrs: ['10.81.0.0/16'] }],
        },
      }),
    );
    await detailsRead();
    expect(page.sent()).toEqual({});

    enter('CIDR block 2 of node network 1', '10.90.0.0/16');
    const nodes = [{ cidrs: ['10.80.0.0/16', '10.90.0.0/16'] }, { cidrs: ['10.84.0.0/16'] }];
    expect(page.sent()).toEqual({
      remoteNetworkConfig: { remoteNodeNetworks: nodes, remotePodNetworks: [{ cidrs: ['10.81.0.0/16'] }] },
    });
    enter('CIDR block 2 of node network 1', '10.82.0.0/16');
    expect(page.sent()).toEqual({});

    enter('CIDR block 1 of pod network 1', '10.91.0.0/16');
    press('Remove CIDR block 1 of node network 1');
    expect(page.sent()).toEqual({
      remoteNetworkConfig: {
        remoteNodeNetworks: [{ cidrs: ['10.82.0.0/16'] }, { cidrs: ['10.84.0.0/16'] }],
        remotePodNetworks: [{ cidrs: ['10.91.0.0/16'] }],
      },
    });

    press('Remove node network 1');
    press('Remove node network 1');
    press('Remove pod network 1');
    expect(screen.getByRole('button', { name: 'Add pod network' })).toHaveFocus();
    expect(page.sent()).toEqual({ remoteNetworkConfig: { remoteNodeNetworks: [], remotePodNetworks: [] } });
  });

  it('adds networks on create, focuses each new row and asks for its CIDR block', async () => {
    const page = mount();
    await detailsRead();
    press('Add pod network');
    expect(cidr('CIDR block 1 of pod network 1')).toHaveFocus();
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Remote pod network 1' })).getByRole('button', {
        name: 'Add CIDR block',
      }),
    );
    expect(cidr('CIDR block 2 of pod network 1')).toHaveFocus();
    enter('CIDR block 1 of pod network 1', ' 10.81.0.0/16 ');
    page.refused();
    expect(screen.getAllByText('Enter CIDR block.')).toHaveLength(1);
    enter('CIDR block 2 of pod network 1', '10.83.0.0/16');
    expect(page.sent()).toEqual({
      remoteNetworkConfig: {
        remoteNodeNetworks: [],
        remotePodNetworks: [{ cidrs: ['10.81.0.0/16', '10.83.0.0/16'] }],
      },
    });
    press('Remove pod network 1');
    expect(page.sent()).toEqual({});
  });
});

it('locks every field while the page saves', async () => {
  mount(
    edit({
      logging: { clusterLogging: [] },
      remoteNetworkConfig: { remoteNodeNetworks: [{ cidrs: ['10.80.0.0/16'] }] },
    }),
  );
  await detailsRead();
  press('Hold');
  for (const label of [SUPPORT, TIER, MODE, ZONAL, PROTECTION]) expect(select(label).isDisabled()).toBe(true);
  for (const box of screen.getAllByRole('checkbox')) expect(box).toBeDisabled();
  expect(screen.getByRole('textbox', { name: 'CIDR block 1 of node network 1' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Add node network' })).toBeDisabled();
});
