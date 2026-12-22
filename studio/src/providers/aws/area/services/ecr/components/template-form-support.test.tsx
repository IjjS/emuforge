import {
  CreateRepositoryCreationTemplateCommand,
  DescribeRepositoryCreationTemplatesCommand,
  UpdateRepositoryCreationTemplateCommand,
  type ECRClient,
  type RepositoryCreationTemplate,
} from '@aws-sdk/client-ecr';
import type { ListRolesCommand } from '@aws-sdk/client-iam';
import type { DescribeKeyCommand, ListAliasesCommand, ListKeysCommand } from '@aws-sdk/client-kms';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef, useState } from 'react';
import { Link, MemoryRouter, useLocation } from 'react-router';
import { beforeEach, expect, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { AreaRootContext } from '../../../area-root';
import { PageFlashContext } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { useAreaFlash } from '../../../components/use-area-flash';
import { CreateTemplatePage } from '../pages/create-template-page';
import { EditTemplatePage } from '../pages/edit-template-page';
import type { StoredTemplate } from '../template-api';
import { CREATE_TEMPLATE_PATH, editTemplatePath, TEMPLATES_PATH } from '../template-paths';
import { useTemplate, useTemplatesListing } from '../template-queries';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

type Command =
  | CreateRepositoryCreationTemplateCommand
  | UpdateRepositoryCreationTemplateCommand
  | DescribeRepositoryCreationTemplatesCommand
  | ListRolesCommand
  | ListAliasesCommand
  | ListKeysCommand
  | DescribeKeyCommand;

export const ENDPOINT = 'http://127.0.0.1:8309';
export const OTHER_ENDPOINT = 'http://127.0.0.1:8319';
export const PREFIX = 'team/cache';
export const NEXT_PREFIX = 'new/prefix';
export const ROLE_ARN = 'arn:aws:iam::000000000000:role/held';
export const OTHER_ROLE_ARN = 'arn:aws:iam::000000000000:role/other';
export const KEY_ARN = 'arn:aws:kms:us-east-1:000000000000:key/held';
export const OTHER_KEY_ARN = 'arn:aws:kms:us-east-1:000000000000:key/other';

export const ROLE = { RoleName: 'held', Arn: ROLE_ARN, AssumeRolePolicyDocument: '[]' };
export const OTHER_ROLE = { RoleName: 'other', Arn: OTHER_ROLE_ARN };
export const KEY = { KeyId: 'held', KeyArn: KEY_ARN };
export const OTHER_KEY = { KeyId: 'other', KeyArn: OTHER_KEY_ARN };

export const HELD = {
  prefix: PREFIX,
  appliedFor: ['CREATE_ON_PUSH', 'REPLICATION', 'REPLICATION'],
  description: 'Existing description',
  imageTagMutability: 'IMMUTABLE',
  imageTagMutabilityExclusionFilters: [{ filterType: 'WILDCARD', filter: 'held-*' }],
  encryptionConfiguration: { encryptionType: 'KMS', kmsKey: KEY_ARN },
  customRoleArn: ROLE_ARN,
  repositoryPolicy: '  existing policy\nline two  ',
  lifecyclePolicy: '  existing lifecycle\nline two  ',
  resourceTags: [
    { Key: 'Team', Value: 'Local' },
    { Key: 'Empty', Value: '' },
  ],
} satisfies StoredTemplate;

type Send = (command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown>;

export const send = vi.fn<Send>();
export const sendOther = vi.fn<Send>();
export const sendChoices = vi.fn<Send>();

export function reply(...templates: RepositoryCreationTemplate[]) {
  return { repositoryCreationTemplates: templates };
}

export function keyMetadata(key = KEY) {
  return { KeyMetadata: { Arn: key.KeyArn, KeyState: 'Enabled', KeySpec: 'SYMMETRIC_DEFAULT' } };
}

export function storedRead(command: Command) {
  return command instanceof DescribeRepositoryCreationTemplatesCommand ? command.input.prefixes?.[0] : undefined;
}

beforeEach(() => {
  send.mockReset();
  sendOther.mockReset();
  sendChoices.mockReset();
  vi.mocked(createAwsClient).mockImplementation((client, { endpoint }) => {
    if (endpoint !== ENDPOINT && endpoint !== OTHER_ENDPOINT) throw new Error(`Unexpected endpoint: ${endpoint}`);
    const dispatch = client.name === 'ECRClient' ? (endpoint === ENDPOINT ? send : sendOther) : sendChoices;
    return { send: dispatch } as unknown as ECRClient;
  });
  send.mockImplementation((command) => {
    if (command instanceof DescribeRepositoryCreationTemplatesCommand) {
      return Promise.resolve(storedRead(command) === PREFIX ? reply(HELD) : reply());
    }
    const prefix = 'prefix' in command.input ? command.input.prefix : undefined;
    return Promise.resolve({ repositoryCreationTemplate: { prefix: prefix?.replace(/\/$/, '') } });
  });
  sendChoices.mockImplementation((command) => {
    switch (command.constructor.name) {
      case 'ListRolesCommand':
        return Promise.resolve({ Roles: [ROLE, OTHER_ROLE] });
      case 'ListAliasesCommand':
        return Promise.resolve({ Aliases: [{ AliasName: 'alias/held', TargetKeyId: 'held' }] });
      case 'ListKeysCommand':
        return Promise.resolve({ Keys: [KEY, OTHER_KEY] });
      case 'DescribeKeyCommand':
        return Promise.resolve(keyMetadata((command as DescribeKeyCommand).input.KeyId === 'held' ? KEY : OTHER_KEY));
      default:
        return Promise.reject(new Error('Unexpected choice command'));
    }
  });
});

export const button = (name: string) => screen.getByRole('button', { name });
const fieldName = (name: string) => (name === 'Filter' ? /^(Exclusion filters )?Filter$/ : name);
export const text = (name: string) => screen.getByRole('textbox', { name: fieldName(name) });
export const texts = (name: string) => screen.getAllByRole('textbox', { name: fieldName(name) });
export const applicationControl = (value: string) => screen.getByRole('checkbox', { name: `${value} Applied for` });
export const enter = (name: string, value: string) => change(text(name), value);
export const change = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
export const address = () => screen.getByLabelText('Current address');
export const submitCreate = () => fireEvent.click(button('Create template'));
export const submitEdit = () => fireEvent.click(button('Save changes'));

export function defer<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const pending = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { pending, resolve: (value: T) => resolve(value), reject: (error: unknown) => reject(error) };
}

export function failed(name: string, message: string, status = 400) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode: status } };
}

export function openForm({
  edit,
  prefix = PREFIX,
  observeDestination = false,
}: {
  edit?: boolean;
  prefix?: string;
  observeDestination?: boolean;
} = {}) {
  const client = new QueryClient();
  const resources = vi.fn();

  function ListResult({ endpoint }: { endpoint: string }) {
    const state = useTemplatesListing(endpoint);
    return (
      <output aria-label="List result">
        {state.failure ? 'Read failed' : state.items?.map(({ prefix }) => prefix).join(', ')}
      </output>
    );
  }

  function ExactResult({ endpoint, prefix }: { endpoint: string; prefix: string }) {
    const state = useTemplate(endpoint, prefix);
    return (
      <output aria-label="Detail result">{state.kind === 'found' ? state.template.description : state.kind}</output>
    );
  }

  function Area({ generation }: { generation: number }) {
    const root = useRef<HTMLDivElement>(null);
    const { pathname } = useLocation();
    const [visit, setVisit] = useState({ pathname, count: 0 });
    if (pathname !== visit.pathname) setVisit({ pathname, count: visit.count + 1 });
    const { pageFlash, shown } = useAreaFlash(pathname, visit.count, true, generation);
    const engineOrigin = generation === 0 ? ENDPOINT : OTHER_ENDPOINT;
    const connection = { engineOrigin, result: undefined };
    const pathPrefix = decodeURIComponent(pathname.split('/').at(-1) ?? '');
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={pageFlash}>
              {shown?.items.map(({ key, item }) => (
                <div key={key} role="status" aria-label="Action result">
                  {item.header} {item.content}
                </div>
              ))}
              {pathname === CREATE_TEMPLATE_PATH && (
                <CreateTemplatePage key={generation} connection={connection} params={{}} />
              )}
              {pathname.startsWith(`${TEMPLATES_PATH}/edit/`) && (
                <EditTemplatePage key={generation} connection={connection} params={{ prefix: pathPrefix }} />
              )}
              {observeDestination && pathname === TEMPLATES_PATH && <ListResult endpoint={engineOrigin} />}
              {observeDestination && pathname.startsWith(`${TEMPLATES_PATH}/view/`) && (
                <ExactResult endpoint={engineOrigin} prefix={pathPrefix} />
              )}
              <output aria-label="Current address">{pathname}</output>
              <Link to="/other">Leave form</Link>
              <Link to={editTemplatePath(NEXT_PREFIX)}>Edit another prefix</Link>
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }

  function tree(generation: number) {
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[edit ? editTemplatePath(prefix) : CREATE_TEMPLATE_PATH]}>
          <Area generation={generation} />
        </MemoryRouter>
      </QueryClientProvider>
    );
  }

  const view = render(tree(0));
  const wrapper = createWrapper(view.container);
  function fieldByLabel(label: string) {
    const field = wrapper.findAllFormFields().find((item) => item.findLabel()?.getElement().textContent === label);
    return createWrapper(required(field).getElement());
  }

  function select(label: 'Custom role' | 'KMS key') {
    return required(fieldByLabel(label).findSelect());
  }

  async function choose(label: 'Custom role' | 'KMS key', value: string) {
    const choice = select(label);
    act(() => choice.openDropdown());
    await waitFor(() => expect(choice.findDropdown().findOptionByValue(value)).not.toBeNull());
    act(() => choice.selectOptionByValue(value));
  }

  function radio(label: 'Image tag mutability' | 'Encryption', value: string) {
    return required(fieldByLabel(label).findRadioGroup()?.findInputByValue(value)).getElement();
  }

  function check(value: string) {
    const input = applicationControl(value);
    const item = wrapper.findAllCheckboxes().find((checkbox) => checkbox.findNativeInput().getElement() === input);
    fireEvent.click(required(item).findNativeInput().getElement());
  }

  return {
    client,
    resources,
    wrapper,
    select,
    choose,
    radio,
    check,
    retarget: () => view.rerender(tree(1)),
  };
}

export function writeCalls() {
  return send.mock.calls.filter(
    ([command]) =>
      command instanceof CreateRepositoryCreationTemplateCommand ||
      command instanceof UpdateRepositoryCreationTemplateCommand,
  );
}

export function expectWrite(input: Record<string, unknown>) {
  const calls = writeCalls();
  expect(calls).toHaveLength(1);
  expect(calls[0]?.[0].input).toStrictEqual(input);
  expect(calls[0]?.[1].abortSignal).toBeInstanceOf(AbortSignal);
}

export function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('Expected the form control or fixture to be present.');
  return value;
}
