import { IAMClient, type ListRolesCommandInput, type ListRolesCommandOutput } from '@aws-sdk/client-iam';
import createWrapper, { type ElementWrapper } from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import type { EditorSubject, FieldErrors, SectionModel, SectionProps } from '../contracts';
import type { ClusterRecord } from '../requests/clusters';
import { computeModel } from './compute-model';
import { ComputeSection } from './compute-section';
import { controlPlaneModel } from './control-plane-model';
import { ControlPlaneSection } from './control-plane-section';

const ENGINE = 'http://127.0.0.1:9951';
const CONNECTION: AreaConnection = { result: undefined, engineOrigin: ENGINE };
const PAIR = 'Supply both node pools and a node role, or neither.';
const LOCKED = 'Turn off Auto Mode before changing an existing node role. Save that change first.';

const roleArn = (name: string) => `arn:aws:iam::000000000000:role/${name}`;

const listRoles = vi.fn<(input: ListRolesCommandInput) => Promise<Partial<ListRolesCommandOutput>>>();

function rolePage(names: readonly string[], marker?: string): Partial<ListRolesCommandOutput> {
  return {
    Roles: names.map((name) => ({
      RoleName: name,
      Arn: roleArn(name),
      Path: '/',
      Description: `${name} description`,
      RoleId: name,
      CreateDate: new Date(0),
      // Trusts nothing EKS or EC2 names: every role is offered.
      AssumeRolePolicyDocument: '{}',
    })),
    ...(marker === undefined ? {} : { IsTruncated: true, Marker: marker }),
  };
}

beforeEach(() => {
  listRoles.mockReset().mockResolvedValue(rolePage(['node-a', 'node-b']));
  vi.spyOn(
    IAMClient.prototype as unknown as { send: (command: { input: ListRolesCommandInput }) => Promise<unknown> },
    'send',
  ).mockImplementation(({ input }) => listRoles(input));
});

afterEach(() => {
  vi.restoreAllMocks();
});

const PAGE = createWrapper(document.body);

function found<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`no ${what}`);
  return value;
}

/** Mount a section as the editor does: the page holds the draft and shows the errors after a submission. */
function mount<Draft, Field extends string>(
  Section: (props: SectionProps<Draft, Field>) => React.ReactNode,
  model: SectionModel<Draft, Field>,
  subject: EditorSubject,
) {
  let draft = model.initial(subject);
  const start = draft;
  function Editor() {
    const [current, setCurrent] = useState(draft);
    const [submitted, setSubmitted] = useState(false);
    draft = current;
    return (
      <>
        <Section
          connection={CONNECTION}
          subject={subject}
          draft={current}
          onChange={setCurrent}
          errors={submitted ? model.errors(subject, current) : {}}
          disabled={false}
        />
        <button onClick={() => setSubmitted(true)}>Submit</button>
      </>
    );
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Editor />
    </QueryClientProvider>,
  );
  return {
    sent: () => (subject.mode === 'create' ? model.createFragment(draft) : model.updateFragment(start, draft)),
    changed: () => model.isChanged(start, draft),
    errors: (): FieldErrors<Field> => model.errors(subject, draft),
  };
}

const CREATE: EditorSubject = { mode: 'create' };
const editing = (settings: Partial<ClusterRecord>): EditorSubject => ({
  mode: 'edit',
  cluster: { name: 'orders', ...settings },
});
const mountCompute = (subject: EditorSubject) => mount(ComputeSection, computeModel, subject);
const mountControlPlane = (subject: EditorSubject) => mount(ControlPlaneSection, controlPlaneModel, subject);

function switches(compute?: boolean, loadBalancing?: boolean, blockStorage?: boolean): Partial<ClusterRecord> {
  return {
    ...(compute !== undefined && { computeConfig: { enabled: compute } }),
    ...(loadBalancing !== undefined && {
      kubernetesNetworkConfig: { elasticLoadBalancing: { enabled: loadBalancing } },
    }),
    ...(blockStorage !== undefined && { storageConfig: { blockStorage: { enabled: blockStorage } } }),
  };
}

const allSwitches = (enabled: boolean) => ({
  computeConfig: { enabled },
  kubernetesNetworkConfig: { elasticLoadBalancing: { enabled } },
  storageConfig: { blockStorage: { enabled } },
});

const withPair = (enabled: boolean, nodePools: string[] = ['system']): Partial<ClusterRecord> => ({
  ...allSwitches(enabled),
  computeConfig: { enabled, nodePools, nodeRoleArn: roleArn('node-a') },
});

function field(label: string) {
  return found(
    PAGE.findAllFormFields().find((each) => each.findLabel()?.getElement().textContent === label),
    `field ${label}`,
  );
}

const radio = (label: string) => found(field(label).findControl()?.findRadioGroup(), `radio group ${label}`);
const pick = (label: string, value: string) =>
  fireEvent.click(found(radio(label).findInputByValue(value), `choice ${value}`).getElement());
const picked = (label: string) =>
  radio(label)
    .findButtons()
    .find((button) => button.findNativeInput().getElement().checked)
    ?.findNativeInput()
    .getElement().value;
/** Each choice's name and description. Cloudscape's label holds both. */
const choiceTexts = (label: string) =>
  radio(label)
    .findButtons()
    .map((button) => {
      const description = button.findDescription()?.getElement().textContent ?? '';
      return [button.findLabel().getElement().textContent.replace(description, ''), description];
    });

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const submit = () => press('Submit');
const type = (label: string, text: string) =>
  found(field(label).findControl()?.findInput(), `input ${label}`).setInputValue(text);

const rowsOf = (label: string) => found(field(label).findControl()?.findAttributeEditor(), `rows ${label}`);
const cell = (label: string, row: number, column: number) =>
  found(rowsOf(label).findRow(row)?.findField(column), `cell ${String(row)}, ${String(column)}`);
const typeCell = (label: string, row: number, column: number, text: string) =>
  found(cell(label, row, column).findControl()?.findInput(), 'cell input').setInputValue(text);
const errorOf = (part: { findError: () => ElementWrapper | null }) => part.findError()?.getElement().textContent;

const roleSelect = (label = 'Node role') => found(field(label).findControl()?.findSelect(), 'role select');
const roleMenu = (label?: string) => roleSelect(label).findDropdown();
const openRoles = (label?: string) => roleSelect(label).openDropdown();

async function chooseRole(name: string, label?: string) {
  openRoles(label);
  await waitFor(() => expect(roleMenu(label).findOptionByValue(roleArn(name))).not.toBeNull());
  roleSelect(label).selectOptionByValue(roleArn(name));
}

const NEW_POOLS = 'Node pools - optional';
const NEW_ROLE = 'Node role - optional';
const CRDS = 'Managed Gateway API definitions';

describe('Auto Mode', () => {
  it('starts unset on a new cluster and sends the three switches together once chosen', () => {
    const { sent, changed } = mountCompute(CREATE);
    expect(choiceTexts('Auto Mode')).toEqual([
      ['Use emulator default', 'Leave this setting out of the request.'],
      ['On', 'Sends true for compute, load balancing and block storage.'],
      ['Off', 'Sends false for compute, load balancing and block storage.'],
    ]);
    expect(picked('Auto Mode')).toBe('');
    expect(sent()).toEqual({});

    pick('Auto Mode', 'on');
    expect(sent()).toEqual(allSwitches(true));
    pick('Auto Mode', 'off');
    expect(sent()).toEqual(allSwitches(false));
    pick('Auto Mode', '');
    expect(sent()).toEqual({});
    expect(changed()).toBe(false);
  });

  it.each([
    ['no switch', switches()],
    ['one missing switch', switches(true, true)],
    ['only the load balancing switch', switches(undefined, false)],
    ['mixed switches', switches(true, false, true)],
  ])('keeps a cluster with %s as it is until On or Off is chosen', (_, settings) => {
    const { sent, changed } = mountCompute(editing(settings));
    expect(choiceTexts('Auto Mode')[0]).toEqual(['Keep current settings', 'Sends no Auto Mode switches.']);
    expect(picked('Auto Mode')).toBe('');
    expect(sent()).toEqual({});

    pick('Auto Mode', 'on');
    expect(sent()).toEqual(allSwitches(true));
    pick('Auto Mode', 'off');
    expect(sent()).toEqual(allSwitches(false));
    pick('Auto Mode', '');
    expect(sent()).toEqual({});
    expect(changed()).toBe(false);
  });

  it.each([
    [true, 'on', 'off'],
    [false, 'off', 'on'],
  ])('starts from three switches that are all %s and sends none when restored', (enabled, start, other) => {
    const { sent, changed } = mountCompute(editing(allSwitches(enabled)));
    expect(choiceTexts('Auto Mode').map(([label]) => label)).toEqual(['On', 'Off']);
    expect(picked('Auto Mode')).toBe(start);
    expect(sent()).toEqual({});

    pick('Auto Mode', other);
    expect(sent()).toEqual(allSwitches(!enabled));
    pick('Auto Mode', start);
    expect(sent()).toEqual({});
    expect(changed()).toBe(false);
  });
});

describe('node pools and node role', () => {
  it('asks for the missing half of the pair, then sends every pool and any role', async () => {
    const { sent, errors } = mountCompute(CREATE);
    await chooseRole('node-b', NEW_ROLE);
    submit();
    expect(errorOf(field(NEW_POOLS))).toBe(PAIR);

    press('Add node pool');
    expect(errorOf(cell(NEW_POOLS, 1, 1))).toBe('Enter node pool name.');
    typeCell(NEW_POOLS, 1, 1, 'gpu');
    press('Add node pool');
    typeCell(NEW_POOLS, 2, 1, 'my pool');
    expect(errors()).toEqual({});
    expect(sent()).toEqual({ computeConfig: { nodePools: ['gpu', 'my pool'], nodeRoleArn: roleArn('node-b') } });

    openRoles(NEW_ROLE);
    roleSelect(NEW_ROLE).selectOptionByValue('');
    expect(errorOf(field(NEW_ROLE))).toBe(PAIR);
    press('Remove node pool 1');
    press('Remove node pool 1');
    expect(errors()).toEqual({});
    expect(sent()).toEqual({});
  });

  it('takes a first pair while Auto Mode is on', async () => {
    const { sent, errors } = mountCompute(
      editing({ ...allSwitches(true), computeConfig: { enabled: true, nodePools: [] } }),
    );
    press('Add node pool');
    typeCell('Node pools', 1, 1, 'system');
    await chooseRole('node-a');
    expect(errors()).toEqual({});
    expect(sent()).toEqual({ computeConfig: { nodePools: ['system'], nodeRoleArn: roleArn('node-a') } });
  });

  it('locks a stored role until the cluster itself has Auto Mode off, and keeps the pair when turning off', () => {
    const { sent } = mountCompute(editing(withPair(true)));
    expect(roleSelect().findTrigger().getElement()).toBeDisabled();
    expect(roleSelect().getElement()).toHaveTextContent('node-a');
    expect(field('Node role').findConstraint()?.getElement()).toHaveTextContent(LOCKED);

    pick('Auto Mode', 'off');
    expect(roleSelect().findTrigger().getElement()).toBeDisabled();
    expect(sent()).toEqual(allSwitches(false));
  });

  it('changes a stored role alone while Auto Mode is off, and offers no way to remove it', async () => {
    const { sent } = mountCompute(editing(withPair(false)));
    expect(field('Node role').findConstraint()).toBeNull();
    await chooseRole('node-b');
    expect(sent()).toEqual({ computeConfig: { nodeRoleArn: roleArn('node-b') } });

    openRoles();
    await waitFor(() => expect(roleMenu().findOptions()).toHaveLength(2));
    expect(roleMenu().findOptionByValue('')).toBeNull();
    roleSelect().selectOptionByValue(roleArn('node-a'));
    expect(sent()).toEqual({});
  });

  it('changes pools alone and keeps the last one', () => {
    const { sent, changed } = mountCompute(editing(withPair(true, ['system', 'general-purpose'])));
    press('Remove node pool 1');
    expect(sent()).toEqual({ computeConfig: { nodePools: ['general-purpose'] } });
    expect(screen.queryByRole('button', { name: /^Remove node pool/ })).not.toBeInTheDocument();
    expect(screen.getByText('Keep at least one node pool.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add node pool' })).toHaveFocus();

    typeCell('Node pools', 1, 1, 'system');
    press('Add node pool');
    typeCell('Node pools', 2, 1, 'general-purpose');
    expect(sent()).toEqual({});
    expect(changed()).toBe(false);
  });
});

describe('Gateway API', () => {
  it.each([
    ['on', withPair(true)],
    ['off', withPair(false)],
    ['unset', {}],
  ])('sends the managed definitions alone with Auto Mode %s', (_, settings) => {
    const { sent } = mountCompute(editing(settings));
    pick(CRDS, 'true');
    expect(sent()).toEqual({
      kubernetesNetworkConfig: { elasticLoadBalancing: { gatewayApi: { crds: { managed: true } } } },
    });
    pick(CRDS, '');
    expect(sent()).toEqual({});
  });

  it('sends an explicit false on a new cluster and starts an edit from the returned value', () => {
    const created = mountCompute(CREATE);
    expect(choiceTexts(CRDS)).toEqual([
      ['Use emulator default', 'Leave this setting out of the request.'],
      ['On', 'Sends true for managed Gateway API definitions.'],
      ['Off', 'Sends false for managed Gateway API definitions.'],
    ]);
    pick(CRDS, 'false');
    expect(created.sent()).toEqual({
      kubernetesNetworkConfig: { elasticLoadBalancing: { gatewayApi: { crds: { managed: false } } } },
    });

    const stored = editing({
      kubernetesNetworkConfig: { elasticLoadBalancing: { enabled: false, gatewayApi: { crds: { managed: true } } } },
    });
    expect(computeModel.initial(stored).managedCrds).toBe('true');
  });

  it('keeps every leaf of a combined change', async () => {
    const { sent } = mountCompute(editing(withPair(false)));
    pick('Auto Mode', 'on');
    pick(CRDS, 'true');
    press('Add node pool');
    typeCell('Node pools', 2, 1, 'gpu');
    await chooseRole('node-b');
    expect(sent()).toEqual({
      computeConfig: { enabled: true, nodePools: ['system', 'gpu'], nodeRoleArn: roleArn('node-b') },
      kubernetesNetworkConfig: { elasticLoadBalancing: { enabled: true, gatewayApi: { crds: { managed: true } } } },
      storageConfig: { blockStorage: { enabled: true } },
    });
  });
});

const COMPONENTS: Partial<ClusterRecord> = {
  kubeApiServerConfig: { eventTtl: '60m', serviceNodePortRange: { minPort: 30000, maxPort: 32767 } },
  kubeSchedulerConfig: {
    nodeResourcesFit: {
      scoringStrategy: {
        type: 'LeastAllocated',
        resources: [
          { name: 'cpu', weight: 1 },
          { name: 'memory', weight: 1 },
        ],
      },
    },
  },
  kubeControllerManagerConfig: {
    podGcControllerConfig: { terminatedPodGcThreshold: 12500 },
    horizontalPodAutoscalerControllerConfig: { horizontalPodAutoscalerSyncPeriod: '15s' },
  },
};

const TTL = 'Event TTL';
const MIN = 'Minimum node port';
const MAX = 'Maximum node port';
const SCORING = 'Scoring type';
const RESOURCES = 'Scoring resources';
const THRESHOLD = 'Terminated pod threshold';
const PERIOD = 'Autoscaler sync period';

const scoring = (strategy: object) => ({ kubeSchedulerConfig: { nodeResourcesFit: { scoringStrategy: strategy } } });

describe('API server', () => {
  it('sends the event TTL alone, whatever duration it holds', () => {
    const { sent, errors } = mountControlPlane(editing(COMPONENTS));
    for (const eventTtl of ['0', '90m', '600s']) {
      type(TTL, eventTtl);
      expect(sent()).toEqual({ kubeApiServerConfig: { eventTtl } });
      expect(errors()).toEqual({});
    }
    type(TTL, '');
    submit();
    expect(errorOf(field(TTL))).toBe('Enter event TTL.');
  });

  it('sends both ports when one changes, and keeps zero', () => {
    const { sent, errors } = mountControlPlane(editing(COMPONENTS));
    type(MIN, '20000');
    expect(sent()).toEqual({ kubeApiServerConfig: { serviceNodePortRange: { minPort: 20000, maxPort: 32767 } } });
    type(MIN, '30000');
    type(MAX, '0');
    expect(sent()).toEqual({ kubeApiServerConfig: { serviceNodePortRange: { minPort: 30000, maxPort: 0 } } });
    expect(errors()).toEqual({});
  });

  it('asks for the other port and refuses a fraction', () => {
    const { sent, errors } = mountControlPlane(CREATE);
    expect(sent()).toEqual({});
    type(`${MIN} - optional`, '20000');
    submit();
    expect(errorOf(field(`${MAX} - optional`))).toBe('Enter maximum node port.');
    type(`${MAX} - optional`, '22000.5');
    expect(errorOf(field(`${MAX} - optional`))).toBe('Enter a whole number.');
    type(`${MAX} - optional`, '22000');
    expect(errors()).toEqual({});
    expect(sent()).toEqual({ kubeApiServerConfig: { serviceNodePortRange: { minPort: 20000, maxPort: 22000 } } });
  });
});

describe('scheduler', () => {
  it.each([
    ['LeastAllocated', 'MostAllocated'],
    ['MostAllocated', 'LeastAllocated'],
  ] as const)('sends the scoring type alone, from %s', (start, other) => {
    const { sent } = mountControlPlane(
      editing({ kubeSchedulerConfig: { nodeResourcesFit: { scoringStrategy: { type: start } } } }),
    );
    expect(choiceTexts(SCORING)).toEqual([
      ['LeastAllocated', 'Sends LeastAllocated for the scoring type.'],
      ['MostAllocated', 'Sends MostAllocated for the scoring type.'],
    ]);
    expect(picked(SCORING)).toBe(start);
    pick(SCORING, other);
    expect(sent()).toEqual(scoring({ type: other }));
  });

  it('offers the default on a new cluster and sends either type', () => {
    const { sent } = mountControlPlane(CREATE);
    expect(choiceTexts(SCORING)[0]).toEqual(['Use emulator default', 'Leave this setting out of the request.']);
    pick(SCORING, 'LeastAllocated');
    expect(sent()).toEqual(scoring({ type: 'LeastAllocated' }));
    pick(SCORING, 'MostAllocated');
    expect(sent()).toEqual(scoring({ type: 'MostAllocated' }));
  });

  it('replaces the resource list alone, with repeated names and weights up to 100', () => {
    const { sent, errors } = mountControlPlane(editing(COMPONENTS));
    typeCell(RESOURCES, 1, 2, '100');
    press('Add resource');
    expect(cell(RESOURCES, 3, 1).findControl()?.findInput()?.findNativeInput().getElement()).toHaveFocus();
    typeCell(RESOURCES, 3, 1, 'example.com/gpu');
    typeCell(RESOURCES, 3, 2, '5');
    press('Add resource');
    typeCell(RESOURCES, 4, 1, 'example.com/gpu');
    typeCell(RESOURCES, 4, 2, '7');
    expect(errors()).toEqual({});
    expect(sent()).toEqual(
      scoring({
        resources: [
          { name: 'cpu', weight: 100 },
          { name: 'memory', weight: 1 },
          { name: 'example.com/gpu', weight: 5 },
          { name: 'example.com/gpu', weight: 7 },
        ],
      }),
    );
  });

  it('refuses a weight above 100, a fraction and a blank row', () => {
    mountControlPlane(editing(COMPONENTS));
    typeCell(RESOURCES, 1, 2, '101');
    typeCell(RESOURCES, 2, 2, '1.5');
    press('Add resource');
    submit();
    expect(errorOf(cell(RESOURCES, 1, 2))).toBe('Weight must be at most 100.');
    expect(errorOf(cell(RESOURCES, 2, 2))).toBe('Enter a whole number.');
    expect(errorOf(cell(RESOURCES, 3, 1))).toBe('Enter resource name.');
    expect(errorOf(cell(RESOURCES, 3, 2))).toBe('Enter weight.');
  });

  it('sends an emptied list as an empty list', () => {
    const { sent, errors } = mountControlPlane(editing(COMPONENTS));
    press('Remove resource 2');
    press('Remove resource 1');
    expect(screen.getByText('Sends an empty list.')).toBeInTheDocument();
    expect(sent()).toEqual(scoring({ resources: [] }));
    expect(errors()).toEqual({});
  });
});

describe('controller manager', () => {
  it('changes the threshold and the autoscaler period independently, with no recommended range', () => {
    const { sent, errors } = mountControlPlane(editing(COMPONENTS));
    type(THRESHOLD, '0');
    expect(sent()).toEqual({
      kubeControllerManagerConfig: { podGcControllerConfig: { terminatedPodGcThreshold: 0 } },
    });
    type(THRESHOLD, '12500');
    type(PERIOD, '5s');
    expect(sent()).toEqual({
      kubeControllerManagerConfig: {
        horizontalPodAutoscalerControllerConfig: { horizontalPodAutoscalerSyncPeriod: '5s' },
      },
    });
    type(THRESHOLD, '99999');
    expect(errors()).toEqual({});
    expect(sent()).toEqual({
      kubeControllerManagerConfig: {
        podGcControllerConfig: { terminatedPodGcThreshold: 99999 },
        horizontalPodAutoscalerControllerConfig: { horizontalPodAutoscalerSyncPeriod: '5s' },
      },
    });
    type(THRESHOLD, '1.5');
    submit();
    expect(errorOf(field(THRESHOLD))).toBe('Enter a whole number.');
  });

  it('yields no patch once every field is restored', () => {
    const { sent, changed } = mountControlPlane(editing(COMPONENTS));
    const texts: [string, string, string][] = [
      [TTL, '5m', '60m'],
      [MIN, '1', '30000'],
      [MAX, '2', '32767'],
      [THRESHOLD, '3', '12500'],
      [PERIOD, '4s', '15s'],
    ];
    for (const [label, other] of texts) type(label, other);
    pick(SCORING, 'MostAllocated');
    typeCell(RESOURCES, 1, 1, 'disk');
    expect(Object.keys(sent())).toHaveLength(3);
    expect(changed()).toBe(true);

    for (const [label, , start] of texts) type(label, start);
    pick(SCORING, 'LeastAllocated');
    typeCell(RESOURCES, 1, 1, 'cpu');
    expect(sent()).toEqual({});
    expect(changed()).toBe(false);
  });
});

describe('the node role list', () => {
  it('shows loading, then each role with its ARN, path and description, and reads further pages by their marker', async () => {
    let answer!: (page: Partial<ListRolesCommandOutput>) => void;
    listRoles.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    listRoles.mockResolvedValueOnce(rolePage(['node-c']));
    mountCompute(CREATE);
    openRoles(NEW_ROLE);
    await waitFor(() => expect(roleMenu(NEW_ROLE).getElement()).toHaveTextContent('Loading roles'));
    await act(async () => answer(rolePage(['node-a'], 'next')));

    await waitFor(() => expect(roleMenu(NEW_ROLE).findOptionByValue(roleArn('node-a'))).not.toBeNull());
    const option = found(roleMenu(NEW_ROLE).findOptionByValue(roleArn('node-a')), 'role');
    expect(option.findLabel().getElement()).toHaveTextContent('node-a');
    expect(option.findDescription()?.getElement()).toHaveTextContent(`${roleArn('node-a')} · / · node-a description`);
    const none = found(roleMenu(NEW_ROLE).findOptionByValue(''), 'fixed choice');
    expect(none.getElement()).toHaveTextContent('No node role');
    expect(none.getElement()).toHaveTextContent('Leave this setting out of the request.');

    press('Load more');
    await waitFor(() => expect(roleMenu(NEW_ROLE).findOptionByValue(roleArn('node-c'))).not.toBeNull());
    expect(listRoles.mock.calls.map(([{ Marker }]) => Marker)).toEqual([undefined, 'next']);
  });

  it('shows a failure apart from an empty list, and reads again on Retry', async () => {
    listRoles.mockRejectedValueOnce(
      new RequestError({ kind: 'access-denied', operation: 'ListRoles', message: 'no roles for you' }),
    );
    listRoles.mockResolvedValueOnce(rolePage([]));
    mountCompute(editing(switches()));
    openRoles();
    await waitFor(() => expect(roleMenu().getElement()).toHaveTextContent('The roles could not be loaded:'));
    expect(roleMenu().getElement()).toHaveTextContent('no roles for you');

    fireEvent.click(screen.getByText('Retry'));
    await waitFor(() => expect(roleMenu().getElement()).toHaveTextContent('No roles'));
    expect(roleMenu().getElement()).not.toHaveTextContent('could not be loaded');
  });

  it('narrows the roles by a typed name and says when none matches', async () => {
    mountCompute(editing(switches()));
    openRoles();
    await waitFor(() => expect(roleMenu().findOptionByValue(roleArn('node-b'))).not.toBeNull());
    const filter = found(roleSelect().findFilteringInput(), 'filter');
    filter.setInputValue('node-b');
    await waitFor(() => expect(roleMenu().findOptionByValue(roleArn('node-a'))).toBeNull());
    expect(roleMenu().findOptionByValue(roleArn('node-b'))).not.toBeNull();
    filter.setInputValue('absent');
    await waitFor(() => expect(roleMenu().getElement()).toHaveTextContent('No roles match'));
  });

  it('reads the roles again on each opening and keeps a stored role the list lacks', async () => {
    listRoles.mockResolvedValueOnce(rolePage(['node-b']));
    listRoles.mockResolvedValueOnce(rolePage(['node-b', 'made-elsewhere']));
    const { sent } = mountCompute(editing(withPair(false)));
    openRoles();
    await waitFor(() => expect(roleSelect().getElement()).toHaveTextContent("Not in the emulator's list"));
    expect(roleSelect().findTrigger().getElement()).toHaveTextContent('node-a');
    expect(roleMenu().findOptionByValue(roleArn('made-elsewhere'))).toBeNull();
    expect(sent()).toEqual({});

    roleSelect().closeDropdown();
    openRoles();
    await waitFor(() => expect(roleMenu().findOptionByValue(roleArn('made-elsewhere'))).not.toBeNull());
    expect(listRoles).toHaveBeenCalledTimes(2);
  });
});
