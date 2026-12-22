import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import type { TokenPage } from '../../../components/use-token-listing';
import * as groupChoices from '../../../components/security-group-choices';
import * as subnetChoices from '../../../lib/ec2-network-choices';
import * as choices from '../definition-choices';
import type { Service } from '../service-api';
import * as api from '../service-change-api';
import { UpdateServiceDialog } from './update-service-dialog';

// The dialog sends `UpdateService` itself; the call of `service-change-api.ts` and the page of revision choices are
// answered by the case.

vi.mock('../service-change-api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../service-change-api')>();
  return { ...real, updateService: vi.fn() };
});

const readRevisions = vi.fn<() => Promise<TokenPage<choices.RevisionChoice>>>();
const readGroupList = vi.fn(async (vpc: string | undefined): Promise<TokenPage<groupChoices.SecurityGroupChoice>> => ({
  items: groupList.filter((group) => group.vpcId === vpc),
}));

vi.mock('../definition-choices', async (importOriginal) => {
  const real = await importOriginal<typeof import('../definition-choices')>();
  return {
    ...real,
    revisionChoices: vi.fn((endpoint: string | undefined, family: string | undefined) => ({
      ...real.revisionChoices(endpoint, family),
      read: readRevisions,
    })),
  };
});

vi.mock('../../../lib/ec2-network-choices', async (original) => ({
  ...(await original<typeof subnetChoices>()),
  listSubnetChoices: vi.fn(),
}));
vi.mock('../../../components/security-group-choices', async (original) => {
  const real = await original<typeof groupChoices>();
  return {
    ...real,
    readSecurityGroupsById: vi.fn(),
    securityGroupChoices: (endpoint: string | undefined, vpc: string | undefined) => ({
      ...real.securityGroupChoices(endpoint, vpc),
      read: () => readGroupList(vpc),
    }),
  };
});

const subnetList = [
  { id: 'subnet-a', vpcId: 'vpc-a' },
  { id: 'subnet-b', vpcId: 'vpc-b' },
];
const groupList = [
  { id: 'sg-a', vpcId: 'vpc-a' },
  { id: 'sg-b', vpcId: 'vpc-b' },
];
const existingNetwork = { subnets: ['subnet-a'], securityGroups: ['sg-a'], assignPublicIp: 'ENABLED' };

const ENGINE = 'http://127.0.0.1:8320';

function service(changes: Partial<Service> = {}): Service {
  return {
    name: 'api',
    status: 'ACTIVE',
    desired: 2,
    running: 2,
    definition: { family: 'web', revision: 3 },
    deployments: [],
    events: [],
    ...changes,
  };
}

const revision = (number: number): choices.RevisionChoice => ({
  value: `web:${String(number)}`,
  family: 'web',
  revision: number,
});

let onUpdated: ReturnType<typeof vi.fn<(name: string) => void>>;

/** The dialog inside an area's root, opened for `given` by an opener that closes it only on "Cancel". */
function InArea({ given }: { given: Service | undefined }) {
  const root = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(true);
  return (
    <div ref={root}>
      <AreaRootContext value={root}>
        <UpdateServiceDialog
          service={shown ? given : undefined}
          cluster="dev"
          connection={{ result: undefined, engineOrigin: ENGINE }}
          onUpdated={onUpdated}
          onDismiss={() => {
            setShown(false);
          }}
        />
      </AreaRootContext>
    </div>
  );
}

function open(given: Service | null = service()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = (shown: Service | undefined) => (
    <QueryClientProvider client={client}>
      <InArea given={shown} />
    </QueryClientProvider>
  );
  const view = render(tree(given ?? undefined));
  return {
    reread: (shown: Service) => {
      view.rerender(tree(shown));
    },
  };
}

const PAGE = createWrapper(document.body);
const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

function field(label: string) {
  const found = PAGE.findAllFormFields().find((each) => text(each.findLabel()?.getElement()) === label);
  if (found === undefined) {
    throw new Error(`no field ${label}`);
  }
  return found;
}

function revisionSelect() {
  const select = createWrapper(field('Revision').getElement()).findSelect();
  if (select === null) {
    throw new Error('no select');
  }
  return select;
}

function countInput(): HTMLInputElement {
  const input = field('Desired tasks').getElement().querySelector('input');
  if (input === null) {
    throw new Error('no input');
  }
  return input;
}

function update(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole('button', { name: 'Update' }));
}

beforeEach(() => {
  vi.clearAllMocks();
  onUpdated = vi.fn();
  vi.mocked(subnetChoices.listSubnetChoices).mockImplementation(async (_at, _token, _signal, vpc) => ({
    choices: subnetList.filter((subnet) => vpc === undefined || subnet.vpcId === vpc),
  }));
  vi.mocked(groupChoices.readSecurityGroupsById).mockResolvedValue([{ id: 'sg-a', vpcId: 'vpc-a' }]);
  readRevisions.mockResolvedValue({ items: [revision(5), revision(4)] });
});

describe('"Update service"', () => {
  it('open → "Desired tasks" with its constraint text, "Revision" with "Keep web:3" first then the active revisions, and "Force a new deployment"', async () => {
    open();
    const dialog = await screen.findByRole('dialog');
    expect(text(field('Desired tasks').findConstraint()?.getElement())).toBe('A whole number, 0 or more.');
    expect(countInput().value).toBe('2');
    expect(within(dialog).getByRole('checkbox', { name: 'Force a new deployment' })).not.toBeChecked();
    const select = revisionSelect();
    expect(text(select.findTrigger().getElement())).toBe('Keep web:3');
    select.openDropdown();
    await waitFor(() => {
      expect(select.findDropdown().findOptions()).toHaveLength(3);
    });
    expect(
      select
        .findDropdown()
        .findOptions()
        .map((option) => text(option.getElement())),
    ).toEqual(['Keep web:3', 'web:5', 'web:4']);
    expect(choices.revisionChoices).toHaveBeenCalledWith(ENGINE, 'web');
  });

  it('the service\'s revision is not among the active ones → "Keep web:3" is still the preset', async () => {
    readRevisions.mockResolvedValue({ items: [revision(5)] });
    open();
    await screen.findByRole('dialog');
    const select = revisionSelect();
    select.openDropdown();
    await waitFor(() => {
      expect(select.findDropdown().findOptions()).toHaveLength(2);
    });
    select.closeDropdown();
    expect(text(select.findTrigger().getElement())).toBe('Keep web:3');
    update(screen.getByRole('dialog'));
    await waitFor(() => {
      expect(api.updateService).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(api.updateService).mock.calls[0]?.slice(0, 4)).toEqual([
      ENGINE,
      'dev',
      'api',
      { desiredCount: 2 },
    ]);
  });

  it('"Update" answered → the dialog is no longer shown and its opener is told once that the service was updated', async () => {
    vi.mocked(api.updateService).mockResolvedValue(undefined);
    open();
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(countInput(), { target: { value: '3' } });
    const select = revisionSelect();
    select.openDropdown();
    await waitFor(() => {
      expect(select.findDropdown().findOptionByValue('web:5')).not.toBeNull();
    });
    select.selectOptionByValue('web:5');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Force a new deployment' }));
    update(dialog);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(onUpdated).toHaveBeenCalledTimes(1);
    expect(onUpdated).toHaveBeenCalledWith('api');
    expect(vi.mocked(api.updateService).mock.calls[0]?.slice(0, 4)).toEqual([
      ENGINE,
      'dev',
      'api',
      { desiredCount: 3, taskDefinition: 'web:5', forceNewDeployment: true },
    ]);
  });

  it('"Update" refused → the dialog stays open with "The emulator did not update the service." and the code and message, the values kept', async () => {
    vi.mocked(api.updateService).mockRejectedValue(
      new RequestError({
        kind: 'other',
        operation: 'UpdateService',
        code: 'InvalidParameterException',
        message: 'Task definition does not exist.',
      }),
    );
    open();
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(countInput(), { target: { value: '4' } });
    update(dialog);
    const alert = await within(dialog).findByRole('group', { name: /The emulator did not update the service/ });
    expect(alert).toHaveFocus();
    expect(text(alert)).toContain('The emulator did not update the service.');
    expect(text(alert)).toContain('UpdateService');
    expect(text(alert)).toContain('InvalidParameterException');
    expect(text(alert)).toContain('Task definition does not exist.');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(countInput().value).toBe('4');
    expect(onUpdated).not.toHaveBeenCalled();
  });

  it('the service is read as DRAINING while the dialog is open → "Update" still sends UpdateService', async () => {
    vi.mocked(api.updateService).mockResolvedValue(undefined);
    const { reread } = open();
    await screen.findByRole('dialog');
    // The opener hands the dialog the service as its page read it again.
    reread(service({ status: 'DRAINING' }));
    const dialog = await screen.findByRole('dialog');
    update(dialog);
    await waitFor(() => {
      expect(api.updateService).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(onUpdated).toHaveBeenCalledTimes(1);
    });
  });

  it('a count that fails its check → its message and nothing sent', async () => {
    open();
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(countInput(), { target: { value: '1.5' } });
    update(dialog);
    expect(await within(dialog).findByText('Enter a whole number, 0 or more.')).toBeInTheDocument();
    expect(api.updateService).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('the service\'s current revision is among the active ones → it keeps its label and is described "Sends web:3 again"; the others have no description', async () => {
    readRevisions.mockResolvedValue({ items: [revision(5), revision(3)] });
    open();
    await screen.findByRole('dialog');
    const select = revisionSelect();
    select.openDropdown();
    await waitFor(() => {
      expect(select.findDropdown().findOptions()).toHaveLength(3);
    });
    const options = select.findDropdown().findOptions();
    expect(options.map((option) => text(option.findLabel().getElement()))).toEqual(['Keep web:3', 'web:5', 'web:3']);
    expect(options.map((option) => text(option.findDescription()?.getElement()))).toEqual([
      '',
      '',
      'Sends web:3 again',
    ]);
  });

  it('the Revision field says what "Keep" sends: "Keep web:3 sends no task definition." before the listed revisions', async () => {
    open();
    await screen.findByRole('dialog');
    expect(text(field('Revision').findDescription()?.getElement())).toBe(
      'Keep web:3 sends no task definition. Below it, the active revisions of family web, newest first.',
    );
    expect(text(revisionSelect().findTrigger().getElement())).toBe('Keep web:3');
  });

  it('"Force a new deployment" is described by what it sends', async () => {
    open();
    const dialog = await screen.findByRole('dialog');
    const checkbox = within(dialog).getByRole('checkbox', { name: 'Force a new deployment' });
    expect(checkbox).toHaveAccessibleDescription(
      'Sends forceNewDeployment, so the service starts new tasks even when nothing else changes.',
    );
    expect(checkbox).not.toBeChecked();
  });

  it("the Revision select is named once, by its field's label", async () => {
    open();
    await screen.findByRole('dialog');
    const trigger = revisionSelect().findTrigger().getElement();
    expect(trigger).not.toHaveAttribute('aria-label');
    const names = (trigger.getAttribute('aria-labelledby') ?? '')
      .split(' ')
      .map((id) => text(document.getElementById(id)))
      .filter((name) => name === 'Revision');
    expect(names).toHaveLength(1);
  });

  it('Enter in a field → the dialog is submitted as "Update" does', async () => {
    vi.mocked(api.updateService).mockResolvedValue(undefined);
    open();
    await screen.findByRole('dialog');
    fireEvent.change(countInput(), { target: { value: '3' } });
    const form = countInput().form;
    expect(form).not.toBeNull();
    fireEvent.submit(form as HTMLFormElement);
    await waitFor(() => {
      expect(onUpdated).toHaveBeenCalledWith('api');
    });
    expect(vi.mocked(api.updateService).mock.calls[0]?.slice(0, 4)).toEqual([
      ENGINE,
      'dev',
      'api',
      { desiredCount: 3 },
    ]);
  });

  it('Enter with a count that fails its check, or again while an update is pending → its message, or nothing more sent', async () => {
    let answer: () => void = () => undefined;
    vi.mocked(api.updateService).mockImplementation(
      () =>
        new Promise<undefined>((resolve) => {
          answer = () => {
            resolve(undefined);
          };
        }),
    );
    open();
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(countInput(), { target: { value: '1.5' } });
    fireEvent.submit(countInput().form as HTMLFormElement);
    expect(await within(dialog).findByText('Enter a whole number, 0 or more.')).toBeInTheDocument();
    expect(api.updateService).not.toHaveBeenCalled();
    fireEvent.change(countInput(), { target: { value: '2' } });
    fireEvent.submit(countInput().form as HTMLFormElement);
    await waitFor(() => {
      expect(api.updateService).toHaveBeenCalledTimes(1);
    });
    fireEvent.submit(countInput().form as HTMLFormElement);
    expect(api.updateService).toHaveBeenCalledTimes(1);
    answer();
    await waitFor(() => {
      expect(onUpdated).toHaveBeenCalledTimes(1);
    });
  });
});

function networkPicker(label: string) {
  const picker = createWrapper(field(label).getElement()).findMultiselect();
  if (!picker) throw new Error(`Missing ${label} picker`);
  return picker;
}

function tokens(label: string) {
  return networkPicker(label)
    .findTokens()
    .map((token) => text(token.findLabel().getElement()));
}

async function replaceSubnet(id: string) {
  const picker = networkPicker('Subnets');
  await waitFor(() => expect(screen.queryByText('Reading the service’s network choices')).not.toBeInTheDocument());
  const remove = picker.findTokens()[0]?.findDismiss();
  if (!remove) throw new Error('Missing subnet removal control');
  remove.click();
  picker.openDropdown();
  await waitFor(() => expect(picker.findDropdown().findOptionByValue(id)).not.toBeNull());
  picker.selectOptionByValue(id);
  picker.closeDropdown();
}

it('starts the network fields from the service and restores starting groups on return to the starting VPC', async () => {
  open(service({ network: existingNetwork }));
  const dialog = await screen.findByRole('dialog');
  expect(tokens('Subnets')).toEqual(['subnet-a']);
  expect(tokens('Security groups')).toEqual(['sg-a']);
  expect(within(dialog).getByRole('checkbox', { name: 'Assign public IP' })).toBeChecked();

  await replaceSubnet('subnet-b');
  expect(tokens('Security groups')).toEqual([]);
  expect(await screen.findByText('Choose security groups for vpc-b')).toBeVisible();
  await replaceSubnet('subnet-a');
  expect(tokens('Security groups')).toEqual(['sg-a']);
  expect(screen.queryByText('Choose security groups for vpc-b')).not.toBeInTheDocument();

  vi.mocked(api.updateService).mockResolvedValue(undefined);
  update(dialog);
  await waitFor(() =>
    expect(api.updateService).toHaveBeenCalledWith(ENGINE, 'dev', 'api', { desiredCount: 2 }, expect.any(AbortSignal)),
  );
});

it('focuses security groups when the VPC change blocks the update', async () => {
  open(service({ network: existingNetwork }));
  const dialog = await screen.findByRole('dialog');
  await replaceSubnet('subnet-b');
  expect(within(dialog).getByText('Choose security groups for vpc-b')).toBeVisible();

  within(dialog).getByRole('button', { name: 'Update' }).focus();
  update(dialog);

  expect(networkPicker('Security groups').findTrigger().getElement()).toHaveFocus();
  expect(api.updateService).not.toHaveBeenCalled();
});

it('keeps unavailable starting subnet and group IDs selected and sends them with the public IP change', async () => {
  vi.mocked(groupChoices.readSecurityGroupsById).mockResolvedValue([]);
  open(service({ network: { ...existingNetwork, subnets: ['subnet-missing'], securityGroups: ['sg-missing'] } }));
  const dialog = await screen.findByRole('dialog');
  expect(tokens('Subnets')).toEqual(['subnet-missing']);
  expect(tokens('Security groups')).toEqual(['sg-missing']);
  expect(await screen.findByText("subnet-missing · Not in the emulator's list")).toBeVisible();
  expect(await screen.findByText("sg-missing · Not in the emulator's list")).toBeVisible();
  vi.mocked(api.updateService).mockResolvedValue(undefined);
  fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Assign public IP' }));
  update(dialog);
  await waitFor(() =>
    expect(api.updateService).toHaveBeenCalledWith(
      ENGINE,
      'dev',
      'api',
      {
        desiredCount: 2,
        networkConfiguration: {
          awsvpcConfiguration: {
            subnets: ['subnet-missing'],
            securityGroups: ['sg-missing'],
            assignPublicIp: 'DISABLED',
          },
        },
      },
      expect.any(AbortSignal),
    ),
  );
});

it.each(['VPC list', 'ID lookup'] as const)('keeps the service network when the %s answers first', async (first) => {
  const startingGroup = { id: 'sg-a', vpcId: 'vpc-a' };
  const otherGroup = { id: 'sg-other', vpcId: 'vpc-a' };
  let resolveLookup: (items: groupChoices.SecurityGroupChoice[]) => void = () => undefined;
  let resolveList: (page: TokenPage<groupChoices.SecurityGroupChoice>) => void = () => undefined;
  const lookup = new Promise<groupChoices.SecurityGroupChoice[]>((resolve) => {
    resolveLookup = resolve;
  });
  const list = new Promise<TokenPage<groupChoices.SecurityGroupChoice>>((resolve) => {
    resolveList = resolve;
  });
  vi.mocked(groupChoices.readSecurityGroupsById).mockReturnValueOnce(lookup);
  readGroupList.mockReturnValueOnce(list);
  open(service({ network: existingNetwork }));
  const dialog = await screen.findByRole('dialog');
  const picker = networkPicker('Security groups');
  const expectStartingNetwork = () => {
    expect(tokens('Subnets')).toEqual(['subnet-a']);
    expect(tokens('Security groups')).toEqual(['sg-a']);
    expect(within(dialog).getByRole('checkbox', { name: 'Assign public IP' })).toBeChecked();
  };
  expectStartingNetwork();

  await waitFor(() => expect(picker.findTrigger().getElement()).toBeEnabled());
  picker.openDropdown();
  await waitFor(() => expect(readGroupList).toHaveBeenCalledWith('vpc-a'));
  expect(groupChoices.readSecurityGroupsById).toHaveBeenCalledWith(ENGINE, ['sg-a'], expect.any(AbortSignal));

  const answer = {
    'VPC list': async () => {
      resolveList({ items: [startingGroup, otherGroup] });
      await waitFor(() => expect(picker.findDropdown().findOptionByValue(otherGroup.id)).not.toBeNull());
    },
    'ID lookup': async () => {
      resolveLookup([startingGroup]);
      await waitFor(() => expect(screen.queryByText('Reading the service’s network choices')).not.toBeInTheDocument());
    },
  };
  await answer[first]();
  expectStartingNetwork();
  await answer[first === 'VPC list' ? 'ID lookup' : 'VPC list']();
  expectStartingNetwork();
});
