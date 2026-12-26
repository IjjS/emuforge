import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../../lib/aws/client-factory';
import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { PageFlashContext, type FlashResult, type PageFlash } from '../../../components/page-flash';
import type { ConfigurationChange, LambdaFunction } from '../api';
import type { ChangeCallbacks, FunctionChange } from '../queries';
import { EditGeneralDialog } from './edit-general-dialog';

// "Edit" of "General configuration" (issue 516, test criteria "Unit s3 — components/edit-general-dialog.test.tsx"). The
// dialog is opened from a stand-in "Edit" of this file, as the tab opens it; the save's hook is a stand-in that holds
// each change until the case answers it (the request it stands for is `api.test.ts`'s).

interface HeldChange {
  input: ConfigurationChange;
  callbacks: ChangeCallbacks | undefined;
  answer: (failure?: RequestFailure) => void;
}

const held = vi.hoisted(() => ({ changes: [] as unknown[] }));

function useStandInChange(): FunctionChange<ConfigurationChange> {
  const [isPending, setPending] = useState(false);
  return {
    isPending,
    error: undefined,
    reset: () => undefined,
    mutate: (input, callbacks) => {
      if (isPending) {
        return;
      }
      setPending(true);
      held.changes.push({
        input,
        callbacks,
        answer: (failure?: RequestFailure) => {
          setPending(false);
          if (failure === undefined) {
            callbacks?.onSuccess?.();
          } else {
            callbacks?.onError?.(failure);
          }
        },
      });
    },
  };
}

vi.mock('../queries', async (original) => ({
  ...(await original<typeof import('../queries')>()),
  useUpdateFunctionConfiguration: () => useStandInChange(),
}));

const changes = () => held.changes as HeldChange[];

const ORDERS: LambdaFunction = {
  name: 'orders',
  durable: false,
  description: 'first',
  memorySize: 128,
  timeout: 3,
  environment: [],
  url: { kind: 'none' },
};

let shown: FlashResult[];
let endpoint: string;

function Opener({ fn, ready }: { fn: LambdaFunction; ready: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        id="edit"
        onClick={() => {
          setOpen(true);
        }}
      >
        Edit
      </button>
      {open && (
        <EditGeneralDialog
          fn={fn}
          name={fn.name}
          engineOrigin={endpoint}
          ready={ready}
          onClose={() => {
            setOpen(false);
            document.getElementById('edit')?.focus();
          }}
        />
      )}
    </>
  );
}

function renderDialog({ fn = ORDERS, ready = true }: { fn?: LambdaFunction; ready?: boolean } = {}) {
  const flash: PageFlash = {
    show: (result) => {
      shown.push(result);
    },
    handOver: () => undefined,
  };
  const root = { current: null as HTMLDivElement | null };
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AreaRootContext.Provider value={root}>
          <PageFlashContext.Provider value={flash}>
            <div
              ref={(element) => {
                root.current = element;
              }}
            >
              <Opener fn={fn} ready={ready} />
            </div>
          </PageFlashContext.Provider>
        </AreaRootContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  held.changes = [];
  shown = [];
  endpoint = engineEndpoint(++port);
  unavailableOperation = undefined;
  beforeRead = undefined;
  answerGroups = (vpc) => groupPage(vpc === 'vpc-b' ? ['sg-b'] : ['sg-a']);
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (new URL(request.url).pathname === '/__emuforge/session')
      return Response.json({ token: 'test-lambda-general-session' });
    const params = new URLSearchParams(await request.text());
    const vpc = filterValue(params, 'vpc-id');
    const operation = params.get('Action');
    if (operation === unavailableOperation) return new Response(null, { status: 501 });
    const response = beforeRead?.(operation);
    if (response !== undefined) await response;
    switch (operation) {
      case 'ListRoles':
        return rolePage();
      case 'DescribeSubnets':
        return subnetPage(
          vpc === 'vpc-a'
            ? ['subnet-a', 'subnet-b']
            : vpc === 'vpc-b'
              ? ['subnet-c']
              : ['subnet-a', 'subnet-b', 'subnet-c'],
        );
      case 'DescribeSecurityGroups':
        return answerGroups(vpc);
      default:
        throw new Error(`Unexpected operation ${params.get('Action')}`);
    }
  });
});

let port = 9860;
let unavailableOperation: string | undefined;
let beforeRead: ((operation: string | null) => Promise<void> | undefined) | undefined;
let answerGroups: (vpc: string | undefined) => Response | Promise<Response>;
const roleArn = (name: string) => `arn:aws:iam::000000000000:role/${name}`;

function xml(body: string) {
  return new Response(body, { headers: { 'content-type': 'text/xml' } });
}

function filterValue(params: URLSearchParams, name: string) {
  const found = [...params].find(([key, value]) => key.endsWith('.Name') && value === name)?.[0];
  return found === undefined ? undefined : (params.get(`${found.slice(0, -4)}Value.1`) ?? undefined);
}

function rolePage() {
  const roles = [
    ['starting', 'lambda.amazonaws.com'],
    ['next', 'lambda.amazonaws.com'],
    ['other', 'ecs-tasks.amazonaws.com'],
  ];
  return xml(
    `<ListRolesResponse><ListRolesResult><Roles>${roles
      .map(([name, service]) => {
        const policy = JSON.stringify({
          Statement: [{ Effect: 'Allow', Action: 'sts:AssumeRole', Principal: { Service: service } }],
        });
        return `<member><RoleName>${name}</RoleName><Arn>${roleArn(name ?? '')}</Arn><AssumeRolePolicyDocument>${policy}</AssumeRolePolicyDocument></member>`;
      })
      .join('')}</Roles><IsTruncated>false</IsTruncated></ListRolesResult></ListRolesResponse>`,
  );
}

function subnetPage(ids: string[]) {
  return xml(
    `<DescribeSubnetsResponse><subnetSet>${ids
      .map((id) => `<item><subnetId>${id}</subnetId><vpcId>${id === 'subnet-c' ? 'vpc-b' : 'vpc-a'}</vpcId></item>`)
      .join('')}</subnetSet></DescribeSubnetsResponse>`,
  );
}

function groupPage(ids: string[]) {
  return xml(
    `<DescribeSecurityGroupsResponse><securityGroupInfo>${ids
      .map((id) => `<item><groupId>${id}</groupId><vpcId>${id === 'sg-a' ? 'vpc-a' : 'vpc-b'}</vpcId></item>`)
      .join('')}</securityGroupInfo></DescribeSecurityGroupsResponse>`,
  );
}

afterEach(() => vi.unstubAllGlobals());

async function openDialog(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  return screen.findByRole('dialog', { name: 'Edit general configuration' });
}

const norm = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

function field(dialog: HTMLElement, label: string) {
  const found = createWrapper(dialog)
    .findAllFormFields()
    .find((formField) => norm(formField.findLabel()?.getElement().textContent) === label);
  if (found === undefined) throw new Error(`No field ${label}`);
  return found;
}

/** The native control of the field `label`: the description's text area or a number's input. */
function control(dialog: HTMLElement, label: string): HTMLInputElement | HTMLTextAreaElement {
  const found = field(dialog, label).findControl();
  const element =
    found?.findTextarea()?.findNativeTextarea().getElement() ?? found?.findInput()?.findNativeInput().getElement();
  if (element === undefined) throw new Error(`No control of ${label}`);
  return element;
}

function type(dialog: HTMLElement, label: string, value: string) {
  fireEvent.change(control(dialog, label), { target: { value } });
}

const errorOf = (dialog: HTMLElement, label: string) =>
  norm(field(dialog, label).findError()?.getElement().textContent);

function button(dialog: HTMLElement, name: string): HTMLElement {
  return within(dialog).getByRole('button', { name });
}

describe('the dialog "Edit general configuration"', () => {
  it('opened: the fields hold the last read; each shows its constraint text', async () => {
    renderDialog();
    const dialog = await openDialog();

    expect(control(dialog, 'Description').value).toBe('first');
    expect(control(dialog, 'Memory (MB)').value).toBe('128');
    expect(control(dialog, 'Timeout (seconds)').value).toBe('3');
    expect(
      ['Description', 'Memory (MB)', 'Timeout (seconds)'].map((label) =>
        norm(field(dialog, label).findConstraint()?.getElement().textContent),
      ),
    ).toEqual(['Up to 256 characters.', 'In MB, 128 to 10240.', 'A whole number from 1 to 900.']);
  });

  it('values the form refuses: each message at its field, focus on the first, nothing sent', async () => {
    renderDialog();
    const dialog = await openDialog();
    type(dialog, 'Memory (MB)', '127');
    type(dialog, 'Timeout (seconds)', '901');

    fireEvent.click(button(dialog, 'Save'));

    expect(errorOf(dialog, 'Description')).toBe('');
    expect(errorOf(dialog, 'Memory (MB)')).toBe('Enter a whole number from 128 to 10240.');
    expect(errorOf(dialog, 'Timeout (seconds)')).toBe('Enter a whole number from 1 to 900.');
    expect(document.activeElement).toBe(control(dialog, 'Memory (MB)'));
    expect(changes()).toEqual([]);

    type(dialog, 'Description', 'd'.repeat(257));
    fireEvent.click(button(dialog, 'Save'));
    expect(errorOf(dialog, 'Description')).toBe('The description can have up to 256 characters.');
    expect(document.activeElement).toBe(control(dialog, 'Description'));
    expect(changes()).toEqual([]);
  });

  it.each([
    ['Memory (MB)', '127', 'Enter a whole number from 128 to 10240.'],
    ['Timeout (seconds)', '901', 'Enter a whole number from 1 to 900.'],
  ])('refuses %s alone at its field and sends nothing', async (label, value, message) => {
    renderDialog();
    const dialog = await openDialog();
    type(dialog, label, value);
    fireEvent.click(button(dialog, 'Save'));
    expect(errorOf(dialog, label)).toBe(message);
    expect(control(dialog, label)).toHaveFocus();
    expect(changes()).toEqual([]);
  });

  it('sends no member for fields edited and restored, comparing the numbers by value', async () => {
    renderDialog();
    const dialog = await openDialog();
    for (const [label, edited, restored] of [
      ['Description', 'second', 'first'],
      ['Memory (MB)', '256', '0128'],
      ['Timeout (seconds)', '15', ' 3 '],
    ] as const) {
      type(dialog, label, edited);
      type(dialog, label, restored);
    }
    fireEvent.click(button(dialog, 'Save'));
    expect(changes().map(({ input }) => input)).toEqual([{}]);
  });

  it('"Save": one request with description, memory and timeout only; answered: closes, the Flashbar, focus on "Edit"', async () => {
    renderDialog();
    const dialog = await openDialog();
    type(dialog, 'Description', 'second');
    type(dialog, 'Memory (MB)', '256');
    type(dialog, 'Timeout (seconds)', '1');

    fireEvent.click(button(dialog, 'Save'));

    expect(changes().map(({ input }) => input)).toEqual([{ description: 'second', memorySize: 256, timeout: 1 }]);
    act(() => {
      changes()[0]?.answer();
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(shown).toEqual([[{ type: 'success', content: 'General configuration of orders saved.' }]]);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit' }));
  });

  it('keeps the dialog and typed fields on refusal and shows the operation, code and reason', async () => {
    renderDialog();
    const dialog = await openDialog();
    type(dialog, 'Description', 'typed');
    fireEvent.click(button(dialog, 'Save'));

    act(() => {
      changes()[0]?.answer({
        kind: 'other',
        operation: 'UpdateFunctionConfiguration',
        code: 'ResourceConflictException',
        message: 'An update is in progress for resource: orders',
      });
    });

    expect(screen.getByRole('dialog', { name: 'Edit general configuration' })).toBe(dialog);
    const alert = createWrapper(dialog).findAlert();
    expect(alert?.findHeader()?.getElement()).toHaveTextContent('UpdateFunctionConfiguration failed');
    expect(norm(alert?.findContent().getElement().textContent)).toBe(
      'ResourceConflictException: An update is in progress for resource: orders',
    );
    expect(control(dialog, 'Description').value).toBe('typed');
    expect(shown).toEqual([]);
  });

  it('moves focus from Save to the announced refusal again when a retry is refused', async () => {
    renderDialog();
    const dialog = await openDialog();
    const save = button(dialog, 'Save');
    const refusal: RequestFailure = {
      kind: 'other',
      operation: 'UpdateFunctionConfiguration',
      code: 'ResourceConflictException',
      message: 'An update is in progress for resource: orders',
    };

    for (const attempt of [0, 1]) {
      save.focus();
      fireEvent.click(save);
      expect(within(dialog).queryByRole('alert')).toBeNull();

      act(() => {
        changes()[attempt]?.answer(refusal);
      });

      const alert = within(dialog).getByRole('alert');
      expect(alert).toHaveTextContent('UpdateFunctionConfiguration failed');
      expect(alert).toContainElement(document.activeElement as HTMLElement);
    }
  });

  it.each(['Cancel', 'Escape', 'the close control'])('%s: nothing sent, focus on "Edit"', async (how) => {
    renderDialog();
    const dialog = await openDialog();

    if (how === 'Cancel') {
      fireEvent.click(button(dialog, 'Cancel'));
    } else if (how === 'Escape') {
      fireEvent.keyDown(control(dialog, 'Description'), { key: 'Escape', keyCode: 27 });
    } else {
      fireEvent.click(button(dialog, 'Close'));
    }

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(changes()).toEqual([]);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit' }));
  });

  it('while a save is in flight "Save" is unavailable and a second press sends nothing', async () => {
    renderDialog();
    const dialog = await openDialog();

    fireEvent.click(button(dialog, 'Save'));
    expect(changes()).toHaveLength(1);

    const save = within(dialog).getByRole('button', { name: /^Sav/ });
    expect(save.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(save);
    expect(changes()).toHaveLength(1);
  });
});

const CONFIGURED: LambdaFunction = {
  ...ORDERS,
  ephemeralStorage: 1024,
  role: roleArn('starting'),
  vpcId: 'vpc-a',
  subnetIds: ['subnet-a'],
  securityGroupIds: ['sg-a'],
};

function networkPicker(dialog: HTMLElement, label: 'Subnets' | 'Security groups') {
  const picker = field(dialog, label).findControl()?.findMultiselect();
  if (picker == null) throw new Error(`No picker for ${label}`);
  return picker;
}

function executionRole(dialog: HTMLElement) {
  const picker = field(dialog, 'Execution role').findControl()?.findSelect();
  if (picker == null) throw new Error('No role picker');
  return picker;
}

async function selectSubnet(dialog: HTMLElement, id: string) {
  const picker = networkPicker(dialog, 'Subnets');
  picker.openDropdown();
  await waitFor(() => expect(picker.findDropdown().findOptionByValue(id)).not.toBeNull());
  picker.selectOptionByValue(id);
  picker.closeDropdown();
}

function remove(dialog: HTMLElement, id: string) {
  fireEvent.click(button(dialog, `Remove ${id}`));
}

describe('storage, role and network', () => {
  it('starts from the function and omits each unchanged new field', async () => {
    renderDialog({ fn: CONFIGURED });
    const dialog = await openDialog();
    expect(control(dialog, 'Ephemeral storage').value).toBe('1024');
    await waitFor(() => expect(executionRole(dialog).findTrigger().getElement()).toHaveTextContent('starting'));
    expect(button(dialog, 'Remove subnet-a')).toBeVisible();
    expect(button(dialog, 'Remove sg-a')).toBeVisible();
    fireEvent.click(button(dialog, 'Save'));
    expect(changes().map(({ input }) => input)).toEqual([{}]);
  });

  it.each(['511', '10241'])('refuses storage %s in the field', async (size) => {
    renderDialog({ fn: CONFIGURED });
    const dialog = await openDialog();
    type(dialog, 'Ephemeral storage', size);
    fireEvent.click(button(dialog, 'Save'));
    expect(errorOf(dialog, 'Ephemeral storage')).toBe('Enter a whole number from 512 to 10240.');
    expect(changes()).toEqual([]);
  });

  it('saves only the changed new storage field', async () => {
    renderDialog({ fn: CONFIGURED });
    const dialog = await openDialog();
    type(dialog, 'Ephemeral storage', '2048');
    fireEvent.click(button(dialog, 'Save'));
    expect(changes()[0]?.input).toEqual({ ephemeralStorage: 2048 });
  });

  it('chooses a role from roles trusting Lambda and sends its ARN', async () => {
    renderDialog({ fn: CONFIGURED });
    const dialog = await openDialog();
    const picker = executionRole(dialog);
    picker.openDropdown();
    await waitFor(() => expect(picker.findDropdown().findOptionByValue(roleArn('next'))).not.toBeNull());
    expect(picker.findDropdown().findOptionByValue(roleArn('other'))).toBeNull();
    picker.selectOptionByValue(roleArn('next'));
    fireEvent.click(button(dialog, 'Save'));
    expect(changes()[0]?.input).toEqual({ role: roleArn('next') });
  });

  it('sends only the role and description when both change', async () => {
    renderDialog({ fn: CONFIGURED });
    const dialog = await openDialog();
    const picker = executionRole(dialog);
    picker.openDropdown();
    await waitFor(() => expect(picker.findDropdown().findOptionByValue(roleArn('next'))).not.toBeNull());
    picker.selectOptionByValue(roleArn('next'));
    type(dialog, 'Description', 'second');
    fireEvent.click(button(dialog, 'Save'));
    expect(changes().map(({ input }) => input)).toEqual([{ role: roleArn('next'), description: 'second' }]);
  });

  it('sends only storage, network and timeout when those change', async () => {
    renderDialog({ fn: CONFIGURED });
    const dialog = await openDialog();
    type(dialog, 'Ephemeral storage', '2048');
    type(dialog, 'Timeout (seconds)', '15');
    await selectSubnet(dialog, 'subnet-b');
    fireEvent.click(button(dialog, 'Save'));
    expect(changes().map(({ input }) => input)).toEqual([
      {
        ephemeralStorage: 2048,
        timeout: 15,
        vpcConfig: { subnetIds: ['subnet-a', 'subnet-b'], securityGroupIds: ['sg-a'] },
      },
    ]);
  });

  it('holds a role that the list lacks and leaves it out of the save', async () => {
    renderDialog({ fn: { ...CONFIGURED, role: roleArn('missing') } });
    const dialog = await openDialog();
    const trigger = executionRole(dialog).findTrigger().getElement();
    await waitFor(() => expect(trigger).toHaveTextContent("Not in the emulator's list"));
    expect(trigger).toHaveTextContent(roleArn('missing'));
    type(dialog, 'Memory (MB)', '256');
    fireEvent.click(button(dialog, 'Save'));
    expect(changes()[0]?.input.memorySize).toBe(256);
    expect(changes()[0]?.input).not.toHaveProperty('role');
  });

  it.each([
    ['ListRoles', 'Execution role'],
    ['DescribeSubnets', 'Subnets'],
    ['DescribeSecurityGroups', 'Security groups'],
  ])('shows a failed held %s read in %s', async (operation, label) => {
    unavailableOperation = operation;
    renderDialog({ fn: CONFIGURED });
    const dialog = await openDialog();
    const control = field(dialog, label).findControl()?.getElement();
    if (control === undefined) throw new Error(`Expected the ${label} control`);
    expect(await within(control).findByText('Not implemented by the emulator')).toBeVisible();
    expect(
      within(control).getByText(`The emulator answered 501 Not Implemented for ${operation},`, { exact: false }),
    ).toBeVisible();
    expect(within(control).getByRole('button', { name: 'Retry' })).toBeVisible();
    expect(within(control).queryByText("Not in the emulator's list")).toBeNull();
  });

  it.each(
    (
      [
        ['ListRoles', 'Execution role'],
        ['DescribeSubnets', 'Subnets'],
        ['DescribeSecurityGroups', 'Security groups'],
      ] as const
    ).flatMap(([operation, label]) => [true, false].map((keepFocus) => ({ operation, label, keepFocus }))),
  )('recovers $label after Retry (Retry keeps focus: $keepFocus)', async ({ operation, label, keepFocus }) => {
    unavailableOperation = operation;
    renderDialog({ fn: CONFIGURED });
    const dialog = await openDialog();
    const retry = await within(field(dialog, label).getElement()).findByRole('button', { name: 'Retry' });
    const picker = label === 'Execution role' ? executionRole(dialog) : networkPicker(dialog, label);
    const trigger = picker.findTrigger().getElement();
    let release: () => void = () => undefined;
    const response = new Promise<void>((resolve) => {
      release = resolve;
    });
    const read = vi.fn(() => response);
    beforeRead = (action) => (action === operation ? read() : undefined);
    unavailableOperation = undefined;

    const user = userEvent.setup();
    retry.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    expect(retry).toHaveFocus();
    if (!keepFocus) await user.tab();
    const expectedFocus = keepFocus ? trigger : document.activeElement;
    if (!keepFocus) {
      expect(retry).not.toHaveFocus();
      expect(expectedFocus).not.toBe(document.body);
    }

    release();
    await waitFor(() => expect(retry).not.toBeInTheDocument());
    expect(expectedFocus).toHaveFocus();
  });

  it('sends both lists when a subnet is added', async () => {
    renderDialog({ fn: CONFIGURED });
    const dialog = await openDialog();
    await selectSubnet(dialog, 'subnet-b');
    fireEvent.click(button(dialog, 'Save'));
    expect(changes()[0]?.input.vpcConfig).toEqual({ subnetIds: ['subnet-a', 'subnet-b'], securityGroupIds: ['sg-a'] });
  });

  it('sends two empty lists when the network is removed', async () => {
    renderDialog({ fn: CONFIGURED });
    const dialog = await openDialog();
    remove(dialog, 'sg-a');
    remove(dialog, 'subnet-a');
    fireEvent.click(button(dialog, 'Save'));
    expect(changes()[0]?.input).toEqual({ vpcConfig: { subnetIds: [], securityGroupIds: [] } });
  });

  it.each([false, true])('requires a group for subnets only when the network changes (%s)', async (changed) => {
    renderDialog({ fn: { ...CONFIGURED, securityGroupIds: [] } });
    const dialog = await openDialog();
    type(dialog, 'Memory (MB)', '256');
    if (changed) await selectSubnet(dialog, 'subnet-b');
    fireEvent.click(button(dialog, 'Save'));
    if (changed) {
      expect(errorOf(dialog, 'Security groups')).toBe('Choose at least one security group for the subnets.');
      expect(changes()).toEqual([]);
    } else {
      expect(errorOf(dialog, 'Security groups')).toBe('');
      expect(changes()[0]?.input).toEqual({ memorySize: 256 });
    }
  });

  it('clears groups of the old VPC and restores the starting groups when the starting subnets return', async () => {
    renderDialog({ fn: CONFIGURED });
    const dialog = await openDialog();
    remove(dialog, 'subnet-a');
    await selectSubnet(dialog, 'subnet-c');
    expect(await within(dialog).findByText('Choose security groups for vpc-b')).toBeVisible();
    expect(within(dialog).queryByRole('button', { name: 'Remove sg-a' })).toBeNull();

    remove(dialog, 'subnet-c');
    await selectSubnet(dialog, 'subnet-a');
    expect(button(dialog, 'Remove sg-a')).toBeVisible();
    fireEvent.click(button(dialog, 'Save'));
    expect(changes()[0]?.input).not.toHaveProperty('vpcConfig');
  });

  it('keeps missing subnets and groups selected, with their descriptions', async () => {
    renderDialog({ fn: { ...CONFIGURED, subnetIds: ['subnet-gone'], securityGroupIds: ['sg-gone'] } });
    const dialog = await openDialog();
    for (const [label, id] of [
      ['Subnets', 'subnet-gone'],
      ['Security groups', 'sg-gone'],
    ] as const) {
      const token = networkPicker(dialog, label).findTokens()[0]?.getElement();
      expect(token).toHaveTextContent(id);
      await waitFor(() => expect(token).toHaveTextContent("Not in the emulator's list"));
    }
  });

  it('keeps the new VPC’s group list when the starting VPC answers last', async () => {
    let finishStarting: (response: Response) => void = () => undefined;
    const starting = new Promise<Response>((resolve) => {
      finishStarting = resolve;
    });
    answerGroups = (vpc) => (vpc === 'vpc-a' ? starting : groupPage(['sg-b']));
    renderDialog({ fn: { ...CONFIGURED, securityGroupIds: [] } });
    const dialog = await openDialog();
    const groups = networkPicker(dialog, 'Security groups');
    groups.openDropdown();
    await waitFor(() => expect(groups.findDropdown().findFooterRegion()?.getElement()).toHaveTextContent('Loading'));
    remove(dialog, 'subnet-a');
    await selectSubnet(dialog, 'subnet-c');
    groups.openDropdown();
    await waitFor(() => expect(groups.findDropdown().findOptionByValue('sg-b')).not.toBeNull());
    await act(async () => finishStarting(groupPage(['sg-a'])));
    expect(groups.findDropdown().findOptionByValue('sg-a')).toBeNull();
    expect(groups.findDropdown().findOptionByValue('sg-b')).not.toBeNull();
  });
});
