import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { roleChoices } from '../../../components/role-choices';
import { useAreaFlash } from '../../../components/use-area-flash';
import { ruleSecretChoices } from '../rule-choices';
import { PREFIX_RULE } from '../rule-form';
import { CREATE_RULE_PATH, RULES_PATH } from '../rule-paths';
import { CREATE_RULE, createRule, DESCRIBE_RULES, listRules } from '../rules-api';
import { useRulesListing } from '../rules-queries';
import { CreateRulePage } from './create-rule-page';

vi.mock('../rules-api', async (original) => ({
  ...(await original<typeof import('../rules-api')>()),
  createRule: vi.fn(),
  listRules: vi.fn(),
}));
vi.mock('../rule-choices', () => ({ ruleSecretChoices: vi.fn() }));
vi.mock('../../../components/role-choices', () => ({ roleChoices: vi.fn() }));

const create = vi.mocked(createRule);
const list = vi.mocked(listRules);
const endpoint = 'http://127.0.0.1:8309';
const connection = { engineOrigin: endpoint, result: undefined };
const secret = {
  name: 'ecr-pullthroughcache/test',
  arn: 'arn:aws:secretsmanager:us-east-1:000000000000:secret:ecr-pullthroughcache/test',
};
const role = { name: 'role', arn: 'arn:aws:iam::000000000000:role/test' };
const registryTypes = [
  'azure-container-registry',
  'chainguard',
  'docker-hub',
  'ecr',
  'ecr-public',
  'github-container-registry',
  'gitlab-container-registry',
  'k8s',
  'quay',
];

beforeEach(() => {
  create.mockReset();
  create.mockResolvedValue({ $metadata: {} });
  list.mockReset();
  list.mockResolvedValue({ items: [] });
  vi.mocked(ruleSecretChoices).mockImplementation((at) => ({
    endpoint: at,
    key: ['secrets'],
    operation: 'ListSecrets',
    readAgainOnOpen: true,
    read: () => Promise.resolve({ items: [secret] }),
    optionOf: ({ name, arn }) => ({ label: name, value: arn, description: arn }),
  }));
  vi.mocked(roleChoices).mockImplementation((at) => ({
    endpoint: at,
    key: ['roles'],
    operation: 'ListRoles',
    readAgainOnOpen: true,
    read: () => Promise.resolve({ items: [role] }),
    optionOf: ({ name, arn }) => ({ label: name, value: arn, description: arn }),
  }));
});

function Listing({ engineOrigin }: AreaConnection) {
  const listing = useRulesListing(engineOrigin);
  return listing.failure && <p>Rule list load failed</p>;
}

function open() {
  const resources = vi.fn();
  const client = new QueryClient();
  function Area({ target }: { target: number }) {
    const root = useRef<HTMLDivElement>(null);
    const { pathname } = useLocation();
    const showingForm = pathname === CREATE_RULE_PATH;
    const { pageFlash, shown } = useAreaFlash(pathname, showingForm ? 0 : 1, true, target);
    const current = target === 0 ? connection : { ...connection, engineOrigin: 'http://127.0.0.1:8319' };
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={pageFlash}>
              {shown?.items.map(({ key, item }) => (
                <div key={key} role="status">
                  {item.content}
                </div>
              ))}
              {showingForm ? (
                <CreateRulePage key={target} connection={current} params={{}} />
              ) : (
                <Listing {...current} />
              )}
              <output aria-label="Current address">{pathname}</output>
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }
  function tree(target: number) {
    return (
      <MemoryRouter initialEntries={[CREATE_RULE_PATH]}>
        <QueryClientProvider client={client}>
          <Area target={target} />
        </QueryClientProvider>
      </MemoryRouter>
    );
  }
  const view = render(tree(0));
  function select(index: number) {
    const choice = createWrapper(view.container).findAllSelects()[index];
    if (!choice) throw new Error('Expected a rule form select');
    return choice;
  }
  async function choose(index: number, value: string) {
    const choice = select(index);
    choice.openDropdown();
    await waitFor(() => expect(choice.findDropdown().findOptionByValue(value)).not.toBeNull());
    act(() => choice.selectOptionByValue(value));
  }
  const labels = () =>
    createWrapper(view.container)
      .findAllFormFields()
      .map((field) => field.findLabel()?.getElement());
  return { resources, select, choose, labels, retarget: () => view.rerender(tree(1)) };
}

const button = (name: string) => screen.getByRole('button', { name });
const field = (name: string) => screen.getByRole('textbox', { name });
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const prefixLabel = 'ECR repository prefix';
const hostLabel = 'Upstream registry URL';
const upstreamLabel = 'Upstream repository prefix - optional';
const address = () => screen.getByLabelText('Current address');

function fillRequired() {
  type(prefixLabel, 'team/app/');
  type(hostLabel, 'Custom.azurecr.io');
}

it('marks optional fields, states constraints and reveals the first invalid field in input order', () => {
  const { resources, select, labels } = open();
  const trackReveal = (name: string) => {
    const input = field(name);
    const scroll = vi.fn(() => expect(input).toHaveFocus());
    Object.defineProperty(input, 'scrollIntoView', { value: scroll });
    return scroll;
  };
  const revealPrefix = trackReveal(prefixLabel);
  const revealHost = trackReveal(hostLabel);
  const revealUpstreamPrefix = trackReveal(upstreamLabel);
  const revealOptions = { block: 'center', inline: 'nearest', behavior: 'instant' };
  expect(resources).toHaveBeenCalledWith({ word: 'pull through cache rules' });
  const optionalMarkers = screen.getAllByText('- optional');
  expect(optionalMarkers).toHaveLength(4);
  for (const marker of optionalMarkers) expect(marker).toBeVisible();
  expect(
    labels()
      .map((label) => label?.textContent)
      .filter((text) => text?.endsWith(' - optional')),
  ).toEqual(['Upstream registry - optional', upstreamLabel, 'Credential ARN - optional', 'Custom role ARN - optional']);
  expect(select(0).findTrigger().getElement()).toHaveAccessibleName(
    expect.stringMatching(/^Upstream registry - optional /),
  );
  const credential = select(1).findTrigger().getElement();
  expect(credential).toHaveAccessibleName('Credential ARN - optional None Omit the credential ARN.');
  expect(credential).toHaveAccessibleDescription('Lists secrets whose names start with ecr-pullthroughcache/.');
  expect(screen.queryByText('A stored credential can only be replaced.')).not.toBeInTheDocument();
  expect(select(2).findTrigger().getElement()).toHaveAccessibleName(
    'Custom role ARN - optional None Omit the custom role ARN.',
  );
  expect(field(prefixLabel)).toHaveAccessibleDescription(PREFIX_RULE);
  expect(field(upstreamLabel)).toHaveAccessibleDescription(PREFIX_RULE);
  expect(field(hostLabel)).toHaveAccessibleDescription('Enter a registry host such as public.ecr.aws.');
  fireEvent.click(button('Create rule'));
  expect(field(prefixLabel)).toHaveFocus();
  expect(revealPrefix).toHaveBeenCalledExactlyOnceWith(revealOptions);
  expect(revealHost).not.toHaveBeenCalled();
  expect(revealUpstreamPrefix).not.toHaveBeenCalled();
  expect(screen.getByText('Enter an ECR repository prefix.')).toBeInTheDocument();
  expect(screen.getByText('Enter an upstream registry URL.')).toBeInTheDocument();
  type(prefixLabel, 'team/app/');
  fireEvent.click(button('Create rule'));
  expect(field(hostLabel)).toHaveFocus();
  expect(revealHost).toHaveBeenCalledExactlyOnceWith(revealOptions);
  expect(revealUpstreamPrefix).not.toHaveBeenCalled();
  type(hostLabel, 'quay.io');
  type(upstreamLabel, 'a//b');
  fireEvent.click(button('Create rule'));
  expect(field(upstreamLabel)).toHaveFocus();
  expect(revealUpstreamPrefix).toHaveBeenCalledExactlyOnceWith(revealOptions);
  expect(field(upstreamLabel)).toHaveAccessibleDescription(expect.stringContaining(PREFIX_RULE));
  expect(screen.getByText(/Use lowercase path segments/)).toBeInTheDocument();
  expect(create).not.toHaveBeenCalled();
});

it('offers the nine described registry types and leaves the host and authentication as entered', async () => {
  const { select, choose } = open();
  fillRequired();
  await choose(1, secret.arn);
  await choose(2, role.arn);
  const registry = select(0);
  expect(registry.findTrigger().getElement()).toHaveTextContent('Use URL only');
  registry.openDropdown();
  const dropdown = registry.findDropdown();
  expect(dropdown.findOptions()).toHaveLength(10);
  expect(dropdown.findOptionByValue('')?.getElement()).toHaveTextContent('Send the URL without a registry type.');
  for (const value of registryTypes) {
    expect(dropdown.findOptionByValue(value)?.getElement()).toHaveTextContent(
      `Send ${value} as the upstream registry type.`,
    );
  }
  act(() => registry.selectOptionByValue('docker-hub'));
  expect(field(hostLabel)).toHaveValue('Custom.azurecr.io');
  expect(select(1).findTrigger().getElement()).toHaveAccessibleDescription(expect.stringContaining(secret.arn));
  expect(select(2).findTrigger().getElement()).toHaveAccessibleDescription(role.arn);
});

const subsets = Array.from({ length: 16 }, (_, index) => ({
  registry: Boolean(index & 1),
  upstreamPrefix: Boolean(index & 2),
  credential: Boolean(index & 4),
  role: Boolean(index & 8),
}));
it.each(subsets)('submits the chosen subset without inferring a pairing (%j)', async (chosen) => {
  const { choose } = open();
  fillRequired();
  if (chosen.registry) await choose(0, 'docker-hub');
  if (chosen.upstreamPrefix) type(upstreamLabel, 'ROOT');
  if (chosen.credential) await choose(1, secret.arn);
  if (chosen.role) await choose(2, role.arn);
  fireEvent.click(button('Create rule'));
  expect(create).toHaveBeenCalledExactlyOnceWith(
    endpoint,
    {
      ecrRepositoryPrefix: 'team/app/',
      upstreamRegistryUrl: 'Custom.azurecr.io',
      ...(chosen.registry && { upstreamRegistry: 'docker-hub' }),
      ...(chosen.upstreamPrefix && { upstreamRepositoryPrefix: 'ROOT' }),
      ...(chosen.credential && { credentialArn: secret.arn }),
      ...(chosen.role && { customRoleArn: role.arn }),
    },
    expect.any(AbortSignal),
  );
  await waitFor(() => expect(address().textContent).toBe(RULES_PATH));
  expect(screen.getByText(/created\./)).toHaveTextContent('Rule team/app/ created.');
});

it('blocks repeat submissions and preserves the success flash through a failed page-one read', async () => {
  let finish = () => {};
  create.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ $metadata: {}, ecrRepositoryPrefix: 'team/app/' });
      }),
  );
  list.mockRejectedValueOnce(new RequestError({ kind: 'other', operation: DESCRIBE_RULES, code: 'BrokenList' }));
  open();
  fillRequired();
  const submit = button('Create rule');
  const form = submit.closest('form');
  if (!form) throw new Error('Expected the rule form');
  fireEvent.click(submit);
  fireEvent.submit(form);
  expect(create).toHaveBeenCalledTimes(1);
  expect(button('Cancel')).toBeDisabled();
  finish();
  expect(await screen.findByText('Rule list load failed')).toBeInTheDocument();
  expect(screen.getByText(/created\./)).toHaveTextContent('Rule team/app/ created.');
  expect(list).toHaveBeenCalledExactlyOnceWith(endpoint, undefined, expect.any(AbortSignal));
});

it.each([
  [
    {
      kind: 'other',
      operation: CREATE_RULE,
      code: 'PullThroughCacheRuleAlreadyExistsException',
      message: '<duplicate>',
    },
    '<duplicate>',
  ],
  [
    { kind: 'other', operation: CREATE_RULE, code: 'UnsupportedUpstreamRegistryException', message: '<unsupported>' },
    '<unsupported>',
  ],
  [
    { kind: 'access-denied', operation: CREATE_RULE, message: 'Session refused the write.' },
    'Session refused the write.',
  ],
  [{ kind: 'engine-did-not-answer', operation: CREATE_RULE }, 'Check the engine.'],
  [{ kind: 'emulator-did-not-answer', operation: CREATE_RULE, message: '<timeout>' }, 'Check the emulator. <timeout>'],
] satisfies [RequestFailure, string][])('retains input and allows correction after %j', async (failure, message) => {
  create.mockRejectedValueOnce(new RequestError(failure));
  open();
  fillRequired();
  fireEvent.click(button('Create rule'));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(CREATE_RULE);
  expect(alert).toHaveTextContent(message);
  expect(field(prefixLabel)).toHaveValue('team/app/');
  expect(field(hostLabel)).toHaveValue('Custom.azurecr.io');
  type(hostLabel, 'quay.io');
  fireEvent.click(button('Create rule'));
  await waitFor(() => expect(address().textContent).toBe(RULES_PATH));
  expect(create).toHaveBeenCalledTimes(2);
});

it('leaves create visible and unavailable on 501', async () => {
  create.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: CREATE_RULE }));
  open();
  fillRequired();
  fireEvent.click(button('Create rule'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    `The emulator answered 501 Not Implemented for ${CREATE_RULE}.`,
  );
  expect(button('Create rule')).toBeDisabled();
  expect(button('Cancel')).toBeEnabled();
});

it.each(['untouched', 'restored'])('cancels an %s form without confirmation or a write', async (kind) => {
  const { choose } = open();
  if (kind === 'restored') {
    type(prefixLabel, 'ab');
    type(prefixLabel, '');
    await choose(0, 'ecr');
    await choose(0, '');
  }
  fireEvent.click(button('Cancel'));
  await waitFor(() => expect(address().textContent).toBe(RULES_PATH));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(create).not.toHaveBeenCalled();
});

it.each(['Keep editing', 'Escape', 'Close'])(
  'keeps a changed form on %s and returns focus to Cancel',
  async (action) => {
    const { choose, select } = open();
    await choose(0, 'quay');
    const cancel = button('Cancel');
    act(() => cancel.focus());
    fireEvent.click(cancel);
    const modal = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
    if (action === 'Escape')
      fireEvent.keyDown(within(modal).getByRole('button', { name: 'Keep editing' }), {
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
      });
    else fireEvent.click(within(modal).getByRole('button', { name: action }));
    await waitFor(() => expect(modal).not.toBeInTheDocument());
    expect(select(0).findTrigger().getElement()).toHaveTextContent('quay');
    expect(cancel).toHaveFocus();
    type(prefixLabel, 'team/app/');
    fireEvent.click(cancel);
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Discard what you entered?' })).getByRole('button', {
        name: 'Discard',
      }),
    );
    await waitFor(() => expect(address().textContent).toBe(RULES_PATH));
    expect(create).not.toHaveBeenCalled();
  },
);

it('drops edits and ignores an old write completion after a target remount', async () => {
  let finish = () => {};
  create.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve({ $metadata: {}, ecrRepositoryPrefix: 'team/app/' });
    }),
  );
  const { retarget } = open();
  fillRequired();
  fireEvent.click(button('Create rule'));
  retarget();
  expect(field(prefixLabel)).toHaveValue('');
  expect(field(hostLabel)).toHaveValue('');
  expect(create.mock.calls[0]?.[2].aborted).toBe(true);
  await act(async () => {
    finish();
  });
  expect(address()).toHaveTextContent(CREATE_RULE_PATH);
  expect(screen.queryByText(/created\./)).not.toBeInTheDocument();
});
