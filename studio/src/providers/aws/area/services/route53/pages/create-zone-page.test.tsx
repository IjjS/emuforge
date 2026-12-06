import { DescribeVpcsCommand, EC2Client } from '@aws-sdk/client-ec2';
import { CreateHostedZoneCommand, Route53Client } from '@aws-sdk/client-route-53';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { createMemoryRouter, RouterProvider, useNavigate } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { PageFlashContext, type FlashResult } from '../../../components/page-flash';
import { PageHelpContext } from '../../../components/page-help';
import { PageResourcesContext } from '../../../components/page-resources';
import { CreateZonePage } from './create-zone-page';

const ENGINE = 'http://127.0.0.1:8315';
const ZONES_PATH = '/aws/route53/hosted-zones';
const CREATE_PATH = `${ZONES_PATH}/create`;
const CREATED_PATH = `${ZONES_PATH}/zone/Z2`;
const CREATED = { HostedZone: { Id: '/hostedzone/Z2', Name: 'example.test.' } };
const VPCS = {
  Vpcs: [
    { VpcId: 'vpc-1', Tags: [{ Key: 'Name', Value: 'Internal' }], CidrBlock: '10.0.0.0/16', IsDefault: true },
    { VpcId: 'vpc-2' },
  ],
};
const NAME_RULE = '1 to 254 characters, not counting a dot at the end. Each label between dots has 1 to 63 characters.';
const COMMENT_RULE = 'Up to 256 characters.';
const create = vi.fn<(command: CreateHostedZoneCommand) => Promise<unknown>>();
const listVpcs = vi.fn<(command: DescribeVpcsCommand) => Promise<unknown>>();

beforeEach(() => {
  create.mockReset().mockResolvedValue(CREATED);
  listVpcs.mockReset().mockResolvedValue(VPCS);
  vi.spyOn(
    Route53Client.prototype as { send: (command: CreateHostedZoneCommand) => Promise<unknown> },
    'send',
  ).mockImplementation(create);
  vi.spyOn(
    EC2Client.prototype as { send: (command: DescribeVpcsCommand) => Promise<unknown> },
    'send',
  ).mockImplementation(listVpcs);
});
afterEach(() => vi.restoreAllMocks());

function open() {
  const client = new QueryClient();
  const resources = vi.fn();
  const help = vi.fn();
  const handOver = vi.fn<(path: string, result: FlashResult) => void>();

  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const navigate = useNavigate();
    return (
      <AreaRootContext.Provider value={root}>
        <PageResourcesContext.Provider value={resources}>
          <PageHelpContext.Provider value={help}>
            <PageFlashContext.Provider
              value={{
                show: vi.fn(),
                handOver: (path, result) => {
                  handOver(path, result);
                  void navigate(path);
                },
              }}
            >
              <div ref={root}>
                <CreateZonePage params={{}} connection={{ result: undefined, engineOrigin: ENGINE }} />
              </div>
            </PageFlashContext.Provider>
          </PageHelpContext.Provider>
        </PageResourcesContext.Provider>
      </AreaRootContext.Provider>
    );
  }

  const router = createMemoryRouter(
    [
      { path: CREATE_PATH, element: <Area /> },
      { path: ZONES_PATH, element: <h1>Hosted zones</h1> },
      { path: CREATED_PATH, element: <h1>New zone</h1> },
    ],
    { initialEntries: [CREATE_PATH] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, resources, help, handOver };
}

function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('Expected a Cloudscape component');
  return value;
}

function field(label: string) {
  return required(
    createWrapper()
      .findAllFormFields()
      .find((item) => item.findLabel()?.getElement().textContent?.trim() === label),
  );
}

function vpcSelect() {
  return required(field('VPC').findControl()?.findSelect());
}

function vpcTrigger() {
  return vpcSelect().findTrigger().getElement();
}

function option(id: string) {
  return vpcSelect().findDropdown().findOptionByValue(id)?.getElement();
}

function zoneType(type: 'Public' | 'Private') {
  fireEvent.click(screen.getByRole('radio', { name: type }));
}

async function chooseVpc(id = 'vpc-1') {
  const select = vpcSelect();
  fireEvent.mouseDown(select.findTrigger().getElement());
  await waitFor(() => expect(option(id) !== undefined, id).toBe(true));
  select.selectOptionByValue(id);
}

const nameInput = () => screen.getByRole('textbox', { name: 'Name' });
const COMMENT_LABEL = 'Comment - optional';
const commentInput = () => screen.getByRole('textbox', { name: COMMENT_LABEL });
const submit = () => screen.getByRole('button', { name: 'Create hosted zone' });
const cancel = () => screen.getByRole('button', { name: 'Cancel' });
const typeName = (value = 'Example.test') => fireEvent.change(nameInput(), { target: { value } });
const errorOf = (label: string) => field(label).findError()?.getElement();
const fieldIsFocused = (element: HTMLElement) => element.ownerDocument.activeElement === element;
const constraintOf = (label: string) => field(label).findConstraint()?.getElement();

function refuse(failure: RequestFailure) {
  create.mockRejectedValueOnce(new RequestError(failure));
}

it('opens on the Public form, with guidance and area help, without sending a request', () => {
  const { resources, help } = open();
  expect(screen.getByRole('heading', { level: 1, name: 'Create hosted zone' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 2, name: 'Zone' })).toBeInTheDocument();
  expect(nameInput()).toHaveAccessibleDescription(
    expect.stringContaining('The emulator stores the name in lower case with a dot at the end.'),
  );
  expect(constraintOf('Name')).toHaveTextContent(NAME_RULE);
  expect(commentInput()).toHaveValue('');
  expect(constraintOf(COMMENT_LABEL)).toHaveTextContent(COMMENT_RULE);
  expect(field('Type').getElement()).toHaveTextContent('Type');
  expect(screen.getByRole('radio', { name: 'Public' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Public' })).toHaveAccessibleDescription(
    'Holds records for a domain name. The emulator gives the zone four name servers.',
  );
  expect(screen.getByRole('radio', { name: 'Private' })).toHaveAccessibleDescription(
    'Holds records for one VPC of the emulator. The emulator still gives the zone four name servers.',
  );
  expect(vpcTrigger()).toBeDisabled();
  expect(vpcTrigger()).toHaveTextContent('Choose Private first');
  expect(resources).toHaveBeenCalledWith({ word: 'hosted zones' });
  fireEvent.click(screen.getByRole('button', { name: 'Info' }));
  expect(help).toHaveBeenCalledOnce();
  expect(create).not.toHaveBeenCalled();
  expect(listVpcs).not.toHaveBeenCalled();
});

it('reads VPCs each time the Private choice is opened and discards the choice on returning to Public', async () => {
  open();
  zoneType('Private');
  expect(vpcTrigger()).toBeEnabled();
  expect(listVpcs).not.toHaveBeenCalled();
  fireEvent.mouseDown(vpcTrigger());
  await waitFor(() => expect(option('vpc-1')?.textContent).toContain('Internal'));
  expect(option('vpc-1')?.textContent).toContain('10.0.0.0/16');
  expect(option('vpc-1')?.textContent).toContain('Default VPC');
  expect(option('vpc-2')?.textContent).toBe('vpc-2');
  expect(listVpcs.mock.calls[0]?.[0]).toBeInstanceOf(DescribeVpcsCommand);
  await act(async () => {
    fireEvent.mouseDown(vpcTrigger());
  });
  await chooseVpc();
  expect(listVpcs).toHaveBeenCalledTimes(2);
  expect(vpcTrigger()).toHaveTextContent('vpc-1');
  zoneType('Public');
  expect(vpcTrigger()).toBeDisabled();
  expect(vpcTrigger()).toHaveTextContent('Choose Private first');
  zoneType('Private');
  expect(vpcTrigger()).toHaveTextContent('Choose a VPC');
});

it('shows the empty list for a Private zone without any available VPCs', async () => {
  listVpcs.mockResolvedValueOnce({ Vpcs: [] });
  open();
  zoneType('Private');
  fireEvent.mouseDown(vpcTrigger());
  expect(await screen.findByText('No VPCs in the emulator')).toBeInTheDocument();
});

it('shows a failed VPC read with Retry, then shows the retried result', async () => {
  listVpcs.mockRejectedValueOnce(
    new RequestError({
      kind: 'other',
      operation: 'DescribeVpcs',
      code: 'InvalidInput',
      message: 'VPC read refused',
    }),
  );
  open();
  zoneType('Private');
  const select = vpcSelect();
  fireEvent.mouseDown(select.findTrigger().getElement());
  expect(await screen.findByText(/The VPCs could not be loaded: InvalidInput: VPC read refused/)).toBeInTheDocument();
  fireEvent.click(required(select.findErrorRecoveryButton()).getElement());
  await waitFor(() => expect(option('vpc-1')?.textContent).toContain('vpc-1'));
  expect(listVpcs).toHaveBeenCalledTimes(2);
});

it.each([
  ['', 'Enter a name.'],
  ['a'.repeat(255), 'The name is longer than 254 characters.'],
  ['a..test', 'A label is empty or longer than 63 characters.'],
])('shows and focuses the first error for the name %s', (name, message) => {
  open();
  typeName(name);
  zoneType('Private');
  fireEvent.change(commentInput(), { target: { value: 'x'.repeat(257) } });
  fireEvent.click(submit());
  expect(errorOf('Name')).toHaveTextContent(message);
  expect(fieldIsFocused(nameInput()), 'nameInput has focus').toBe(true);
  expect(constraintOf('Name')).toHaveTextContent(NAME_RULE);
  expect(create).not.toHaveBeenCalled();
  expect(listVpcs).not.toHaveBeenCalled();
});

it('focuses Comment before VPC when both are invalid, then focuses VPC after fixing the comment', () => {
  open();
  typeName();
  zoneType('Private');
  fireEvent.change(commentInput(), { target: { value: 'x'.repeat(257) } });
  fireEvent.click(submit());
  expect(errorOf(COMMENT_LABEL)).toHaveTextContent('The comment is longer than 256 characters.');
  expect(fieldIsFocused(commentInput()), 'commentInput has focus').toBe(true);
  expect(constraintOf(COMMENT_LABEL)).toHaveTextContent(COMMENT_RULE);
  fireEvent.change(commentInput(), { target: { value: 'c' } });
  fireEvent.click(submit());
  expect(errorOf('VPC')).toHaveTextContent('Choose a VPC.');
  expect(fieldIsFocused(vpcTrigger()), 'vpcTrigger has focus').toBe(true);
  expect(create).not.toHaveBeenCalled();
  expect(listVpcs).not.toHaveBeenCalled();
});

it('sends one public request, keeps focus while pending, and hands over success with the answer’s name', async () => {
  let resolveReply!: (value: typeof CREATED) => void;
  const reply = new Promise<typeof CREATED>((resolve) => {
    resolveReply = resolve;
  });
  create.mockReturnValueOnce(reply);
  const { router, handOver } = open();
  typeName();
  const button = submit();
  const form = required(button.closest('form'));
  button.focus();
  fireEvent.click(button);
  await waitFor(() => expect(create.mock.calls.length).toBe(1));
  const submitControl = required(
    createWrapper(form)
      .findAllButtons()
      .find((item) => item.getElement() === button),
  );
  expect(submitControl.findLoadingIndicator() !== null).toBe(true);
  expect(document.activeElement === button).toBe(true);

  await act(async () => {
    fireEvent.click(button);
    fireEvent.submit(form);
  });
  expect(create.mock.calls.length).toBe(1);
  const [command] = required(create.mock.calls[0]);
  expect(command instanceof CreateHostedZoneCommand).toBe(true);
  expect(command.input).toStrictEqual({ Name: 'Example.test', CallerReference: expect.any(String) as string });
  expect(handOver.mock.calls.length).toBe(0);

  await act(async () => {
    resolveReply(CREATED);
    await reply;
  });
  expect(router.state.location.pathname).toBe(CREATED_PATH);
  expect(handOver.mock.calls.length).toBe(1);
  const [destination, [item]] = required(handOver.mock.calls[0]);
  expect(destination).toBe(CREATED_PATH);
  expect(item.type).toBe('success');
  const flash = render(<p>{item.content}</p>);
  expect(flash.container.textContent).toBe('Hosted zone example.test. created.');
});

it('sends the chosen VPC for a valid private zone', async () => {
  open();
  typeName();
  zoneType('Private');
  await chooseVpc('vpc-2');
  fireEvent.click(submit());
  await screen.findByRole('heading', { name: 'New zone' });
  expect(create).toHaveBeenCalledOnce();
  expect(create.mock.calls[0]?.[0].input).toMatchObject({
    HostedZoneConfig: { PrivateZone: true },
    VPC: { VPCId: 'vpc-2' },
  });
});

it('keeps and focuses a refused Name, renders the message as text, and clears it on editing', async () => {
  const message = '<b>Reserved name</b>';
  refuse({ kind: 'other', operation: 'CreateHostedZone', code: 'InvalidDomainName', message });
  const { router, handOver } = open();
  typeName();
  await act(async () => {
    fireEvent.click(submit());
  });
  expect(errorOf('Name')?.textContent).toBe(message);
  expect(errorOf('Name')?.querySelector('b') === null, 'refusal is text').toBe(true);
  expect(fieldIsFocused(nameInput()), 'nameInput has focus').toBe(true);
  expect(nameInput()).toHaveValue('Example.test');
  expect(handOver.mock.calls.length).toBe(0);
  expect(router.state.location.pathname).toBe(CREATE_PATH);
  typeName('different.test');
  expect(errorOf('Name')?.textContent).toBeUndefined();
});

it('keeps and focuses a refused VPC, and clears its message when the choice is edited', async () => {
  refuse({ kind: 'other', operation: 'CreateHostedZone', code: 'InvalidVPCId', message: 'VPC has gone' });
  const { handOver } = open();
  typeName();
  zoneType('Private');
  await chooseVpc();
  await act(async () => {
    fireEvent.click(submit());
  });
  expect(errorOf('VPC')?.textContent).toBe('VPC has gone');
  expect(fieldIsFocused(vpcTrigger()), 'vpcTrigger has focus').toBe(true);
  expect(vpcTrigger()).toHaveTextContent('vpc-1');
  expect(nameInput()).toHaveValue('Example.test');
  expect(handOver.mock.calls.length).toBe(0);
  await chooseVpc('vpc-2');
  expect(errorOf('VPC')?.textContent).toBeUndefined();
});

function alert() {
  const form = required(submit().closest('form'));
  return required(createWrapper(form).findAlert()).getElement();
}

it.each([
  [
    { kind: 'other', code: 'InvalidInput', message: 'Refused the request' },
    ['CreateHostedZone', 'InvalidInput', 'Refused the request'],
  ],
  [{ kind: 'engine-did-not-answer' }, ['The EmuForge engine at', 'did not answer']],
  [
    { kind: 'emulator-did-not-answer', message: 'Connection refused' },
    ['The emulator did not answer', 'Connection refused'],
  ],
] as const)('shows %j above the form actions', async (failure, messages) => {
  refuse({ operation: 'CreateHostedZone', ...failure });
  open();
  typeName();
  await act(async () => {
    fireEvent.click(submit());
  });
  const feedback = alert();
  for (const message of messages) expect(feedback).toHaveTextContent(message);
  expect(feedback.compareDocumentPosition(submit()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(nameInput()).toHaveValue('Example.test');
  expect(submit()).toBeEnabled();
});

it('shows a 501 in the form and makes Create hosted zone unavailable', async () => {
  create.mockRejectedValueOnce({ Code: 'NotImplemented', $metadata: { httpStatusCode: 501 } });
  open();
  typeName();
  await act(async () => {
    fireEvent.click(submit());
  });
  const feedback = alert();
  expect(feedback).toHaveTextContent('Not implemented by the emulator');
  expect(feedback).toHaveTextContent('CreateHostedZone');
  expect(submit()).toBeDisabled();
  fireEvent.submit(required(submit().closest('form')));
  expect(create).toHaveBeenCalledOnce();
});

it('cancels an unchanged form immediately', () => {
  const { router } = open();
  fireEvent.click(cancel());
  expect(router.state.location.pathname).toBe(ZONES_PATH);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(create).not.toHaveBeenCalled();
});

it('keeps a changed form on Keep editing and leaves on Discard', async () => {
  const { router } = open();
  typeName();
  cancel().focus();
  fireEvent.click(cancel());
  const dialog = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
  expect(router.state.location.pathname).toBe(CREATE_PATH);
  expect(nameInput()).toHaveValue('Example.test');
  await waitFor(() => expect(fieldIsFocused(cancel()), 'cancel has focus').toBe(true));
  fireEvent.click(cancel());
  const again = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  fireEvent.click(within(again).getByRole('button', { name: 'Discard' }));
  expect(router.state.location.pathname).toBe(ZONES_PATH);
  expect(create).not.toHaveBeenCalled();
});
