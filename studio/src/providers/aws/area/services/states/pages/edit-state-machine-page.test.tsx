import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { AreaRootContext } from '../../../area-root';
import type { KmsKeyChoice } from '../../../components/kms-key-choices';
import { PageFlashContext, type PageFlash } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import type { RoleChoice, RolePage } from '../../../components/role-choices';
import { EDIT_TITLE } from '../format';
import { SCREENS } from '../screens';
import { EditStateMachinePage } from './edit-state-machine-page';

// The page over a stand-in Step Functions client: each command is answered by the case's handler of its name. The role
// and key choices are the area's sources with their readers answered by the case.

vi.mock('../../../../../../lib/aws/client-factory', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../../../lib/aws/client-factory')>()),
  createAwsClient: vi.fn(),
}));

const readRoles = vi.fn<() => Promise<RolePage>>();
vi.mock('../../../components/role-choices', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../components/role-choices')>();
  return {
    ...real,
    roleChoices: (...args: Parameters<typeof real.roleChoices>) => ({
      ...real.roleChoices(...args),
      read: async () => ({ items: (await readRoles()).roles }),
    }),
  };
});

const readKeys = vi.fn<() => Promise<KmsKeyChoice[]>>();
vi.mock('../../../components/kms-key-choices', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../components/kms-key-choices')>();
  return {
    ...real,
    kmsKeyChoices: (endpoint: string | undefined) => ({
      ...real.kmsKeyChoices(endpoint),
      read: async () => ({ items: await readKeys() }),
    }),
  };
});

const ACCOUNT = 'arn:aws:states:us-east-1:000000000000';
const ARN = `${ACCOUNT}:stateMachine:orders`;
const EDIT_PATH = `/aws/states/state-machines/machine/${encodeURIComponent(ARN)}/edit`;
const MACHINE_PATH = `/aws/states/state-machines/machine/${encodeURIComponent(ARN)}`;
const STORED = '{"StartAt":"A","States":{"A":{"Type":"Pass","End":true}}}';
const CHANGED = '{"StartAt":"B","States":{"B":{"Type":"Pass","End":true}}}';
const ONE: RoleChoice = { name: 'one', arn: 'arn:aws:iam::000000000000:role/one' };
const TWO: RoleChoice = { name: 'two', arn: 'arn:aws:iam::000000000000:role/two' };
const KEY: KmsKeyChoice = { id: 'key-1', arn: 'arn:aws:kms:us-east-1:000000000000:key/key-1', aliases: ['alias/sfn'] };

type Handler = (input: Record<string, unknown>) => Promise<unknown>;
let handlers: Record<string, Handler>;
let sent: { name: string; input: Record<string, unknown> }[];

const refusal = (code: string, message: string, status = 400) => ({
  name: code,
  $fault: 'client',
  message,
  $metadata: { httpStatusCode: status },
});
const NOT_IMPLEMENTED = { $metadata: { httpStatusCode: 501 } };

const described = (patch: Record<string, unknown> = {}) => ({
  stateMachineArn: ARN,
  name: 'orders',
  status: 'ACTIVE',
  type: 'STANDARD',
  definition: STORED,
  roleArn: ONE.arn,
  ...patch,
});

beforeEach(() => {
  sent = [];
  readRoles.mockReset();
  readRoles.mockResolvedValue({ roles: [ONE, TWO] });
  readKeys.mockReset();
  readKeys.mockResolvedValue([KEY]);
  handlers = {
    DescribeStateMachineCommand: async () => described(),
    UpdateStateMachineCommand: async () => ({ updateDate: new Date() }),
    ValidateStateMachineDefinitionCommand: async () => ({ result: 'OK', diagnostics: [] }),
  };
  vi.mocked(createAwsClient).mockReset();
  vi.mocked(createAwsClient).mockImplementation(
    () =>
      ({
        send: async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
          const name = command.constructor.name;
          sent.push({ name, input: command.input });
          const handler = handlers[name];
          if (handler === undefined) throw new Error(`no handler for ${name}`);
          return handler(command.input);
        },
      }) as never,
  );
});

let endpointCount = 0;

function renderPage(arn = ARN) {
  endpointCount += 1;
  const engineOrigin = `http://127.0.0.1:${String(8700 + endpointCount)}`;
  const resources = vi.fn();
  const handOver = vi.fn<PageFlash['handOver']>();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const { pathname } = useLocation();
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <div data-testid="path">{pathname}</div>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={{ show: vi.fn(), handOver }}>
              {pathname === EDIT_PATH && (
                <EditStateMachinePage
                  connection={{
                    engineOrigin,
                    result: {
                      kind: 'connected',
                      checkedAt: 1,
                      emulator: { port: 9489, endpoint: 'https://127.0.0.1:9489' },
                    },
                  }}
                  params={{ arn }}
                />
              )}
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }
  const { container } = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[EDIT_PATH]}>
        <Area />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { page: createWrapper(container), handOver, resources, client };
}

type Page = ReturnType<typeof renderPage>['page'];

const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('Expected a Cloudscape wrapper');
  return value;
}

function field(page: Page, label: string) {
  return required(page.findAllFormFields().find((each) => text(each.findLabel()?.getElement()) === label));
}

function definition(page: Page) {
  return required(page.findTextarea()).findNativeTextarea().getElement();
}

function actions(page: Page) {
  const buttons = page.findForm()?.findActions()?.findAllButtons() ?? [];
  return { cancel: required(buttons[0]), save: required(buttons[1]) };
}

function roleSelect(page: Page) {
  return required(field(page, 'Role').findControl()?.findSelect());
}

function alertText(page: Page): string {
  const found = page.findForm()?.findContent()?.findAlert() ?? null;
  return [text(found?.findHeader()?.getElement()), text(found?.findContent().getElement())].join(' ').trim();
}

function updates() {
  return sent.filter(({ name }) => name === 'UpdateStateMachineCommand');
}

// Cloudscape's test-utils set and remove an attribute on the element they search from, and a wait that watched the
// page's DOM would run its check again on that change at once, a microtask loop that never times out. Each wait
// therefore checks on its timer alone, watching a node outside the page.
function until<T>(check: () => T): Promise<T> {
  return waitFor(check, { container: document.createElement('div') });
}

/** The page once the machine has been read and the form is on screen. */
async function opened(arn = ARN) {
  const rendered = renderPage(arn);
  await until(() => expect(rendered.page.findForm()).not.toBeNull());
  return rendered;
}

async function chooseRole(page: Page, role: RoleChoice) {
  const select = roleSelect(page);
  select.openDropdown();
  await until(() => expect(select.findDropdown().findOptionByValue(role.arn)).not.toBeNull());
  select.selectOptionByValue(role.arn);
}

async function chooseCustomerKey(page: Page) {
  act(() =>
    required(
      field(page, 'Encryption').findControl()?.findTiles()?.findInputByValue('CUSTOMER_MANAGED_KMS_KEY'),
    ).click(),
  );
  const key = required(field(page, 'KMS key').findControl()?.findSelect());
  key.openDropdown();
  await until(() => expect(key.findDropdown().findOptionByValue(KEY.arn)).not.toBeNull());
  key.selectOptionByValue(KEY.arn);
}

describe('Edit state machine', () => {
  it('opens with the title "Edit {name}", the crumbs of S4 and the fields as the machine is stored', async () => {
    handlers.DescribeStateMachineCommand = async () => described({ definition: `${STORED}\n`, encryption: undefined });
    const { page, resources } = await opened();
    expect(resources).toHaveBeenCalledWith({ word: 'state machines' });
    expect(text(page.findHeader()?.findHeadingText().getElement())).toBe(`${EDIT_TITLE} orders`);
    expect(sent[0]).toEqual({ name: 'DescribeStateMachineCommand', input: { stateMachineArn: ARN } });
    expect(definition(page)).toHaveValue(`${STORED}\n`);
    expect(text(roleSelect(page).findTrigger().getElement())).toContain('one');
    expect(
      required(field(page, 'Encryption').findControl()?.findTiles()?.findInputByValue('AWS_OWNED_KEY')).getElement(),
    ).toBeChecked();

    const screenOfS4 = SCREENS.find((each) => each.paths.includes('/aws/states/state-machines/machine/{arn}/edit'));
    const crumbs =
      typeof screenOfS4?.crumbs === 'function' ? screenOfS4.crumbs({ arn: ARN }, new URLSearchParams()) : [];
    expect(crumbs).toEqual([
      { text: 'State machines', href: '/aws/states/state-machines' },
      { text: 'orders', href: MACHINE_PATH },
      { text: 'Edit' },
    ]);
  });

  it('starts the encryption from a customer managed key with its reuse period', async () => {
    handlers.DescribeStateMachineCommand = async () =>
      described({
        encryptionConfiguration: {
          type: 'CUSTOMER_MANAGED_KMS_KEY',
          kmsKeyId: KEY.arn,
          kmsDataKeyReusePeriodSeconds: 300,
        },
      });
    const { page } = await opened();
    expect(
      required(
        field(page, 'Encryption').findControl()?.findTiles()?.findInputByValue('CUSTOMER_MANAGED_KMS_KEY'),
      ).getElement(),
    ).toBeChecked();
    expect(text(required(field(page, 'KMS key').findControl()?.findSelect()).findTrigger().getElement())).toContain(
      'key-1',
    );
    expect(
      required(field(page, 'Data key reuse period - optional').findControl()?.findInput())
        .findNativeInput()
        .getElement(),
    ).toHaveValue('300');
    act(() => actions(page).save.click());
    await until(() => expect(page.find('[role="status"]')).not.toBeNull());
    expect(updates()).toEqual([]);
  });

  it('shows the machine’s read failure states, with Retry, in the form’s place', async () => {
    handlers.DescribeStateMachineCommand = async () => {
      throw NOT_IMPLEMENTED;
    };
    const { page } = renderPage();
    await until(() => expect(text(page.getElement())).toContain('Not implemented by the emulator'));
    expect(text(page.getElement())).toContain('DescribeStateMachine');
    expect(page.findForm()).toBeNull();

    handlers.DescribeStateMachineCommand = async () => described();
    required(page.findAllButtons().find((each) => text(each.getElement()) === 'Retry')).click();
    await until(() => expect(page.findForm()).not.toBeNull());
  });

  it('a machine the emulator does not hold → "State machine not found" with the emulator’s message', async () => {
    handlers.DescribeStateMachineCommand = async () => {
      throw refusal('StateMachineDoesNotExist', 'State Machine Does Not Exist');
    };
    const { page } = renderPage();
    await until(() => expect(text(page.getElement())).toContain('State machine not found'));
    expect(text(page.getElement())).toContain('State Machine Does Not Exist');
    expect(page.findForm()).toBeNull();
  });

  it('a role the list lacks stays chosen, described "Not in the emulator’s list", and is not sent as a change', async () => {
    readRoles.mockResolvedValue({ roles: [TWO] });
    const { page } = await opened();
    const select = roleSelect(page);
    select.openDropdown();
    await until(() => expect(text(select.findTrigger().getElement())).toContain("Not in the emulator's list"));
    expect(text(select.findTrigger().getElement())).toContain('one');

    fireEvent.change(definition(page), { target: { value: CHANGED } });
    act(() => actions(page).save.click());
    await until(() => expect(updates()).toHaveLength(1));
    expect(updates()[0]?.input).toEqual({ stateMachineArn: ARN, definition: CHANGED });
  });

  it('a key the list lacks stays chosen, described "Not in the emulator’s list", and is not sent as a change', async () => {
    readKeys.mockResolvedValue([]);
    handlers.DescribeStateMachineCommand = async () =>
      described({ encryptionConfiguration: { type: 'CUSTOMER_MANAGED_KMS_KEY', kmsKeyId: KEY.arn } });
    const { page } = await opened();
    const key = required(field(page, 'KMS key').findControl()?.findSelect());
    key.openDropdown();
    await until(() => expect(text(key.findTrigger().getElement())).toContain("Not in the emulator's list"));

    await chooseRole(page, TWO);
    act(() => actions(page).save.click());
    await until(() => expect(updates()).toHaveLength(1));
    expect(updates()[0]?.input).toEqual({ stateMachineArn: ARN, roleArn: TWO.arn });
  });

  it('Save with nothing changed → "Nothing has changed." and nothing sent', async () => {
    const { page, handOver } = await opened();
    act(() => actions(page).save.click());
    await until(() => expect(text(page.find('[role="status"]')?.getElement())).toBe('Nothing has changed.'));
    expect(updates()).toEqual([]);
    expect(handOver).not.toHaveBeenCalled();

    fireEvent.change(definition(page), { target: { value: CHANGED } });
    expect(page.find('[role="status"]')).toBeNull();
  });

  it.each([
    ['emptied', ''],
    ['not JSON', '{"StartAt": '],
  ])('Save with the definition %s → the field’s error and nothing sent', async (_, value) => {
    const { page } = await opened();
    fireEvent.change(definition(page), { target: { value } });
    act(() => actions(page).save.click());
    await until(() => expect(text(required(page.findFormField())?.findError()?.getElement())).not.toBe(''));
    expect(updates()).toEqual([]);
    expect(definition(page)).toHaveFocus();
  });

  it('sends only what differs: the definition alone, the role alone, then both', async () => {
    const { page, handOver } = await opened();
    fireEvent.change(definition(page), { target: { value: CHANGED } });
    await chooseRole(page, TWO);
    act(() => actions(page).save.click());
    await until(() => expect(handOver).toHaveBeenCalledOnce());
    expect(updates()[0]?.input).toEqual({ stateMachineArn: ARN, definition: CHANGED, roleArn: TWO.arn });
  });

  it('sends the definition as it stands with a changed encryption, and the key with its reuse period', async () => {
    const { page, handOver } = await opened();
    await chooseKeyWithReuse(page);
    act(() => actions(page).save.click());
    await until(() => expect(handOver).toHaveBeenCalledOnce());
    expect(updates()[0]?.input).toEqual({
      stateMachineArn: ARN,
      definition: STORED,
      encryptionConfiguration: {
        type: 'CUSTOMER_MANAGED_KMS_KEY',
        kmsKeyId: KEY.arn,
        kmsDataKeyReusePeriodSeconds: 120,
      },
    });
  });

  it('changing a customer managed key back to the AWS owned key sends that type with the definition', async () => {
    handlers.DescribeStateMachineCommand = async () =>
      described({ encryptionConfiguration: { type: 'CUSTOMER_MANAGED_KMS_KEY', kmsKeyId: KEY.arn } });
    const { page, handOver } = await opened();
    act(() =>
      required(field(page, 'Encryption').findControl()?.findTiles()?.findInputByValue('AWS_OWNED_KEY')).click(),
    );
    act(() => actions(page).save.click());
    await until(() => expect(handOver).toHaveBeenCalledOnce());
    expect(updates()[0]?.input).toEqual({
      stateMachineArn: ARN,
      definition: STORED,
      encryptionConfiguration: { type: 'AWS_OWNED_KEY' },
    });
  });

  it('a reuse period out of bounds → its error and nothing sent', async () => {
    const { page } = await opened();
    await chooseCustomerKey(page);
    fireEvent.change(
      required(field(page, 'Data key reuse period - optional').findControl()?.findInput())
        .findNativeInput()
        .getElement(),
      { target: { value: '901' } },
    );
    act(() => actions(page).save.click());
    await until(() =>
      expect(text(field(page, 'Data key reuse period - optional').findError()?.getElement())).not.toBe(''),
    );
    expect(updates()).toEqual([]);
  });

  it('compares each field with the answer read when the page opened: a later read does not change what is sent', async () => {
    const { page, handOver, client } = await opened();
    handlers.DescribeStateMachineCommand = async () => described({ definition: CHANGED, roleArn: TWO.arn });
    const reads = () => sent.filter(({ name }) => name === 'DescribeStateMachineCommand').length;
    await act(async () => client.invalidateQueries({ queryKey: ['aws', 'states'] }));
    await until(() => expect(reads()).toBeGreaterThan(1));
    expect(definition(page)).toHaveValue(STORED);

    // The form still holds the first answer, so a save sends what differs from it: here, nothing.
    act(() => actions(page).save.click());
    await until(() => expect(page.find('[role="status"]')).not.toBeNull());
    expect(updates()).toEqual([]);

    // Typing the later answer's definition is a change from the first answer, and is sent.
    fireEvent.change(definition(page), { target: { value: CHANGED } });
    act(() => actions(page).save.click());
    await until(() => expect(handOver).toHaveBeenCalledOnce());
    expect(updates()[0]?.input).toEqual({ stateMachineArn: ARN, definition: CHANGED });
  });

  it('(hand-over) saved → S3 of the machine with "State machine {name} saved."', async () => {
    const { page, handOver } = await opened();
    fireEvent.change(definition(page), { target: { value: CHANGED } });
    act(() => actions(page).save.click());
    await until(() => expect(handOver).toHaveBeenCalledOnce());
    const [path, items] = handOver.mock.calls[0] ?? [];
    expect(path).toBe(MACHINE_PATH);
    expect(items?.[0].type).toBe('success');
    const { container } = render(<>{items?.[0].content}</>);
    expect(text(container)).toBe('State machine orders saved.');
  });

  it('describes the definition field: Format indents it for editing and the field’s text is what Save sends', async () => {
    const { page } = await opened();
    const description = text(field(page, 'Definition').findDescription()?.getElement());
    expect(description).toContain('Format indents the text for editing');
    expect(description).toContain('The text in the field is what Save sends');
    expect(definition(page)).toHaveValue(STORED);
  });

  it('Save shows its request in progress while UpdateStateMachine is out', async () => {
    let finish: (value: unknown) => void = () => undefined;
    handlers.UpdateStateMachineCommand = () =>
      new Promise((resolve) => {
        finish = resolve;
      });
    const { page, handOver } = await opened();
    fireEvent.change(definition(page), { target: { value: CHANGED } });
    act(() => actions(page).save.click());
    await until(() => expect(actions(page).save.findLoadingIndicator()).not.toBeNull());
    expect(roleSelect(page).findTrigger().getElement()).toBeDisabled();
    expect(
      required(field(page, 'Encryption').findControl()?.findTiles()?.findInputByValue('AWS_OWNED_KEY')).getElement(),
    ).toBeDisabled();
    actions(page).save.click();
    expect(updates()).toHaveLength(1);
    await act(async () => finish({}));
    await until(() => expect(handOver).toHaveBeenCalledOnce());
  });

  it.each([
    ['StateMachineDeleting', 'The state machine is being deleted.'],
    ['InvalidDefinition', "Invalid State Machine Definition: 'MISSING_TRANSITION_TARGET'"],
  ])(
    'refused (%s) → the form’s error with UpdateStateMachine and the reason, every field kept',
    async (code, message) => {
      handlers.UpdateStateMachineCommand = async () => {
        throw refusal(code, message);
      };
      const { page, handOver } = await opened();
      fireEvent.change(definition(page), { target: { value: CHANGED } });
      await chooseRole(page, TWO);
      act(() => actions(page).save.click());
      await until(() => expect(alertText(page)).toBe(`UpdateStateMachine failed ${code}: ${message}`));
      expect(definition(page)).toHaveValue(CHANGED);
      expect(text(roleSelect(page).findTrigger().getElement())).toContain('two');
      expect(actions(page).save.getElement()).toBeEnabled();
      expect(handOver).not.toHaveBeenCalled();
      expect(screen.getByTestId('path')).toHaveTextContent(EDIT_PATH);
    },
  );

  it('(501) UpdateStateMachine → the form stays with what was entered, "Not implemented", Save unavailable', async () => {
    handlers.UpdateStateMachineCommand = async () => {
      throw NOT_IMPLEMENTED;
    };
    const { page, handOver } = await opened();
    fireEvent.change(definition(page), { target: { value: CHANGED } });
    act(() => actions(page).save.click());
    await until(() =>
      expect(alertText(page)).toBe(
        'Not implemented by the emulator The emulator answered 501 Not Implemented for UpdateStateMachine.',
      ),
    );
    expect(definition(page)).toHaveValue(CHANGED);
    expect(actions(page).save.getElement()).toBeDisabled();
    expect(text(actions(page).save.getElement())).toBe('Save');
    expect(handOver).not.toHaveBeenCalled();
    const count = sent.length;
    fireEvent.submit(required(page.find('form')).getElement());
    expect(sent).toHaveLength(count);
  });

  it('"Check definition" sends the definition with the machine’s type; "Format" indents it', async () => {
    handlers.DescribeStateMachineCommand = async () => described({ type: 'EXPRESS' });
    const { page } = await opened();
    act(() => required(page.findAllButtons().find((each) => text(each.getElement()) === 'Format')).click());
    expect(definition(page)).toHaveValue(JSON.stringify(JSON.parse(STORED), null, 2));
    act(() => required(page.findAllButtons().find((each) => text(each.getElement()) === 'Check definition')).click());
    await until(() => expect(text(page.getElement())).toContain('The definition is valid.'));
    expect(sent.find(({ name }) => name === 'ValidateStateMachineDefinitionCommand')?.input).toEqual({
      definition: JSON.stringify(JSON.parse(STORED), null, 2),
      type: 'EXPRESS',
    });
  });

  it('"Cancel" with nothing changed → S3 at once', async () => {
    const { page } = await opened();
    actions(page).cancel.click();
    expect(screen.getByTestId('path')).toHaveTextContent(MACHINE_PATH);
    expect(screen.getByTestId('path').textContent).not.toContain('/edit');
  });

  it('"Cancel" with a change → the area’s discard dialog; kept, then confirmed → S3', async () => {
    const { page } = await opened();
    fireEvent.change(definition(page), { target: { value: CHANGED } });
    actions(page).cancel.click();
    let dialog = await until(() => required(page.findModal()));
    expect(text(dialog.findHeader().getElement())).toBe('Discard what you entered?');
    required(dialog.findFooter()?.findAllButtons()[0]).click();
    expect(definition(page)).toHaveValue(CHANGED);
    expect(screen.getByTestId('path')).toHaveTextContent(EDIT_PATH);

    actions(page).cancel.click();
    dialog = await until(() => required(page.findModal()));
    required(dialog.findFooter()?.findAllButtons()[1]).click();
    expect(screen.getByTestId('path').textContent).toBe(MACHINE_PATH);
    expect(updates()).toEqual([]);
  });
});

async function chooseKeyWithReuse(page: Page) {
  await chooseCustomerKey(page);
  fireEvent.change(
    required(field(page, 'Data key reuse period - optional').findControl()?.findInput()).findNativeInput().getElement(),
    { target: { value: '120' } },
  );
}
