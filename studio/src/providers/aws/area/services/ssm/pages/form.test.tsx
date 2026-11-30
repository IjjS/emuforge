import type { DescribeParametersCommandInput, PutParameterCommandInput } from '@aws-sdk/client-ssm';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import AwsArea from '../../../index';
import { PARAMETER_CREATE_PATH, PARAMETERS_PATH, parameterEditPath, parameterPath } from '../paths';
import { useParameterListing } from '../queries';

const NAME = '/app/database/password';
const PRESENT_VALUE = 'the-present-secret-value';
const POLICY = { Type: 'Expiration', Attributes: { Timestamp: '2027-01-01T00:00:00Z' } };
const OTHER_POLICY = { Type: 'NoChangeNotification', Attributes: { After: '14', Unit: 'Days' } };
const NEXT_POLICY = { Type: 'Expiration', Attributes: { Timestamp: '2028-01-01T00:00:00Z' } };
const PARAMETER = {
  Name: NAME,
  ARN: 'arn:aws:ssm:us-east-1:000000000000:parameter/app/database/password',
  Type: 'SecureString',
  Version: 1,
  Description: 'Application password',
  KeyId: 'alias/app-key',
  Tier: 'Advanced',
  DataType: 'text',
  AllowedPattern: '[a-z]+',
  Policies: [POLICY, OTHER_POLICY].map((policy) => ({
    PolicyText: JSON.stringify(policy),
    PolicyType: policy.Type,
    PolicyStatus: 'Pending',
  })),
};
const FILTERS = [{ Key: 'Name', Option: 'Equals', Values: [NAME] }];
const CONNECTED = {
  kind: 'connected',
  checkedAt: 1,
  target: 'local',
  emulator: { port: 9308, endpoint: 'https://127.0.0.1:9308' },
} as const;
const DISCONNECTED = [
  { kind: 'engine-unreachable', checkedAt: 2, lastEmulatorPort: CONNECTED.emulator.port },
  { ...CONNECTED, kind: 'emulator-unreachable', checkedAt: 2, reason: 'not_started', message: '' },
] as const satisfies readonly CheckResult[];

interface TestKey {
  id: string;
  alias?: string;
  spec?: string;
  state?: string;
  description?: string;
}
function keyArn(id: string) {
  return `arn:aws:kms:us-east-1:000000000000:key/${id}`;
}
const APP_KEY = { id: 'key-app', alias: 'alias/app-key', spec: 'SYMMETRIC_DEFAULT', description: 'Application key' };
const OTHER_KEY = { id: 'key-other', alias: 'alias/other-key', spec: 'SYMMETRIC_DEFAULT' };
const KEYS: TestKey[] = [
  APP_KEY,
  OTHER_KEY,
  { id: 'key-rsa', alias: 'alias/rsa-key', spec: 'RSA_2048' },
  { id: 'key-off', alias: 'alias/off-key', spec: 'SYMMETRIC_DEFAULT', state: 'Disabled' },
];
const IMAGES = [
  { id: 'ami-0001', name: 'base-image', description: 'The base image' },
  { id: 'ami-0002', name: 'other-image', description: 'Another image' },
];

const describeParameters = vi.fn<(input: DescribeParametersCommandInput) => Response | Promise<Response>>();
const getParameter = vi.fn<(input: { Name: string; WithDecryption?: boolean }) => Response | Promise<Response>>();
const describeImages = vi.fn<(params: URLSearchParams) => Response | Promise<Response>>();
const reads: string[] = [];
let keys: TestKey[];
const putParameter = vi.fn<(input: PutParameterCommandInput) => Response | Promise<Response>>();
const requests: string[] = [];
let nextPort = 8930;
let engineOrigin: string;

function answer(body: object, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/x-amz-json-1.1' } });
}

function imagesAnswer(images: readonly { id: string; name?: string; description?: string }[]) {
  const items = images
    .map(
      ({ id, name, description }) =>
        `<item><imageId>${id}</imageId>${name ? `<name>${name}</name>` : ''}${description ? `<description>${description}</description>` : ''}</item>`,
    )
    .join('');
  return new Response(
    `<DescribeImagesResponse xmlns="http://ec2.amazonaws.com/doc/2016-11-15/"><requestId>r</requestId><imagesSet>${items}</imagesSet></DescribeImagesResponse>`,
    { status: 200, headers: { 'content-type': 'text/xml' } },
  );
}

function pendingResponse() {
  let resolve!: (response: Response) => void;
  const response = new Promise<Response>((complete) => {
    resolve = complete;
  });
  return { response, resolve };
}

beforeEach(() => {
  requests.length = 0;
  reads.length = 0;
  keys = [...KEYS];
  engineOrigin = `http://127.0.0.1:${String(nextPort++)}`;
  describeParameters.mockReset().mockImplementation(() => answer({ Parameters: [PARAMETER] }));
  putParameter.mockReset().mockImplementation(() => answer({ Version: 2, Tier: 'Advanced' }));
  describeImages.mockReset().mockImplementation(() => imagesAnswer(IMAGES));
  getParameter
    .mockReset()
    .mockImplementation(({ Name }) =>
      answer({ Parameter: { Name, Type: 'String', Value: PRESENT_VALUE, Version: 1 } }),
    );
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (new URL(request.url).pathname === '/__emuforge/session') return answer({ token: 'test-session' });
    const operation = request.headers.get('x-amz-target')?.split('.').at(-1);
    if (operation === undefined) {
      // EC2 answers in its query protocol: the action is a form field.
      const params = new URLSearchParams(await request.text());
      const action = params.get('Action') ?? '';
      reads.push(action);
      if (action === 'DescribeImages') return describeImages(params);
      throw new Error(`Unexpected AWS request: ${action}`);
    }
    switch (operation) {
      case 'DescribeParameters':
        requests.push(operation);
        return describeParameters((await request.json()) as DescribeParametersCommandInput);
      case 'GetParameter':
        requests.push(operation);
        return getParameter((await request.json()) as { Name: string; WithDecryption?: boolean });
      case 'PutParameter':
        requests.push(operation);
        return putParameter((await request.json()) as PutParameterCommandInput);
      case 'ListKeys':
        reads.push(operation);
        return answer({ Keys: keys.map(({ id }) => ({ KeyId: id, KeyArn: keyArn(id) })) });
      case 'ListAliases':
        reads.push(operation);
        return answer({
          Aliases: keys.flatMap(({ id, alias }) =>
            alias === undefined ? [] : [{ AliasName: alias, TargetKeyId: id }],
          ),
        });
      case 'DescribeKey': {
        reads.push(operation);
        const { KeyId } = (await request.json()) as { KeyId: string };
        const key = keys.find(({ id }) => id === KeyId);
        return key === undefined
          ? answer({ __type: 'NotFoundException' }, 400)
          : answer({
              KeyMetadata: {
                KeyId,
                Arn: keyArn(KeyId),
                KeyState: key.state ?? 'Enabled',
                KeySpec: key.spec ?? 'SYMMETRIC_DEFAULT',
                KeyUsage: 'ENCRYPT_DECRYPT',
                ...(key.description === undefined ? {} : { Description: key.description }),
              },
            });
      }
      default:
        throw new Error(`Unexpected AWS request: ${operation}`);
    }
  });
});
afterEach(() => vi.unstubAllGlobals());

function open(path: string, observeListing = false) {
  const client = new QueryClient();
  const controls: { connect?: (result: CheckResult) => void } = {};
  function Listing({ result }: { result: CheckResult }) {
    const connection = { engineOrigin, result };
    const { items } = useParameterListing(connection);
    return <output aria-label="Observed listing">{items?.[0]?.Version ?? 'Pending'}</output>;
  }
  function Frame() {
    const { pathname } = useLocation();
    const [result, setResult] = useState<CheckResult>(CONNECTED);
    const visit = useRef({ pathname, count: 0 });
    const count = visit.current.count + Number(visit.current.pathname !== pathname);
    useLayoutEffect(() => {
      visit.current = { pathname, count };
    }, [pathname, count]);
    useLayoutEffect(() => {
      controls.connect = setResult;
    }, []);
    return (
      <>
        <AwsArea
          connection={{ engineOrigin, result }}
          headerSelector="#top-bar"
          routeChanges={count}
          onPageTitle={() => undefined}
          onContentTarget={() => undefined}
        />
        {observeListing && <Listing result={result} />}
      </>
    );
  }
  const router = createMemoryRouter([{ path: '/aws/*', Component: Frame }], { initialEntries: [path] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return {
    where: () => router.state.location.pathname + router.state.location.search,
    connect: (result: CheckResult) => act(() => controls.connect?.(result)),
  };
}

const ui = createWrapper();

function required<T>(value: T | null | undefined, label: string): T {
  if (value == null) throw new Error(`Expected ${label}`);
  return value;
}

const formField = (name: string) =>
  ui.findAllFormFields().find((candidate) => candidate.findLabel()?.getElement().textContent === name);
const field = (name: string) => {
  const control = formField(name)?.findControl();
  return required(
    control?.findInput()?.findNativeInput().getElement() ?? control?.findTextarea()?.findNativeTextarea().getElement(),
    `input for ${name}`,
  );
};
const change = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const fieldError = (name: string) => formField(name)?.findError()?.getElement();
const formButton = (name: string) =>
  within(required(ui.findForm()?.findActions()?.getElement(), 'form actions')).getByRole('button', { name });
const create = () => formButton('Create parameter');
const save = () => formButton('Save changes');
const notifications = () => ui.findFlashbar()?.findItems() ?? [];
const success = () => ui.findFlashbar()?.findItemsByType('success')[0]?.findContent()?.getElement();
const heading = (name: string) =>
  ui
    .findAllHeaders()
    .map((header) => header.findHeadingText().getElement())
    .find((element) => element.textContent === name);
const visibleHeading = (name: string) => waitFor(() => expect(heading(name)).toBeVisible());
const detailValue = (label: string) =>
  ui
    .findAllKeyValuePairs()
    .flatMap((pairs) => pairs.findItems())
    .find((pair) => pair.findLabel()?.getElement().textContent === label)
    ?.findValue()
    ?.getElement();
const alertContent = () => ui.findForm()?.findContent()?.findAlert()?.findContent().getElement();
const isMissing = (_: string, element: Element | null) =>
  element?.tagName === 'P' && element.textContent === `Parameter ${NAME} was not found.`;

function select(label: string, value: string) {
  const dropdown = required(formField(label)?.findControl()?.findSelect(), `select field ${label}`);
  act(() => dropdown.openDropdown());
  act(() => dropdown.selectOptionByValue(value));
}

async function choose(label: string, value: string) {
  const dropdown = required(formField(label)?.findControl()?.findSelect(), `select field ${label}`);
  act(() => dropdown.openDropdown());
  await waitFor(() => expect(dropdown.findDropdown().findOptionByValue(value)).not.toBeNull());
  act(() => dropdown.selectOptionByValue(value));
}

const selectField = (label: string) => required(formField(label)?.findControl()?.findSelect(), `select field ${label}`);
const shown = (label: string) => selectField(label).findTrigger().getElement();

async function discardButton(name: string) {
  return waitFor(() => {
    const dialog = required(ui.findModal(), 'discard dialog');
    expect(dialog.isVisible()).toBe(true);
    expect(dialog.findHeader().getElement()).toHaveTextContent(/^Discard what you entered\?$/);
    return within(required(dialog.findFooter()?.getElement(), 'discard actions')).getByRole('button', { name });
  });
}

async function openEdit() {
  const page = open(parameterEditPath(NAME));
  await waitFor(() => expect(field('New value')).toBeVisible());
  return page;
}

function fillCreate() {
  change('Name', NAME);
  change('Value', 'local-fixture');
}

describe('Parameter Store forms', () => {
  it('F1 opens routed forms from the list and detail and starts editing with no value', async () => {
    const { where } = open(PARAMETERS_PATH);
    const entry = await screen.findByRole('link', { name: 'Create parameter' });
    expect(entry).toHaveAttribute('href', PARAMETER_CREATE_PATH);
    fireEvent.click(entry);
    await visibleHeading('Create parameter');
    expect(where()).toBe(PARAMETER_CREATE_PATH);
    const crumb = (index: number) => ui.findBreadcrumbGroup()?.findBreadcrumbLink(index)?.getElement();
    for (const [index, label] of ['EmuForge', 'AWS', 'Systems Manager', 'Parameter Store'].entries()) {
      expect(crumb(index + 1)).toHaveTextContent(label);
      expect(crumb(index + 1)).toBeVisible();
    }
    expect(crumb(5)).toHaveTextContent('Create parameter');
    fireEvent.click(formButton('Cancel'));
    fireEvent.click(await screen.findByRole('link', { name: NAME }));
    await visibleHeading('Parameter details');
    const edit = screen.getByRole('link', { name: 'Edit parameter' });
    expect(edit).toHaveAttribute('href', parameterEditPath(NAME));
    fireEvent.click(edit);
    await waitFor(() => expect(field('New value')).toHaveValue(''));
    expect(field('New value')).toHaveAccessibleDescription(
      /Leave it empty to keep the present value\. Saving creates a new version\./,
    );
    expect(where()).toBe(parameterEditPath(NAME));
    expect(crumb(5)).toHaveTextContent(NAME);
    expect(crumb(5)).toHaveAttribute('href', parameterPath(NAME));
    expect(crumb(6)).toHaveTextContent('Edit parameter');
    expect(describeParameters).toHaveBeenLastCalledWith({ ParameterFilters: FILTERS });
    expect(field('Description')).toHaveValue(PARAMETER.Description);
    expect(requests.every((operation) => operation === 'DescribeParameters')).toBe(true);
  });

  it.each([
    ['String', 'literal value ', undefined],
    ['StringList', 'one,two,three', undefined],
    ['SecureString', 'default key\nvalue', undefined],
    ['SecureString', 'custom key value', OTHER_KEY.id],
  ])('F2 creates %s with its original value and requested settings (%s)', async (type, value, key) => {
    open(PARAMETER_CREATE_PATH);
    change('Name', NAME);
    if (type !== 'String') select('Type', type);
    change('Value', value);
    const advanced = key !== undefined;
    if (advanced) {
      await choose('KMS key', keyArn(key));
      change('Description', 'Service setting');
      change('Allowed pattern', '.*');
      select('Tier', 'Advanced');
      change('Parameter policies', JSON.stringify([POLICY], null, 2));
    } else if (type === 'SecureString') {
      expect(shown('KMS key')).toHaveTextContent('Default key');
    }
    fireEvent.click(create());
    await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
    expect(putParameter).toHaveBeenCalledWith({
      Name: NAME,
      Type: type,
      Value: value,
      Tier: advanced ? 'Advanced' : 'Standard',
      Overwrite: false,
      ...(advanced
        ? {
            KeyId: keyArn(key),
            Description: 'Service setting',
            AllowedPattern: '.*',
            Policies: JSON.stringify([POLICY]),
          }
        : {}),
    });
    await visibleHeading('Parameter details');
  });

  it('F3 reveals the first invalid create input and preserves the draft without sending it', () => {
    open(PARAMETER_CREATE_PATH);
    const revealName = vi.fn();
    Object.defineProperty(field('Name'), 'scrollIntoView', { value: revealName });
    fireEvent.click(create());
    expect(fieldError('Name')).toHaveTextContent('Enter a parameter name.');
    expect(fieldError('Value')).toHaveTextContent('Enter a parameter value.');
    expect(revealName).toHaveBeenCalledWith({ block: 'center' });
    expect(field('Name')).toHaveFocus();
    expect(field('Name')).toHaveAccessibleDescription(/Enter a parameter name\./);
    expect(putParameter).not.toHaveBeenCalled();
    fillCreate();
    expect(formField('Tier')?.findDescription()?.getElement()).toHaveTextContent(
      'Choose Advanced or Intelligent-Tiering to configure parameter policies.',
    );
    select('Tier', 'Advanced');
    for (const text of ['[', '{}', '"policy"', '["policy"]']) {
      change('Parameter policies', text);
      fireEvent.click(create());
      expect(fieldError('Parameter policies')).toHaveTextContent('Enter a JSON array of policy objects.');
      expect(field('Parameter policies')).toHaveFocus();
      expect(field('Parameter policies')).toHaveAccessibleDescription(/Enter a JSON array of policy objects\./);
      expect(field('Parameter policies')).toHaveValue(text);
      expect(field('Value')).toHaveValue('local-fixture');
      expect(putParameter).not.toHaveBeenCalled();
    }
  });

  it('reveals New value on invalid edit submit and preserves the settings draft', async () => {
    await openEdit();
    change('Description', 'Edited description');
    change('Parameter policies', '[');
    change('New value', 'a'.repeat(8193));
    const value = field('New value');
    const revealValue = vi.fn();
    Object.defineProperty(value, 'scrollIntoView', { value: revealValue });
    save().focus();
    fireEvent.click(save());
    expect(revealValue).toHaveBeenCalledWith({ block: 'center' });
    expect(value).toHaveFocus();
    expect(fieldError('New value')).toHaveTextContent('Up to 8192 characters.');
    expect(value).toHaveAccessibleDescription(/Up to 8192 characters\./);
    expect(field('Description')).toHaveValue('Edited description');
    expect(field('Parameter policies')).toHaveValue('[');
    expect(requests).toEqual(['DescribeParameters']);
  });

  it('F4 keeps or discards edits and returns immediately from an unchanged form', async () => {
    const { where } = await openEdit();
    change('Description', 'Edited description');
    fireEvent.click(formButton('Cancel'));
    fireEvent.click(await discardButton('Keep editing'));
    expect(field('Description')).toHaveValue('Edited description');
    fireEvent.click(formButton('Cancel'));
    fireEvent.click(await discardButton('Discard'));
    await visibleHeading('Parameter details');
    expect(where()).toBe(parameterPath(NAME));
    fireEvent.click(screen.getByRole('link', { name: 'Edit parameter' }));
    await waitFor(() => expect(field('New value')).toBeVisible());
    fireEvent.click(formButton('Cancel'));
    await visibleHeading('Parameter details');
    expect(ui.findModal()).toBeNull();
    expect(where()).toBe(parameterPath(NAME));
    expect(putParameter).not.toHaveBeenCalled();
  });

  it('F5 preserves the attempted name and value when creation encounters a duplicate', async () => {
    putParameter.mockImplementation(() =>
      answer({ __type: 'ParameterAlreadyExists', message: 'This parameter name already exists.' }, 400),
    );
    const { where } = open(PARAMETER_CREATE_PATH);
    fillCreate();
    fireEvent.click(create());
    await waitFor(() => expect(alertContent()).toHaveTextContent('This parameter name already exists.'));
    expect(field('Name')).toHaveValue(NAME);
    expect(field('Value')).toHaveValue('local-fixture');
    expect(putParameter).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ Overwrite: false }));
    expect(where()).toBe(PARAMETER_CREATE_PATH);
    expect(notifications()).toHaveLength(0);
  });

  it('F6 saves changed settings and shows the fresh metadata with the next version', async () => {
    const description = 'Updated application password';
    putParameter.mockImplementation(() => {
      describeParameters.mockImplementation(() =>
        answer({
          Parameters: [
            {
              ...PARAMETER,
              Version: 2,
              Description: description,
              AllowedPattern: '[a-z0-9]+',
              Policies: [{ PolicyText: JSON.stringify(NEXT_POLICY), PolicyType: NEXT_POLICY.Type }],
            },
          ],
        }),
      );
      return answer({ Version: 2, Tier: 'Advanced' });
    });
    const { where } = await openEdit();
    change('New value', 'newvalue2');
    change('Description', description);
    change('Allowed pattern', '[a-z0-9]+');
    change('Parameter policies', JSON.stringify([NEXT_POLICY], null, 2));
    fireEvent.click(save());
    await visibleHeading('Parameter details');
    expect(detailValue('Description')).toHaveTextContent(description);
    expect(detailValue('Version')).toHaveTextContent(/^2$/);
    expect(detailValue('Allowed pattern')).toHaveTextContent('[a-z0-9]+');
    expect(screen.getByText(JSON.stringify(NEXT_POLICY, null, 2), { normalizer: (text) => text })).toBeVisible();
    expect(where()).toBe(parameterPath(NAME));
    expect(putParameter).toHaveBeenCalledExactlyOnceWith({
      Name: NAME,
      Overwrite: true,
      Value: 'newvalue2',
      Description: description,
      AllowedPattern: '[a-z0-9]+',
      Policies: JSON.stringify([NEXT_POLICY]),
    });
  });

  it.each(['create', 'edit'])('F7 keeps the %s flash when detail settles before the refreshed list', async (mode) => {
    const editing = mode === 'edit';
    const list = pendingResponse();
    let written = false;
    describeParameters.mockImplementation(({ ParameterFilters }) => {
      if (written && ParameterFilters === undefined) return list.response;
      return answer({ Parameters: [{ ...PARAMETER, Version: written ? 2 : 1 }] });
    });
    putParameter.mockImplementation(() => {
      written = true;
      return answer({ Version: 2 });
    });
    const { where } = open(editing ? parameterEditPath(NAME) : PARAMETER_CREATE_PATH, true);
    await waitFor(() => expect(screen.getByLabelText('Observed listing')).toHaveTextContent(/^1$/));
    if (editing) change('New value', 'replacement');
    else fillCreate();
    fireEvent.click(editing ? save() : create());
    await visibleHeading('Parameter details');
    expect(where()).toBe(parameterPath(NAME));
    expect(detailValue('Version')).toHaveTextContent(/^2$/);
    expect(screen.getByLabelText('Observed listing')).toHaveTextContent('Pending');
    const message = `Parameter ${NAME} ${editing ? 'updated' : 'created'}.`;
    expect(success()).toHaveTextContent(message);
    await act(async () => list.resolve(answer({ Parameters: [{ ...PARAMETER, Version: 2 }] })));
    await waitFor(() => expect(screen.getByLabelText('Observed listing')).toHaveTextContent(/^2$/));
    expect(success()).toHaveTextContent(message);
    expect(putParameter).toHaveBeenCalledTimes(1);
  });

  it('F8 suppresses double submissions, permits retry on rejection and disables PutParameter on 501', async () => {
    const write = pendingResponse();
    putParameter
      .mockReturnValueOnce(write.response)
      .mockImplementationOnce(() => answer({ __type: 'NotImplemented' }, 501));
    open(PARAMETER_CREATE_PATH);
    fillCreate();
    const form = field('Name').form;
    if (!form) throw new Error('Missing parameter form');
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
    expect(create()).toBeDisabled();
    await act(async () =>
      write.resolve(answer({ __type: 'AccessDeniedException', message: 'Writes are denied.' }, 403)),
    );
    await waitFor(() => expect(alertContent()).toHaveTextContent('Writes are denied.'));
    expect(field('Value')).toHaveValue('local-fixture');
    expect(create()).toBeEnabled();
    fireEvent.click(create());
    await waitFor(() =>
      expect(alertContent()).toHaveTextContent('The emulator answered 501 Not Implemented for PutParameter.'),
    );
    expect(ui.findForm()?.findContent()?.findAlert()?.findHeader()?.getElement()).toHaveTextContent(
      'Not implemented by the emulator',
    );
    expect(create()).toBeDisabled();
    fireEvent.submit(form);
    expect(putParameter).toHaveBeenCalledTimes(2);
  });

  it('F9 has no save control when the exact name is missing at entry', async () => {
    describeParameters.mockImplementation(() => answer({ Parameters: [{ Name: `${NAME}-other` }] }));
    open(parameterEditPath(NAME));
    expect(await screen.findByText(isMissing)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to Parameter Store' })).toHaveAttribute('href', PARAMETERS_PATH);
    expect(ui.findForm()).toBeNull();
    expect(putParameter).not.toHaveBeenCalled();
  });

  it('F10 verifies every page before treating a parameter removed externally as missing', async () => {
    describeParameters
      .mockImplementationOnce(() => answer({ Parameters: [PARAMETER] }))
      .mockImplementationOnce(() => answer({ Parameters: [], NextToken: 'continue' }))
      .mockImplementationOnce(() => answer({ Parameters: [{ Name: `${NAME}-other` }] }));
    await openEdit();
    change('New value', 'replacement');
    fireEvent.click(save());
    expect(await screen.findByText(isMissing)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to Parameter Store' })).toBeVisible();
    expect(describeParameters.mock.calls).toEqual([
      [{ ParameterFilters: FILTERS }],
      [{ ParameterFilters: FILTERS }],
      [{ ParameterFilters: FILTERS, NextToken: 'continue' }],
    ]);
    expect(putParameter).not.toHaveBeenCalled();
    expect(notifications()).toHaveLength(0);
  });

  it('F11 preserves both policy objects in order and untouched writable metadata on a value-only edit', async () => {
    await openEdit();
    expect(JSON.parse(field('Parameter policies').value)).toEqual([POLICY, OTHER_POLICY]);
    change('New value', 'replacement');
    fireEvent.click(save());
    await visibleHeading('Parameter details');
    expect(putParameter).toHaveBeenCalledExactlyOnceWith({ Name: NAME, Overwrite: true, Value: 'replacement' });
  });

  it('F12 preserves input when preflight fails and retries from page one before writing', async () => {
    describeParameters
      .mockImplementationOnce(() => answer({ Parameters: [PARAMETER] }))
      .mockImplementationOnce(() => answer({ Parameters: [], NextToken: 'failed-token' }))
      .mockImplementationOnce(() =>
        answer({ __type: 'ValidationException', message: 'Failed to read the next page.' }, 400),
      )
      .mockImplementationOnce(() => answer({ Parameters: [], NextToken: 'retry-token' }))
      .mockImplementationOnce(() => answer({ Parameters: [PARAMETER] }));
    const { where } = await openEdit();
    change('New value', 'replacement');
    change('Description', 'Buffered description');
    fireEvent.click(save());
    await waitFor(() => expect(alertContent()).toHaveTextContent('Failed to read the next page.'));
    expect(field('New value')).toHaveValue('replacement');
    expect(field('Description')).toHaveValue('Buffered description');
    expect(putParameter).not.toHaveBeenCalled();
    expect(notifications()).toHaveLength(0);
    expect(where()).toBe(parameterEditPath(NAME));

    fireEvent.click(save());
    await visibleHeading('Parameter details');
    expect(describeParameters.mock.calls.slice(0, 5)).toEqual([
      [{ ParameterFilters: FILTERS }],
      [{ ParameterFilters: FILTERS }],
      [{ ParameterFilters: FILTERS, NextToken: 'failed-token' }],
      [{ ParameterFilters: FILTERS }],
      [{ ParameterFilters: FILTERS, NextToken: 'retry-token' }],
    ]);
    expect(requests.slice(0, 6)).toEqual([...Array<string>(5).fill('DescribeParameters'), 'PutParameter']);
    expect(putParameter).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        Name: NAME,
        Value: 'replacement',
        Description: 'Buffered description',
        Overwrite: true,
      }),
    );
  });

  it.each(DISCONNECTED)('retains the edit after a failed preflight and $kind', async (disconnected) => {
    const recovery = pendingResponse();
    const preflight = pendingResponse();
    describeParameters
      .mockImplementationOnce(() => answer({ Parameters: [PARAMETER] }))
      .mockImplementationOnce(() => answer({ Parameters: [], NextToken: 'failed-token' }))
      .mockImplementationOnce(() => answer({ __type: 'ValidationException', message: 'Preflight failed.' }, 400))
      .mockReturnValueOnce(recovery.response)
      .mockImplementationOnce(() => answer({ Parameters: [], NextToken: 'fresh-token' }))
      .mockReturnValueOnce(preflight.response);
    const { connect, where } = await openEdit();
    change('New value', 'replacement');
    change('Description', 'Buffered description');
    change('Allowed pattern', '[a-z0-9]+');
    change('Parameter policies', JSON.stringify([NEXT_POLICY], null, 2));
    const expectDraft = () => {
      expect(field('New value')).toHaveValue('replacement');
      expect(field('Description')).toHaveValue('Buffered description');
      expect(field('Allowed pattern')).toHaveValue('[a-z0-9]+');
      expect(field('Parameter policies')).toHaveValue(JSON.stringify([NEXT_POLICY], null, 2));
    };
    fireEvent.click(save());
    await waitFor(() => expect(alertContent()).toHaveTextContent('Preflight failed.'));

    connect(disconnected);
    expectDraft();
    expect(save()).toBeDisabled();
    fireEvent.submit(required(field('New value').form, 'edit form'));
    expect(describeParameters).toHaveBeenCalledTimes(3);
    expect(putParameter).not.toHaveBeenCalled();
    expect(notifications()).toHaveLength(0);
    expect(where()).toBe(parameterEditPath(NAME));

    connect({ ...CONNECTED, checkedAt: 3 });
    await waitFor(() => expect(describeParameters).toHaveBeenCalledTimes(4));
    expectDraft();
    expect(save()).toBeDisabled();
    await act(async () => recovery.resolve(answer({ Parameters: [PARAMETER] })));
    await waitFor(() => expect(save()).toBeEnabled());
    expectDraft();

    fireEvent.click(save());
    await waitFor(() => expect(describeParameters).toHaveBeenCalledTimes(6));
    expect(describeParameters.mock.calls).toEqual([
      [{ ParameterFilters: FILTERS }],
      [{ ParameterFilters: FILTERS }],
      [{ ParameterFilters: FILTERS, NextToken: 'failed-token' }],
      [{ ParameterFilters: FILTERS }],
      [{ ParameterFilters: FILTERS }],
      [{ ParameterFilters: FILTERS, NextToken: 'fresh-token' }],
    ]);
    expect(putParameter).not.toHaveBeenCalled();
    expect(notifications()).toHaveLength(0);
    await act(async () => preflight.resolve(answer({ Parameters: [{ ...PARAMETER, KeyId: 'alias/fresh-key' }] })));
    await visibleHeading('Parameter details');
    expect(putParameter).toHaveBeenCalledExactlyOnceWith({
      Name: NAME,
      Overwrite: true,
      Value: 'replacement',
      Description: 'Buffered description',
      AllowedPattern: '[a-z0-9]+',
      Policies: JSON.stringify([NEXT_POLICY]),
    });
    expect(requests.slice(0, 7)).toEqual([...Array<string>(6).fill('DescribeParameters'), 'PutParameter']);
  });

  it('reconciles changed metadata on the same target and uses the metadata shown during preflight', async () => {
    const recovered = {
      ...PARAMETER,
      Version: 2,
      KeyId: 'alias/recovered-key',
      Description: 'External description',
      AllowedPattern: '[0-9]+',
      Policies: [{ PolicyText: JSON.stringify(NEXT_POLICY) }],
    };
    const preflight = {
      ...recovered,
      Version: 3,
      KeyId: 'alias/preflight-key',
      AllowedPattern: '[A-Z]+',
      Policies: [{ PolicyText: JSON.stringify(OTHER_POLICY) }],
    };
    const write = pendingResponse();
    describeParameters
      .mockImplementationOnce(() => answer({ Parameters: [PARAMETER] }))
      .mockImplementationOnce(() => answer({ Parameters: [recovered] }))
      .mockImplementationOnce(() => answer({ Parameters: [preflight] }));
    putParameter.mockReturnValueOnce(write.response);
    const { connect } = await openEdit();
    change('New value', 'replacement');
    change('Description', 'Buffered description');
    expect(shown('KMS key')).toHaveTextContent('alias/app-key');

    connect(DISCONNECTED[0]);
    expect(save()).toBeDisabled();
    connect({ ...CONNECTED, checkedAt: 3 });
    await waitFor(() => expect(save()).toBeEnabled());
    expect(detailValue('Name')).toHaveTextContent(NAME);
    expect(detailValue('Type')).toHaveTextContent(recovered.Type);
    expect(formField('Tier')?.findDescription()?.getElement()).toHaveTextContent(
      'An Advanced parameter cannot go back to Standard.',
    );
    expect(detailValue('Data type')).toHaveTextContent(recovered.DataType);
    expect(shown('KMS key')).toHaveTextContent('alias/recovered-key');
    expect(field('Allowed pattern')).toHaveValue(recovered.AllowedPattern);
    expect(field('Parameter policies')).toHaveValue(JSON.stringify([NEXT_POLICY], null, 2));
    expect(field('Description')).toHaveValue('Buffered description');
    expect(field('New value')).toHaveValue('replacement');

    fireEvent.click(save());
    await waitFor(() =>
      expect(putParameter).toHaveBeenCalledExactlyOnceWith({
        Name: NAME,
        Overwrite: true,
        Value: 'replacement',
        Description: 'Buffered description',
      }),
    );
    expect(shown('KMS key')).toHaveTextContent(preflight.KeyId);
    expect(field('Allowed pattern')).toHaveValue(preflight.AllowedPattern);
    expect(field('Parameter policies')).toHaveValue(JSON.stringify([OTHER_POLICY], null, 2));
    expect(field('Description')).toHaveValue('Buffered description');
    expect(field('New value')).toHaveValue('replacement');
    expect(describeParameters.mock.calls).toEqual(Array.from({ length: 3 }, () => [{ ParameterFilters: FILTERS }]));
    await act(async () => write.resolve(answer({ Version: 4, Tier: 'Advanced' })));
    await visibleHeading('Parameter details');
  });

  it('keeps Retry visible and disabled when an open edit form gets a DescribeParameters 501 on retry', async () => {
    describeParameters
      .mockImplementationOnce(() => answer({ Parameters: [PARAMETER] }))
      .mockImplementationOnce(() => answer({ __type: 'ValidationException', message: 'Metadata read failed.' }, 400))
      .mockImplementationOnce(() => answer({ __type: 'NotImplemented' }, 501));
    const { connect, where } = await openEdit();
    change('New value', 'replacement');
    connect(DISCONNECTED[0]);
    connect({ ...CONNECTED, checkedAt: 3 });

    const retry = () => ui.findAllButtons().find((button) => button.getElement().textContent === 'Retry');
    await waitFor(() => expect(retry()?.getElement()).toBeEnabled());
    expect(screen.getByText('Metadata read failed.', { exact: false })).toBeVisible();
    required(retry(), 'Retry button').click();
    await waitFor(() => expect(retry()?.getElement()).toBeDisabled());
    expect(retry()?.getElement()).toBeVisible();
    const retryElement = required(retry(), 'disabled Retry button').getElement();
    const readFailure = ui
      .findAllContainers()
      .find((container) => container.findContent().getElement().contains(retryElement));
    const status = required(readFailure?.findContent().findStatusIndicator(), 'edit read-failure status').getElement();
    expect(status).toBeVisible();
    expect(status).toHaveTextContent('Not implemented by the emulator');
    expect(screen.getByText(/The emulator answered 501 Not Implemented for DescribeParameters/)).toBeVisible();
    required(retry(), 'disabled Retry button').click();
    expect(save()).toBeDisabled();
    fireEvent.submit(required(field('New value').form, 'edit form'));

    expect(field('New value')).toHaveValue('replacement');
    expect(field('Description')).toBeEnabled();
    expect(formButton('Cancel')).toBeEnabled();
    fireEvent.click(formButton('Cancel'));
    fireEvent.click(await discardButton('Keep editing'));
    expect(where()).toBe(parameterEditPath(NAME));
    expect(requests).toEqual(['DescribeParameters', 'DescribeParameters', 'DescribeParameters']);
    expect(putParameter).not.toHaveBeenCalled();
  });

  it('starts with a blank value and fresh metadata when the same name is on a different target', async () => {
    const { connect } = await openEdit();
    change('New value', 'local-replacement');
    change('Description', 'Local draft');
    connect(DISCONNECTED[0]);
    describeParameters.mockImplementation(() =>
      answer({ Parameters: [{ ...PARAMETER, Description: 'Other target description' }] }),
    );
    connect({ ...CONNECTED, checkedAt: 3, target: 'other' });
    await waitFor(() => expect(field('New value')).toHaveValue(''));
    expect(field('Description')).toHaveValue('Other target description');
    expect(requests).toEqual(['DescribeParameters', 'DescribeParameters']);
  });

  it('shows the missing state when the exact name is gone on reconnect', async () => {
    const { connect } = await openEdit();
    change('New value', 'replacement');
    connect(DISCONNECTED[1]);
    expect(save()).toBeDisabled();
    describeParameters.mockImplementation(() => answer({ Parameters: [{ Name: `${NAME}-other` }] }));
    connect({ ...CONNECTED, checkedAt: 3 });
    expect(await screen.findByText(isMissing)).toBeVisible();
    expect(ui.findForm()).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to Parameter Store' })).toBeVisible();
    expect(putParameter).not.toHaveBeenCalled();
  });

  describe('create (issue 679, P1)', () => {
    const createdWith = () => {
      expect(putParameter).toHaveBeenCalledTimes(1);
      return putParameter.mock.calls[0]?.[0];
    };
    const optionDescription = (label: string, value: string) =>
      selectField(label).findDropdown().findOptionByValue(value)?.findDescription()?.getElement();

    it('P1 offers the key field for SecureString only, "Default key" first, from the symmetric enabled keys', async () => {
      open(PARAMETER_CREATE_PATH);
      expect(formField('KMS key')).toBeUndefined();
      select('Type', 'StringList');
      expect(formField('KMS key')).toBeUndefined();
      select('Type', 'SecureString');
      expect(formField('KMS key')?.findDescription()?.getElement()).toHaveTextContent(
        'Only enabled symmetric keys can encrypt a parameter in the emulator.',
      );
      expect(shown('KMS key')).toHaveTextContent('Default key');
      expect(reads).toEqual([]);
      act(() => selectField('KMS key').openDropdown());
      await waitFor(() =>
        expect(selectField('KMS key').findDropdown().findOptionByValue(keyArn(APP_KEY.id))).not.toBeNull(),
      );
      const dropdown = selectField('KMS key').findDropdown();
      expect(dropdown.findOptions().map((option) => option.getElement().getAttribute('data-value'))).toEqual([
        '',
        keyArn(APP_KEY.id),
        keyArn(OTHER_KEY.id),
      ]);
      expect(optionDescription('KMS key', '')).toHaveTextContent(
        'No key is sent. The parameter reports the key alias/aws/ssm.',
      );
    });

    it('P1 holds the key and image choices while the save is pending', async () => {
      const write = pendingResponse();
      putParameter.mockReturnValueOnce(write.response);
      open(PARAMETER_CREATE_PATH);
      fillCreate();
      select('Type', 'SecureString');
      fireEvent.click(create());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(formField('KMS key')?.getElement()).toHaveTextContent('The parameter is being saved.');
      act(() => selectField('KMS key').openDropdown());
      await waitFor(() =>
        expect(selectField('KMS key').findDropdown().findOptionByValue(keyArn(APP_KEY.id))).not.toBeNull(),
      );
      const option = selectField('KMS key')
        .findDropdown()
        .findOptionByValue(keyArn(APP_KEY.id))
        ?.getElement()
        .closest('[role="option"]');
      expect(option).toHaveAttribute('aria-disabled', 'true');
      await act(async () => write.resolve(answer({ Version: 1 })));
    });

    it('P1 holds the image choice while the save is pending', async () => {
      const write = pendingResponse();
      putParameter.mockReturnValueOnce(write.response);
      open(PARAMETER_CREATE_PATH);
      select('Data type', 'aws:ec2:image');
      change('Name', NAME);
      await choose('Value', 'ami-0001');
      fireEvent.click(create());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(formField('Value')?.getElement()).toHaveTextContent('The parameter is being saved.');
      act(() => selectField('Value').openDropdown());
      await waitFor(() => expect(selectField('Value').findDropdown().findOptionByValue('ami-0002')).not.toBeNull());
      const option = selectField('Value')
        .findDropdown()
        .findOptionByValue('ami-0002')
        ?.getElement()
        .closest('[role="option"]');
      expect(option).toHaveAttribute('aria-disabled', 'true');
      await act(async () => write.resolve(answer({ Version: 1 })));
    });

    it('P1 sends no KeyId for "Default key"', async () => {
      open(PARAMETER_CREATE_PATH);
      fillCreate();
      select('Type', 'SecureString');
      fireEvent.click(create());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(createdWith()).not.toHaveProperty('KeyId');
    });

    it('P1 sends the ARN of a key chosen', async () => {
      open(PARAMETER_CREATE_PATH);
      fillCreate();
      select('Type', 'SecureString');
      await choose('KMS key', keyArn(APP_KEY.id));
      fireEvent.click(create());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(createdWith()).toHaveProperty('KeyId', keyArn(APP_KEY.id));
    });

    it('P1 describes the type options', () => {
      open(PARAMETER_CREATE_PATH);
      act(() => selectField('Type').openDropdown());
      expect(optionDescription('Type', 'String')).toHaveTextContent('Text, stored as given.');
      expect(optionDescription('Type', 'StringList')).toHaveTextContent('Values separated by commas.');
      expect(optionDescription('Type', 'SecureString')).toHaveTextContent('Text encrypted with a KMS key.');
    });

    it('P1 offers the three tiers described, and policies on Advanced and Intelligent-Tiering only', () => {
      open(PARAMETER_CREATE_PATH);
      expect(formField('Parameter policies')).toBeUndefined();
      act(() => selectField('Tier').openDropdown());
      expect(optionDescription('Tier', 'Standard')).toHaveTextContent('Values up to 4096 characters. No policies.');
      expect(optionDescription('Tier', 'Advanced')).toHaveTextContent('Values up to 8192 characters, with policies.');
      expect(optionDescription('Tier', 'Intelligent-Tiering')).toHaveTextContent(
        'The emulator stores Standard, or Advanced when the value or policies need it.',
      );
      expect(selectField('Tier').findDropdown().findOptions()).toHaveLength(3);
      act(() => selectField('Tier').selectOptionByValue('Intelligent-Tiering'));
      expect(formField('Parameter policies')).toBeDefined();
      select('Tier', 'Advanced');
      expect(formField('Parameter policies')).toBeDefined();
      select('Tier', 'Standard');
      expect(formField('Parameter policies')).toBeUndefined();
    });

    it.each([
      ['Standard', 4097, 'Up to 4096 characters.'],
      ['Advanced', 8193, 'Up to 8192 characters.'],
      ['Intelligent-Tiering', 8193, 'Up to 8192 characters.'],
    ])('P1 refuses a value over the limit of %s', (tier, length, message) => {
      open(PARAMETER_CREATE_PATH);
      change('Name', NAME);
      select('Tier', tier);
      change('Value', 'a'.repeat(length));
      expect(formField('Value')?.findConstraint()?.getElement()).toHaveTextContent(
        `Up to ${tier === 'Standard' ? '4096' : '8192'} characters.`,
      );
      fireEvent.click(create());
      expect(fieldError('Value')).toHaveTextContent(message);
      expect(field('Value')).toHaveFocus();
      expect(putParameter).not.toHaveBeenCalled();
    });

    it.each([
      ['Standard', 4096],
      ['Advanced', 8192],
    ])('P1 sends a value of the limit of %s', async (tier, length) => {
      open(PARAMETER_CREATE_PATH);
      change('Name', NAME);
      select('Tier', tier);
      change('Value', 'a'.repeat(length));
      fireEvent.click(create());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(createdWith()).toMatchObject({ Tier: tier, Value: 'a'.repeat(length) });
    });

    it.each(['a b', 'aws-x', 'SSM/x', '/aws/x'])('P1 refuses the name %s before any request', (name) => {
      open(PARAMETER_CREATE_PATH);
      change('Name', name);
      change('Value', 'value');
      fireEvent.click(create());
      expect(fieldError('Name')).toHaveTextContent('No spaces. Cannot begin with aws or ssm.');
      expect(formField('Name')?.findConstraint()?.getElement()).toHaveTextContent(
        'No spaces. Cannot begin with aws or ssm.',
      );
      expect(field('Name')).toHaveFocus();
      expect(putParameter).not.toHaveBeenCalled();
      expect(requests).toEqual([]);
    });

    it('P1 offers the data type for String only and the images of the emulator for aws:ec2:image', async () => {
      open(PARAMETER_CREATE_PATH);
      expect(shown('Data type')).toHaveTextContent('text');
      act(() => selectField('Data type').openDropdown());
      expect(optionDescription('Data type', 'text')).toHaveTextContent('Any text.');
      expect(optionDescription('Data type', 'aws:ec2:image')).toHaveTextContent(
        'The value is an image the emulator holds.',
      );
      act(() => selectField('Data type').selectOptionByValue('aws:ec2:image'));
      expect(reads).toEqual([]);
      change('Name', NAME);
      act(() => selectField('Value').openDropdown());
      await waitFor(() => expect(selectField('Value').findDropdown().findOptionByValue('ami-0001')).not.toBeNull());
      expect(optionDescription('Value', 'ami-0001')).toHaveTextContent('base-image · The base image');
      expect(optionDescription('Value', 'ami-0002')).toHaveTextContent('other-image · Another image');
      expect(describeImages.mock.calls[0]?.[0].get('Owner.1')).toBe('amazon');
      act(() => selectField('Value').selectOptionByValue('ami-0001'));
      fireEvent.click(create());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(createdWith()).toEqual({
        Name: NAME,
        Type: 'String',
        Value: 'ami-0001',
        Tier: 'Standard',
        DataType: 'aws:ec2:image',
        Overwrite: false,
      });
    });

    it('P1 offers no data type for StringList', () => {
      open(PARAMETER_CREATE_PATH);
      select('Type', 'StringList');
      expect(formField('Data type')).toBeUndefined();
    });

    it('P1 sends no DataType for text', async () => {
      open(PARAMETER_CREATE_PATH);
      fillCreate();
      fireEvent.click(create());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(createdWith()).not.toHaveProperty('DataType');
    });

    it('P1 asks for an image when none is chosen', () => {
      open(PARAMETER_CREATE_PATH);
      change('Name', NAME);
      select('Data type', 'aws:ec2:image');
      fireEvent.click(create());
      expect(fieldError('Value')).toHaveTextContent('Choose an image.');
      expect(selectField('Value').findTrigger().getElement()).toHaveFocus();
      expect(putParameter).not.toHaveBeenCalled();
    });

    it('P1 keeps the value field text when the image read answers after the data type is set back to text (order)', async () => {
      const read = pendingResponse();
      describeImages.mockReturnValueOnce(read.response);
      open(PARAMETER_CREATE_PATH);
      change('Name', NAME);
      select('Data type', 'aws:ec2:image');
      act(() => selectField('Value').openDropdown());
      await waitFor(() => expect(describeImages).toHaveBeenCalledTimes(1));
      select('Data type', 'text');
      await act(async () => read.resolve(imagesAnswer(IMAGES)));
      change('Value', 'typed value');
      expect(formField('Value')?.findControl()?.findSelect()).toBeNull();
      fireEvent.click(create());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(createdWith()).toMatchObject({ Value: 'typed value' });
      expect(createdWith()).not.toHaveProperty('DataType');
    });

    it('P1 shows "Not implemented by the emulator" with DescribeImages when the image read answers 501 (501)', async () => {
      describeImages.mockImplementation(() => new Response('', { status: 501 }));
      open(PARAMETER_CREATE_PATH);
      select('Data type', 'aws:ec2:image');
      act(() => selectField('Value').openDropdown());
      await waitFor(() =>
        expect(selectField('Value').findDropdown().getElement()).toHaveTextContent('Not implemented by the emulator'),
      );
      expect(selectField('Value').findDropdown().getElement()).toHaveTextContent('DescribeImages');
    });

    it('P1 sends a SecureString with the key, the tier Intelligent-Tiering and a tag together', async () => {
      open(PARAMETER_CREATE_PATH);
      fillCreate();
      select('Type', 'SecureString');
      await choose('KMS key', keyArn(APP_KEY.id));
      select('Tier', 'Intelligent-Tiering');
      fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
      fireEvent.change(screen.getByRole('textbox', { name: 'Key' }), { target: { value: 'team' } });
      fireEvent.change(screen.getByRole('textbox', { name: 'Value - optional' }), { target: { value: 'a' } });
      fireEvent.click(create());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(createdWith()).toMatchObject({
        Type: 'SecureString',
        KeyId: keyArn(APP_KEY.id),
        Tier: 'Intelligent-Tiering',
        Tags: [{ Key: 'team', Value: 'a' }],
      });
    });

    it('P1 sends the tags and refuses a key that begins aws:', async () => {
      open(PARAMETER_CREATE_PATH);
      fillCreate();
      fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
      fireEvent.change(screen.getByRole('textbox', { name: 'Key' }), { target: { value: 'aws:x' } });
      fireEvent.change(screen.getByRole('textbox', { name: 'Value - optional' }), { target: { value: 'v' } });
      fireEvent.click(create());
      expect(ui.findAttributeEditor()?.findRows()[0]?.findField(1)?.findError()?.getElement()).toHaveTextContent(
        'A key cannot begin with “aws:”.',
      );
      expect(screen.getByRole('textbox', { name: 'Key' })).toHaveFocus();
      expect(putParameter).not.toHaveBeenCalled();
      fireEvent.change(screen.getByRole('textbox', { name: 'Key' }), { target: { value: 'team' } });
      fireEvent.click(create());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(createdWith()).toMatchObject({ Tags: [{ Key: 'team', Value: 'v' }] });
    });
  });

  describe('edit (issue 679, P2)', () => {
    const STANDARD = { ...PARAMETER, Type: 'String', Tier: 'Standard', KeyId: undefined, Policies: undefined };
    const SECURE_STANDARD = { ...STANDARD, Type: 'SecureString', KeyId: 'alias/aws/ssm' };
    const reportedAs = (parameter: object) =>
      describeParameters.mockImplementation(() => answer({ Parameters: [parameter] }));
    const sent = () => {
      expect(putParameter).toHaveBeenCalledTimes(1);
      return putParameter.mock.calls[0]?.[0];
    };

    it('P2 saves a new value with Name, Value and Overwrite alone', async () => {
      await openEdit();
      change('New value', 'replacement');
      fireEvent.click(save());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(sent()).toEqual({ Name: NAME, Value: 'replacement', Overwrite: true });
    });

    it('P2 sends a changed description and an empty one to clear it', async () => {
      await openEdit();
      change('New value', 'replacement');
      change('Description', 'Another description');
      fireEvent.click(save());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(sent()).toEqual({ Name: NAME, Value: 'replacement', Overwrite: true, Description: 'Another description' });
      await visibleHeading('Parameter details');
      putParameter.mockClear();
      fireEvent.click(screen.getByRole('link', { name: 'Edit parameter' }));
      await waitFor(() => expect(field('New value')).toBeVisible());
      change('New value', 'replacement');
      change('Description', '');
      fireEvent.click(save());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(sent()).toMatchObject({ Description: '' });
    });

    it('P2 shows the present value of a String parameter beside Name, Type and Data type', async () => {
      reportedAs(STANDARD);
      await openEdit();
      await waitFor(() => expect(detailValue('Present value')).toHaveTextContent(PRESENT_VALUE));
      expect(detailValue('Type')).toHaveTextContent('String');
      expect(getParameter).toHaveBeenCalledExactlyOnceWith({ Name: NAME, WithDecryption: true });
      expect(field('New value')).toHaveValue('');
    });

    it('P2 shows the present value of a StringList parameter', async () => {
      reportedAs({ ...STANDARD, Type: 'StringList' });
      await openEdit();
      await waitFor(() => expect(detailValue('Present value')).toHaveTextContent(PRESENT_VALUE));
    });

    it('P2 says when the present value cannot be read', async () => {
      reportedAs(STANDARD);
      getParameter.mockImplementation(() => answer({ __type: 'NotImplemented' }, 501));
      await openEdit();
      await waitFor(() =>
        expect(detailValue('Present value')).toHaveTextContent('Not implemented by the emulator: GetParameter'),
      );
    });

    it("P2 shows a SecureString's value nowhere in the page and reads none on opening", async () => {
      await openEdit();
      await waitFor(() => expect(shown('KMS key')).toHaveTextContent('alias/app-key'));
      expect(detailValue('Present value')).toBeUndefined();
      expect(getParameter).not.toHaveBeenCalled();
      expect(document.body).not.toHaveTextContent(PRESENT_VALUE);
    });

    it('P2 keeps Save changes unavailable until something is changed', async () => {
      await openEdit();
      expect(save()).toBeDisabled();
      change('Description', 'Another description');
      expect(save()).toBeEnabled();
      change('Description', PARAMETER.Description);
      expect(save()).toBeDisabled();
      change('New value', 'typed');
      expect(save()).toBeEnabled();
      change('New value', '');
      await choose('KMS key', keyArn(OTHER_KEY.id));
      expect(save()).toBeEnabled();
      await choose('KMS key', keyArn(APP_KEY.id));
      expect(save()).toBeDisabled();
      expect(putParameter).not.toHaveBeenCalled();
    });

    it('P2 sends the present value read at the save when "New value" is left empty', async () => {
      await openEdit();
      change('Description', 'Another description');
      fireEvent.click(save());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(fieldError('New value')).toBeUndefined();
      expect(getParameter).toHaveBeenCalledExactlyOnceWith({ Name: NAME, WithDecryption: true });
      expect(requests.slice(0, 4)).toEqual([
        'DescribeParameters',
        'DescribeParameters',
        'GetParameter',
        'PutParameter',
      ]);
      expect(sent()).toEqual({
        Name: NAME,
        Value: PRESENT_VALUE,
        Overwrite: true,
        Description: 'Another description',
      });
    });

    it('P2 keeps the present value of a SecureString out of the page when its key is changed', async () => {
      await openEdit();
      await choose('KMS key', keyArn(OTHER_KEY.id));
      const write = pendingResponse();
      putParameter.mockReturnValueOnce(write.response);
      fireEvent.click(save());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(sent()).toEqual({ Name: NAME, Value: PRESENT_VALUE, Overwrite: true, KeyId: keyArn(OTHER_KEY.id) });
      expect(document.body).not.toHaveTextContent(PRESENT_VALUE);
      expect(field('New value')).toHaveValue('');
      await act(async () => write.resolve(answer({ Version: 2 })));
    });

    it('P2 sends a typed value without reading the present one', async () => {
      await openEdit();
      change('New value', 'typed');
      fireEvent.click(save());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(getParameter).not.toHaveBeenCalled();
    });

    it('P2 shows a GetParameter 501 and sends nothing', async () => {
      getParameter.mockImplementation(() => answer({ __type: 'NotImplemented' }, 501));
      await openEdit();
      change('Description', 'Another description');
      fireEvent.click(save());
      await waitFor(() =>
        expect(alertContent()).toHaveTextContent('The emulator answered 501 Not Implemented for GetParameter.'),
      );
      expect(putParameter).not.toHaveBeenCalled();
      expect(save()).toBeEnabled();
    });

    it('P2 makes the tier a choice on a Standard parameter, starting on Standard', async () => {
      reportedAs(STANDARD);
      await openEdit();
      expect(shown('Tier')).toHaveTextContent('Standard');
      expect(formField('Parameter policies')).toBeUndefined();
      select('Tier', 'Advanced');
      change('New value', 'replacement');
      fireEvent.click(save());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(sent()).toEqual({ Name: NAME, Value: 'replacement', Overwrite: true, Tier: 'Advanced' });
    });

    it('P2 shows the tier of an Advanced parameter read-only with its sentence', async () => {
      await openEdit();
      expect(formField('Tier')?.findDescription()?.getElement()).toHaveTextContent(
        'An Advanced parameter cannot go back to Standard.',
      );
      expect(formField('Tier')?.findControl()?.findSelect()).toBeNull();
    });

    it('P2 starts a SecureString parameter on "Default key" when it reports alias/aws/ssm', async () => {
      reportedAs(SECURE_STANDARD);
      await openEdit();
      expect(shown('KMS key')).toHaveTextContent('Default key');
    });

    it('P2 starts on the option of the listed key', async () => {
      await openEdit();
      await waitFor(() => expect(shown('KMS key')).toHaveTextContent('alias/app-key'));
      await waitFor(() => expect(shown('KMS key')).not.toHaveTextContent("Not in the emulator's list"));
    });

    it('P2 starts on the reported value with "Not in the emulator\'s list" when no listed key is it', async () => {
      reportedAs({ ...PARAMETER, KeyId: 'alias/gone-key' });
      await openEdit();
      await waitFor(() => expect(shown('KMS key')).toHaveTextContent("Not in the emulator's list"));
      expect(shown('KMS key')).toHaveTextContent('alias/gone-key');
      change('New value', 'replacement');
      fireEvent.click(save());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(sent()).not.toHaveProperty('KeyId');
    });

    it('P2 sends alias/aws/ssm for "Default key" chosen from a key, with its sentence', async () => {
      await openEdit();
      await waitFor(() => expect(shown('KMS key')).toHaveTextContent('alias/app-key'));
      act(() => selectField('KMS key').openDropdown());
      await waitFor(() => expect(selectField('KMS key').findDropdown().findOptionByValue('')).not.toBeNull());
      expect(
        selectField('KMS key').findDropdown().findOptionByValue('')?.findDescription()?.getElement(),
      ).toHaveTextContent('The parameter is set back to its default key, alias/aws/ssm.');
      act(() => selectField('KMS key').selectOptionByValue(''));
      change('New value', 'replacement');
      fireEvent.click(save());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(sent()).toEqual({ Name: NAME, Value: 'replacement', Overwrite: true, KeyId: 'alias/aws/ssm' });
    });

    it('P2 sends the ARN of another key chosen', async () => {
      await openEdit();
      await choose('KMS key', keyArn(OTHER_KEY.id));
      change('New value', 'replacement');
      fireEvent.click(save());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(sent()).toEqual({ Name: NAME, Value: 'replacement', Overwrite: true, KeyId: keyArn(OTHER_KEY.id) });
    });

    it('P2 sends nothing for the key when it is chosen again as it started', async () => {
      await openEdit();
      await waitFor(() => expect(shown('KMS key')).toHaveTextContent('alias/app-key'));
      await choose('KMS key', keyArn(OTHER_KEY.id));
      await choose('KMS key', keyArn(APP_KEY.id));
      change('New value', 'replacement');
      fireEvent.click(save());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(sent()).not.toHaveProperty('KeyId');
    });

    it('P2 shows the policies of an Intelligent-Tiering choice and sends [] when they are cleared', async () => {
      reportedAs({ ...PARAMETER, Tier: 'Intelligent-Tiering' });
      await openEdit();
      expect(shown('Tier')).toHaveTextContent('Intelligent-Tiering');
      expect(JSON.parse(field('Parameter policies').value)).toEqual([POLICY, OTHER_POLICY]);
      change('Parameter policies', '');
      change('New value', 'replacement');
      fireEvent.click(save());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      expect(sent()).toEqual({ Name: NAME, Value: 'replacement', Overwrite: true, Policies: '[]' });
    });

    it('P2 shows policies when a Standard parameter is given another tier', async () => {
      reportedAs(STANDARD);
      await openEdit();
      select('Tier', 'Intelligent-Tiering');
      expect(formField('Parameter policies')).toBeDefined();
    });

    it('P2 limits the value to the tier chosen', async () => {
      reportedAs(STANDARD);
      await openEdit();
      change('New value', 'a'.repeat(4097));
      fireEvent.click(save());
      expect(fieldError('New value')).toHaveTextContent('Up to 4096 characters.');
      select('Tier', 'Advanced');
      fireEvent.click(save());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
    });

    it('P2 never sends Type, DataType or Tags', async () => {
      reportedAs({ ...PARAMETER, DataType: 'aws:ec2:image' });
      await openEdit();
      expect(formField('Tags - optional')).toBeUndefined();
      expect(screen.queryByRole('button', { name: 'Add tag' })).toBeNull();
      change('New value', 'replacement');
      change('Description', 'Changed');
      change('Allowed pattern', '.*');
      await choose('KMS key', keyArn(OTHER_KEY.id));
      change('Parameter policies', '[]');
      fireEvent.click(save());
      await waitFor(() => expect(putParameter).toHaveBeenCalledTimes(1));
      const input = sent();
      for (const member of ['Type', 'DataType', 'Tags']) expect(input).not.toHaveProperty(member);
    });
  });
});
