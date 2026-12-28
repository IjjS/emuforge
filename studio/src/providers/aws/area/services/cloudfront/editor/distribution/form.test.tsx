import {
  CloudFrontClient,
  CreateDistributionCommand,
  CreateDistributionWithTagsCommand,
  GetDistributionCommand,
  GetDistributionConfigCommand,
  GetMonitoringSubscriptionCommand,
  ListCachePoliciesCommand,
  ListContinuousDeploymentPoliciesCommand,
  ListDistributionsCommand,
  ListFieldLevelEncryptionConfigsCommand,
  ListOriginRequestPoliciesCommand,
  ListResponseHeadersPoliciesCommand,
  ListTagsForResourceCommand,
  UpdateDistributionCommand,
  type DefaultCacheBehavior,
  type DistributionConfig,
} from '@aws-sdk/client-cloudfront';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../../test/area-preload';
import { connectedTo, FakeEngine, present, renderApp } from '../../../../../../../test/home-test-kit';
import { monitoringKey, tagsKey } from '../../actions/queries';
import { CREATE_DISTRIBUTION_PATH, distributionPath, DISTRIBUTIONS_PATH, editDistributionPath } from '../../paths';
import { distributionConfigKey, distributionKey, DISTRIBUTIONS_KEY } from '../../queries';

await preloadArea(() => import('../../../../index'));

const ID = 'EXTERNAL/%2F';
const CREATED = 'CREATED/%2F';
const ARN = 'arn:aws:cloudfront::000000000000:distribution/held';
const EDIT = editDistributionPath(ID);
const DETAIL = distributionPath(ID);
const ETAG = '"config/1+"';
const POLICY = 'held-cache-policy';
const CUSTOM_POLICY = 'own-cache-policy';
const MANAGED_DESCRIPTION = 'Held · managed · Listed by the emulator';
const CUSTOM_DESCRIPTION = 'Own · custom · Listed by the emulator';
const REQUEST_POLICY = 'held-origin-request-policy';
const HEADERS_POLICY = 'held-response-headers-policy';
const DEPLOYMENT = 'held-deployment-policy';
const ENCRYPTION = 'held-encryption-config';
const INITIAL_COMMENT = 'From the configuration read';
const CHANGED = 'Changed in Studio';
const NO_TAGS = 'No tags for this distribution.';
const NO_MONITORING = 'No monitoring subscription for this distribution.';
const MISSING = `Distribution ${ID} was not found in your local emulator.`;
const GUIDANCE = 'Manage this configuration with the CloudFront API.';
const EDIT_GUIDANCE = 'Saving sends the full configuration. Clearing an optional setting can restore its default.';
const NO_CHANGES = 'No changes to save.';
const CONFLICT = 'The distribution changed. Reload it before saving or deleting.';
const POLICY_CONFLICT = 'Remove the cache policy or clear Forwarded values and all TTLs.';

const origin = { Id: 'primary', DomainName: 'primary.example.test' };
const spare = { Id: 'secondary', DomainName: 'secondary.example.test' };
const behavior: DefaultCacheBehavior = {
  TargetOriginId: 'primary',
  ViewerProtocolPolicy: 'https-only',
  CachePolicyId: POLICY,
};
const editBehavior = { ...behavior, Compress: false, SmoothStreaming: false };
const minimal: DistributionConfig = {
  CallerReference: 'created-by-studio',
  Origins: { Quantity: 1, Items: [origin] },
  DefaultCacheBehavior: behavior,
  Comment: '',
  Enabled: false,
};
const snapshot: DistributionConfig = {
  ...minimal,
  CallerReference: 'created-elsewhere',
  Comment: INITIAL_COMMENT,
  PriceClass: 'None',
  DefaultCacheBehavior: editBehavior,
};

type ReadCommand =
  | GetDistributionCommand
  | GetDistributionConfigCommand
  | ListTagsForResourceCommand
  | GetMonitoringSubscriptionCommand
  | ListDistributionsCommand
  | ListCachePoliciesCommand
  | ListContinuousDeploymentPoliciesCommand
  | ListFieldLevelEncryptionConfigsCommand
  | ListOriginRequestPoliciesCommand
  | ListResponseHeadersPoliciesCommand;
type WriteCommand = CreateDistributionCommand | CreateDistributionWithTagsCommand | UpdateDistributionCommand;
const readParent = vi.fn<(input: GetDistributionCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const readConfig = vi.fn<(input: GetDistributionConfigCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const readTags = vi.fn<(input: ListTagsForResourceCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const readMonitoring =
  vi.fn<(input: GetMonitoringSubscriptionCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const write = vi.fn<(command: WriteCommand, signal: AbortSignal) => Promise<unknown>>();

function parent(id = ID, config = snapshot) {
  return {
    ETag: 'different-parent-etag',
    Distribution: { Id: id, ARN, DistributionConfig: config },
  };
}

function configResponse(config = snapshot, version = ETAG) {
  return { DistributionConfig: config, ETag: version };
}

function refusal(status: number, code = 'SyntaxError', message?: string) {
  return {
    name: code,
    message,
    $metadata: { httpStatusCode: status },
    ...(code === 'SyntaxError' ? {} : { $fault: status < 500 ? 'client' : 'server' }),
  };
}

function hold() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const engine = new FakeEngine();
  engine.healthAnswers = [connectedTo('local')];
  vi.stubGlobal('fetch', engine.fetch);
  readParent.mockReset().mockImplementation(async ({ Id }) => parent(Id));
  readConfig.mockReset().mockResolvedValue(configResponse());
  readTags.mockReset().mockResolvedValue({ Tags: { Items: [] } });
  readMonitoring.mockReset().mockRejectedValue(refusal(404, 'NoSuchMonitoringSubscription'));
  write.mockReset().mockRejectedValue(refusal(400, 'InvalidArgument', 'Unexpected distribution write'));

  vi.spyOn(
    CloudFrontClient.prototype as {
      send: (command: ReadCommand | WriteCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation(async (command, { abortSignal }) => {
    if (command instanceof GetDistributionCommand) return readParent(command.input, abortSignal);
    if (command instanceof GetDistributionConfigCommand) return readConfig(command.input, abortSignal);
    if (command instanceof ListTagsForResourceCommand) return readTags(command.input, abortSignal);
    if (command instanceof GetMonitoringSubscriptionCommand) return readMonitoring(command.input, abortSignal);
    if (command instanceof ListDistributionsCommand) {
      return { DistributionList: { Items: [{ Id: ID }], Quantity: 1 } };
    }
    if (command instanceof ListCachePoliciesCommand) {
      const { Type } = command.input;
      const [Id, Name] = Type === 'custom' ? [CUSTOM_POLICY, 'Own'] : [POLICY, 'Held'];
      const CachePolicyConfig = { Name, Comment: 'Listed by the emulator' };
      return { CachePolicyList: { Items: [{ Type, CachePolicy: { Id, CachePolicyConfig } }] } };
    }
    if (command instanceof ListOriginRequestPoliciesCommand) {
      return { OriginRequestPolicyList: { Items: [{ Type: 'managed', OriginRequestPolicy: { Id: REQUEST_POLICY } }] } };
    }
    if (command instanceof ListResponseHeadersPoliciesCommand) {
      return {
        ResponseHeadersPolicyList: { Items: [{ Type: 'managed', ResponseHeadersPolicy: { Id: HEADERS_POLICY } }] },
      };
    }
    if (command instanceof ListContinuousDeploymentPoliciesCommand) {
      return { ContinuousDeploymentPolicyList: { Items: [{ ContinuousDeploymentPolicy: { Id: DEPLOYMENT } }] } };
    }
    if (command instanceof ListFieldLevelEncryptionConfigsCommand) {
      return { FieldLevelEncryptionList: { Items: [{ Id: ENCRYPTION }], Quantity: 1 } };
    }
    if (
      command instanceof CreateDistributionCommand ||
      command instanceof CreateDistributionWithTagsCommand ||
      command instanceof UpdateDistributionCommand
    ) {
      return write(command, abortSignal);
    }
    throw new Error('Unexpected CloudFront command');
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function button(name: string) {
  return screen.getByRole('button', { name });
}

function press(name: string) {
  fireEvent.click(button(name));
}

function main() {
  return screen.getByRole('main');
}

function heading(name: string) {
  return within(main()).findByRole('heading', { name, level: 1 });
}

function field(label: string, index = 0) {
  const formFields = createWrapper(main())
    .findAllFormFields()
    .filter((wrapper) => wrapper.findLabel()?.getElement().textContent?.trim() === label);
  return present(formFields[index], label);
}

function input(label: string, index?: number) {
  return present(createWrapper(field(label, index).getElement()).findInput(), label)
    .findNativeInput()
    .getElement();
}

function enter(label: string, value: string, index?: number) {
  fireEvent.change(input(label, index), { target: { value } });
}

function select(label: string, index?: number) {
  return present(createWrapper(field(label, index).getElement()).findSelect(), label);
}

function choose(label: string, value: string, index?: number) {
  const control = select(label, index);
  act(() => control.openDropdown());
  act(() => control.selectOptionByValue(value));
}

async function chooseHeld(label: string, value: string, index?: number) {
  const control = select(label, index);
  await act(async () => control.openDropdown());
  await waitFor(() => expect(control.findDropdown().findOptionByValue(value)).not.toBeNull());
  act(() => control.selectOptionByValue(value));
}

/** Custom policies follow the managed ones, on the list's next page. */
async function chooseCustomPolicy(index: number) {
  const control = select('Cache policy', index);
  await act(async () => control.openDropdown());
  const loadMore = () => {
    const footer = control.findDropdownFooter()?.getElement();
    return footer && createWrapper(footer).findButton()?.getElement();
  };
  await waitFor(() => expect(loadMore()).toHaveAccessibleName('Load more'));
  act(() => loadMore()?.click());
  await waitFor(() => expect(control.findDropdown().findOptionByValue(CUSTOM_POLICY)).not.toBeNull());
  act(() => control.selectOptionByValue(CUSTOM_POLICY));
}

function chooseMany(label: string, values: string[]) {
  const control = present(createWrapper(field(label).getElement()).findMultiselect(), label);
  act(() => control.openDropdown());
  for (const value of values) act(() => control.selectOptionByValue(value));
  act(() => control.closeDropdown());
}

function writeInput<T extends WriteCommand>(command: new (...args: never[]) => T, index = 0): T['input'] {
  const request = present(write.mock.calls[index], `distribution write ${index + 1}`)[0];
  expect(request).toBeInstanceOf(command);
  if (!(request instanceof command)) throw new Error('Unexpected distribution write');
  return request.input;
}

function flash() {
  return present(createWrapper().findFlashbar(), 'distribution result').getElement();
}

function formFeedback() {
  return createWrapper(main()).findForm()?.findError()?.getElement();
}

function addOrigin(value = origin, index = 0) {
  press('Add origin');
  enter('Origin ID', value.Id, index);
  enter('Origin domain', value.DomainName, index);
}

async function fillCreate() {
  addOrigin();
  choose('Target origin or origin group', origin.Id);
  choose('Viewer protocol policy', 'https-only');
  await chooseHeld('Cache policy', POLICY);
  choose('Enabled', 'false');
}

function addPath(pattern: string, index: number, target = origin.Id) {
  press('Add path behavior');
  enter('Path pattern', pattern, index - 1);
  choose('Target origin or origin group', target, index);
  choose('Viewer protocol policy', 'https-only', index);
}

async function addPathBehavior(target = origin.Id) {
  addPath('/assets/*', 1, target);
  await chooseHeld('Cache policy', POLICY, 1);
}

/**
 * Submits and expects the cache policy conflict on just the behaviors at `indexes`, the default behavior being 0, and
 * the focus on the first of them.
 */
async function expectPolicyConflicts(action: string, indexes: readonly number[], behaviors: number) {
  press(action);
  for (let index = 0; index < behaviors; index += 1) {
    const error = field('Cache policy', index).findError()?.getElement();
    if (indexes.includes(index)) expect(error).toHaveTextContent(POLICY_CONFLICT);
    else expect(error).toBeUndefined();
  }
  const first = select('Cache policy', indexes[0]).findTrigger().getElement();
  await waitFor(() => expect(first).toHaveFocus());
  expect(write).not.toHaveBeenCalled();
}

function tag(key: string, value: string, index = 0) {
  press('Add tag');
  const name = present(screen.getAllByRole('textbox', { name: 'Key' })[index], 'tag key');
  const text = present(screen.getAllByRole('textbox', { name: 'Value' })[index], 'tag value');
  fireEvent.change(name, { target: { value: key } });
  fireEvent.change(text, { target: { value } });
}

const THEME_CLASSES = new Map([
  ['.awsui-visual-refresh', 'awsui-visual-refresh'],
  ['.awsui-one-theme', 'awsui-one-theme'],
]);

// Every render of a Cloudscape control looks for its two theme classes in the whole document. When no element has
// them, jsdom matches the selector against every node. The class collection gives the same first match without that
// walk. Every other selector goes to the document unchanged.
function keepThemeLookups() {
  const query = document.querySelector.bind(document);
  vi.spyOn(document, 'querySelector').mockImplementation((selector: string) => {
    const theme = THEME_CLASSES.get(selector);
    return theme === undefined ? query(selector) : (document.getElementsByClassName(theme)[0] ?? null);
  });
}

async function openCreate() {
  const app = renderApp(CREATE_DISTRIBUTION_PATH);
  // The area may still be loading in the first case of a run, before the page has its `main`.
  await screen.findByRole('main');
  await heading('Create distribution');
  return app;
}

async function openEdit() {
  const app = renderApp(EDIT);
  await screen.findByRole('button', { name: 'Save changes' });
  return app;
}

it('opens Create from the list with the matching title, heading, guidance and notice', async () => {
  const { router } = renderApp(DISTRIBUTIONS_PATH);
  fireEvent.click(await screen.findByRole('link', { name: 'Create distribution' }));
  expect(await heading('Create distribution')).toBeInTheDocument();
  expect(router.state.location.pathname).toBe(CREATE_DISTRIBUTION_PATH);
  expect(document.title).toBe('Create distribution | EmuForge Studio');
  expect(screen.getByText('Optional settings you leave unset are omitted from the request.')).toBeInTheDocument();
  expect(screen.getByText('These distributions are in your local emulator')).toBeInTheDocument();
  expect(readConfig).not.toHaveBeenCalled();
});

it('opens Edit from detail and lets the user keep or discard a changed Comment without writing', async () => {
  const { router } = renderApp(DETAIL);
  const edit = await screen.findByRole('link', { name: 'Edit' });
  expect(edit).toHaveAttribute('href', EDIT);
  fireEvent.click(edit);
  await heading('Edit distribution');
  expect(router.state.location.pathname).toBe(EDIT);
  expect(document.title).toBe('Edit distribution | EmuForge Studio');
  expect(main()).toHaveTextContent(`Distribution ID ${ID}`);
  await screen.findByRole('button', { name: 'Save changes' });
  expect(screen.getByText(EDIT_GUIDANCE)).toBeVisible();
  enter('Comment', CHANGED);
  press('Cancel');
  const dialog = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  expect(router.state.location.pathname).toBe(EDIT);
  expect(write).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe(EDIT);
  expect(input('Comment')).toHaveValue(CHANGED);
  expect(write).not.toHaveBeenCalled();

  press('Cancel');
  const confirmation = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Discard' }));
  await heading(ID);
  expect(router.state.location.pathname).toBe(DETAIL);
  expect(write).not.toHaveBeenCalled();
});

it.each([false, true])('cancels clean edit immediately without writing (reverted=%s)', async (reverted) => {
  const { router } = await openEdit();
  if (reverted) {
    enter('Comment', CHANGED);
    enter('Comment', INITIAL_COMMENT);
  }
  press('Cancel');
  expect(router.state.location.pathname).toBe(DETAIL);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(write).not.toHaveBeenCalled();
});

it.each([false, true])('cancels clean create immediately (reverted=%s)', async (reverted) => {
  const { router } = await openCreate();
  if (reverted) {
    enter('Comment', CHANGED);
    enter('Comment', '');
    press('Add origin');
    press('Remove origin 1');
  }
  press('Cancel');
  expect(router.state.location.pathname).toBe(DISTRIBUTIONS_PATH);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(write).not.toHaveBeenCalled();
});

it.each([
  ['field', () => enter('Comment', CHANGED)],
  ['choice', () => choose('Enabled', 'false')],
  ['row', () => press('Add origin')],
] as const)('asks before discarding a changed %s, then returns without a write', async (_kind, change) => {
  const { router } = await openCreate();
  change();
  press('Cancel');
  const dialog = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
  expect(router.state.location.pathname).toBe(DISTRIBUTIONS_PATH);
  expect(write).not.toHaveBeenCalled();
});

it.each(['Keep editing', 'Escape', 'Close'])('retains the form and restores focus from %s', async (action) => {
  const user = userEvent.setup();
  await openCreate();
  enter('Comment', CHANGED);
  const cancel = button('Cancel');
  await user.click(cancel);
  const dialog = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  if (action === 'Escape') {
    fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Keep editing' }), {
      key: 'Escape',
      code: 'Escape',
      keyCode: 27,
    });
  } else {
    await user.click(within(dialog).getByRole('button', { name: action }));
  }
  expect(screen.queryByRole('dialog', { name: 'Discard what you entered?' })).not.toBeInTheDocument();
  await waitFor(() => expect(cancel).toHaveFocus());
  expect(input('Comment')).toHaveValue(CHANGED);
  expect(write).not.toHaveBeenCalled();
});

it('sends only the required minimal configuration and selected cache policy on untagged creation', async () => {
  await openCreate();
  await fillCreate();
  press('Create distribution');
  const request = writeInput(CreateDistributionCommand);
  expect(request).toStrictEqual({ DistributionConfig: { ...minimal, CallerReference: expect.any(String) } });
  expect(request.DistributionConfig?.CallerReference).toBeTruthy();
});

it('omits both unset path behavior flags on Create', async () => {
  await openCreate();
  await fillCreate();
  await addPathBehavior();
  press('Create distribution');
  expect(write).toHaveBeenCalledTimes(1);
  expect(writeInput(CreateDistributionCommand).DistributionConfig?.CacheBehaviors).toStrictEqual({
    Quantity: 1,
    Items: [{ ...behavior, PathPattern: '/assets/*' }],
  });
});

it('composes all configured sections into a rich untagged request with exact quantities', async () => {
  keepThemeLookups();
  await openCreate();
  // Each change renders the whole form, so the settings come before the rows that make it larger.
  choose('Enabled', 'false');
  enter('Comment', 'Rich deployment');
  enter('Default root object', 'index.html');
  choose('IPv6', 'false');
  choose('Price class', 'None');
  choose('Certificate source', 'cloudfront');
  await chooseHeld('Continuous deployment policy', DEPLOYMENT);
  choose('Restriction type', 'whitelist');
  press('Add location');
  enter('Location 1', 'US');
  press('Set logging');
  choose('Logging enabled', 'false');
  press('Add custom error');
  enter('Error code 1', '404');
  enter('Response page path 1', '/missing.html');
  choose('Viewer protocol policy', 'https-only');
  await chooseHeld('Cache policy', POLICY);
  addOrigin();
  addOrigin(spare, 1);
  press('Add origin group');
  enter('Origin group ID', 'failover');
  choose('Primary origin', origin.Id);
  choose('Secondary origin', spare.Id);
  chooseMany('Failover status codes', ['503', '504']);
  choose('Target origin or origin group', 'failover');
  await addPathBehavior(spare.Id);
  choose('Compress', 'false', 1);
  press('Create distribution');
  expect(writeInput(CreateDistributionCommand)).toStrictEqual({
    DistributionConfig: {
      ...minimal,
      CallerReference: expect.any(String),
      Origins: { Quantity: 2, Items: [origin, spare] },
      OriginGroups: {
        Quantity: 1,
        Items: [
          {
            Id: 'failover',
            Members: { Quantity: 2, Items: [{ OriginId: origin.Id }, { OriginId: spare.Id }] },
            FailoverCriteria: { StatusCodes: { Quantity: 2, Items: [503, 504] } },
          },
        ],
      },
      DefaultCacheBehavior: { ...behavior, TargetOriginId: 'failover' },
      CacheBehaviors: {
        Quantity: 1,
        Items: [{ ...behavior, TargetOriginId: spare.Id, PathPattern: '/assets/*', Compress: false }],
      },
      Comment: 'Rich deployment',
      DefaultRootObject: 'index.html',
      IsIPV6Enabled: false,
      PriceClass: 'None',
      ViewerCertificate: { CloudFrontDefaultCertificate: true },
      ContinuousDeploymentPolicyId: DEPLOYMENT,
      Restrictions: { GeoRestriction: { RestrictionType: 'whitelist', Quantity: 1, Items: ['US'] } },
      Logging: { Enabled: false },
      CustomErrorResponses: { Quantity: 1, Items: [{ ErrorCode: 404, ResponsePagePath: '/missing.html' }] },
    },
  });
});

it('uses the tagged envelope with ordered, trimmed tags and an explicit empty value', async () => {
  await openCreate();
  await fillCreate();
  tag(' team ', ' operations ');
  tag(' env ', ' ', 1);
  press('Create distribution');
  expect(writeInput(CreateDistributionWithTagsCommand)).toStrictEqual({
    DistributionConfigWithTags: {
      DistributionConfig: { ...minimal, CallerReference: expect.any(String) },
      Tags: {
        Items: [
          { Key: 'team', Value: 'operations' },
          { Key: 'env', Value: '' },
        ],
      },
    },
  });
});

it('switches back to the untagged envelope when the final tag is removed', async () => {
  await openCreate();
  await fillCreate();
  tag('team', 'operations');
  press('Remove tag team');
  press('Create distribution');
  expect(writeInput(CreateDistributionCommand)).toStrictEqual({
    DistributionConfig: { ...minimal, CallerReference: expect.any(String) },
  });
});

it('reuses the caller reference on an identical failure retry and replaces it when submitted content changes', async () => {
  await openCreate();
  await fillCreate();
  async function submit() {
    press('Create distribution');
    await screen.findByText('Could not create distribution.');
    expect(button('Create distribution')).toBeEnabled();
  }
  await submit();
  await submit();
  enter('Comment', CHANGED);
  await submit();
  const first = writeInput(CreateDistributionCommand, 0).DistributionConfig;
  const retry = writeInput(CreateDistributionCommand, 1).DistributionConfig;
  const changed = writeInput(CreateDistributionCommand, 2).DistributionConfig;
  expect(first).toEqual(retry);
  expect(changed).toEqual({ ...first, Comment: CHANGED, CallerReference: expect.any(String) });
  expect(changed?.CallerReference).not.toBe(first?.CallerReference);
});

it('shows a nested validation error and retains field limits before and after validation', async () => {
  const { router } = await openCreate();
  expect(field('Comment').findConstraint()?.getElement()).toHaveTextContent('Up to 128 characters.');
  expect(field('Default root object').findConstraint()?.getElement()).toHaveTextContent('Up to 255 characters.');
  press('Add origin');
  enter('Origin ID', origin.Id);
  enter('Comment', 'c'.repeat(129));
  const row = button('Origin 1');
  fireEvent.click(row);
  expect(row).toHaveAttribute('aria-expanded', 'false');
  await userEvent.click(button('Create distribution'));
  await waitFor(() => expect(input('Origin domain')).toHaveFocus());
  expect(row).toHaveAttribute('aria-expanded', 'true');
  expect(formFeedback()).toHaveTextContent('6 fields need attention. First: Origin 1, Origin domain.');
  expect(field('Origin domain').findError()?.getElement()).toHaveTextContent('Enter an origin domain.');
  expect(field('Comment').findError()?.getElement()).toHaveTextContent('Use at most 128 characters.');
  expect(field('Comment').findConstraint()?.getElement()).toHaveTextContent('Up to 128 characters.');

  await userEvent.click(button('Create distribution'));
  await waitFor(() => expect(input('Origin domain')).toHaveFocus());
  expect(router.state.location.pathname).toBe(CREATE_DISTRIBUTION_PATH);
  expect(write).not.toHaveBeenCalled();
});

it('focuses the Add origin button on each empty Create without moving focus to the locked target', async () => {
  const { router } = await openCreate();
  const scrolled = vi.fn();
  const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrolled });
  try {
    const submit = button('Create distribution');
    const add = button('Add origin');
    await userEvent.click(submit);
    await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(1));
    expect(scrolled.mock.contexts[0]).toBe(add);
    const error = createWrapper(add).findClosestFormField()?.findError()?.getElement();
    expect(error).toBeVisible();
    expect(error).toHaveTextContent('Use 1 to 100 origins.');
    expect(formFeedback()).toHaveTextContent('5 fields need attention. First: Origins.');
    expect(select('Target origin or origin group').findTrigger().getElement()).toBeDisabled();
    expect(add).toHaveFocus();

    await userEvent.click(submit);
    await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(2));
    expect(scrolled.mock.contexts[1]).toBe(add);
    expect(add).toHaveFocus();
    expect(router.state.location.pathname).toBe(CREATE_DISTRIBUTION_PATH);
    expect(write).not.toHaveBeenCalled();
  } finally {
    if (descriptor) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', descriptor);
    else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  }
});

it('keeps a revealed Edit origin expanded and focused throughout keyboard repair', async () => {
  const { router } = await openEdit();
  const user = userEvent.setup();
  const row = button('Origin 1');
  const domain = input('Origin domain');
  await user.clear(domain);
  await user.click(row);
  expect(row).toHaveAttribute('aria-expanded', 'false');

  await user.click(button('Save changes'));
  await waitFor(() => expect(domain).toHaveFocus());
  expect(row).toHaveAttribute('aria-expanded', 'true');
  expect(formFeedback()).toHaveTextContent('1 field needs attention. First: Origin 1, Origin domain.');

  await user.keyboard('repaired.example.test');
  expect(domain).toHaveValue('repaired.example.test');
  expect(domain).toHaveFocus();
  expect(row).toHaveAttribute('aria-expanded', 'true');
  expect(field('Origin domain').findError()).toBeNull();
  expect(router.state.location.pathname).toBe(EDIT);
  expect(write).not.toHaveBeenCalled();
});

it('counts each trust list error once and focuses the first invalid list on Save', async () => {
  const { router } = await openEdit();
  choose('Trusted signers', 'true');
  choose('Trusted key groups', 'true');
  await userEvent.click(button('Save changes'));
  await waitFor(() => expect(button('Add signer')).toHaveFocus());
  expect(formFeedback()).toHaveTextContent('2 fields need attention. First: Default behavior, Trusted signer entries.');
  const signerError = screen.getByText('Enter at least one trusted signer.');
  expect(signerError).toBeVisible();
  expect(signerError).toBe(field('Trusted signer entries').findError()?.getElement());
  const keyGroupError = screen.getByText('Choose at least one trusted key group.');
  expect(keyGroupError).toBeVisible();
  expect(keyGroupError).toBe(field('Trusted key group entries').findError()?.getElement());

  choose('Trusted signers', 'false');
  await userEvent.click(button('Save changes'));
  await waitFor(() => expect(button('Add key group')).toHaveFocus());
  expect(formFeedback()).toHaveTextContent(
    '1 field needs attention. First: Default behavior, Trusted key group entries.',
  );
  expect(router.state.location.pathname).toBe(EDIT);
  expect(write).not.toHaveBeenCalled();
});

it('focuses the list error message on Save when the list control is disabled', async () => {
  const headers = Array.from({ length: 11 }, (_, index) => ({ HeaderName: `X-Test-${index}`, HeaderValue: 'test' }));
  readConfig.mockResolvedValueOnce(
    configResponse({
      ...snapshot,
      Origins: {
        Quantity: 1,
        Items: [{ ...origin, CustomHeaders: { Quantity: headers.length, Items: headers } }],
      },
    }),
  );
  const { router } = await openEdit();
  enter('Comment', CHANGED);
  await userEvent.click(button('Save changes'));
  await waitFor(() => expect(document.activeElement).toHaveTextContent('Use up to 10 custom headers.'));
  expect(document.activeElement).toHaveAttribute('tabindex', '-1');
  expect(button('Add header')).toBeDisabled();
  expect(router.state.location.pathname).toBe(EDIT);
  expect(write).not.toHaveBeenCalled();
});

it('focuses renamed references in display order on repeat Save after collapsed rows reopen', async () => {
  readConfig.mockResolvedValueOnce(
    configResponse({
      ...snapshot,
      Origins: { Quantity: 2, Items: [origin, spare] },
      OriginGroups: {
        Quantity: 1,
        Items: [
          {
            Id: 'failover',
            FailoverCriteria: { StatusCodes: { Quantity: 1, Items: [500] } },
            Members: { Quantity: 2, Items: [{ OriginId: origin.Id }, { OriginId: spare.Id }] },
          },
        ],
      },
      CacheBehaviors: { Quantity: 1, Items: [{ ...editBehavior, PathPattern: '/assets/*' }] },
    }),
  );
  const { router } = await openEdit();
  const group = button('Origin group 1');
  const path = button('Path behavior 1');
  fireEvent.click(group);
  expect(group).toHaveAttribute('aria-expanded', 'false');
  expect(path).toHaveAttribute('aria-expanded', 'false');

  enter('Origin ID', 'renamed-primary');
  expect(group).toHaveAttribute('aria-expanded', 'true');
  expect(path).toHaveAttribute('aria-expanded', 'true');
  const primary = select('Primary origin').findTrigger().getElement();
  const target = select('Target origin or origin group').findTrigger().getElement();
  expect(primary).toHaveTextContent('Choose primary origin');
  expect(target).toHaveTextContent('Choose a target');
  expect(field('Primary origin').findError()?.getElement()).toHaveTextContent('Choose a replacement origin');
  expect(field('Target origin or origin group', 1).findError()?.getElement()).toHaveTextContent(
    'Choose a replacement target',
  );

  const save = button('Save changes');
  await userEvent.click(save);
  await waitFor(() => expect(primary).toHaveFocus());
  expect(formFeedback()).toHaveTextContent('3 fields need attention. First: Origin group 1, Primary origin.');
  await userEvent.click(save);
  await waitFor(() => expect(primary).toHaveFocus());

  choose('Primary origin', 'renamed-primary');
  await userEvent.click(save);
  await waitFor(() => expect(target).toHaveFocus());
  expect(formFeedback()).toHaveTextContent(
    '2 fields need attention. First: Default behavior, Target origin or origin group.',
  );
  expect(router.state.location.pathname).toBe(EDIT);
  expect(write).not.toHaveBeenCalled();
});

it('reads the parent and configuration freshly by route ID and displays only the configuration snapshot in the form', async () => {
  readParent.mockResolvedValueOnce(parent(ID, { ...snapshot, Comment: 'Comment from parent only' }));
  await openEdit();
  expect(readParent.mock.calls.map(([input]) => input)).toStrictEqual([{ Id: ID }]);
  expect(readConfig.mock.calls.map(([input]) => input)).toStrictEqual([{ Id: ID }]);
  expect(input('Comment')).toHaveValue(INITIAL_COMMENT);
});

it.each([
  ['parent', readParent],
  ['config', readConfig],
] as const)('handles missing %s without offering Save', async (part, request) => {
  request.mockRejectedValueOnce(refusal(404, 'NoSuchDistribution'));
  renderApp(EDIT);
  expect(await screen.findByText(/was not found in your local emulator\./)).toHaveTextContent(MISSING);
  expect(main()).toHaveTextContent(`Distribution ID ${ID}`);
  expect(screen.queryByText(EDIT_GUIDANCE)).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Go to Distributions' })).toHaveAttribute('href', DISTRIBUTIONS_PATH);
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  if (part === 'parent') expect(readConfig).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
});

it('blocks editing when GetDistribution answers with a different ID', async () => {
  readParent.mockResolvedValueOnce(parent('OTHER'));
  renderApp(EDIT);
  expect(await screen.findByText('The response did not identify the requested distribution')).toBeInTheDocument();
  expect(screen.queryByText(EDIT_GUIDANCE)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  expect(readConfig).not.toHaveBeenCalled();
});

it.each([
  ['staging parent', { Staging: true }, {}, 'This is a staging distribution.'],
  ['tenant-only parent', { ConnectionMode: 'tenant-only' }, {}, 'This distribution is tenant-only.'],
  ['staging config', {}, { Staging: true }, 'This is a staging distribution.'],
  ['tenant-only config', {}, { ConnectionMode: 'tenant-only' }, 'This distribution is tenant-only.'],
] as const)('blocks editing a %s and explains why', async (_name, parentMode, configMode, reason) => {
  readParent.mockResolvedValueOnce(parent(ID, { ...snapshot, ...parentMode }));
  readConfig.mockResolvedValueOnce(configResponse({ ...snapshot, ...configMode }));
  renderApp(EDIT);
  expect(await screen.findByText(GUIDANCE)).toBeInTheDocument();
  expect(screen.getByText(reason)).toBeInTheDocument();
  expect(screen.queryByText(EDIT_GUIDANCE)).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', DETAIL);
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
});

it.each([
  ['ETag', { DistributionConfig: snapshot }],
  ['DistributionConfig', { ETag: ETAG }],
  ['CallerReference', configResponse({ ...snapshot, CallerReference: undefined })],
  ['PriceClass', configResponse({ ...snapshot, PriceClass: undefined })],
  [
    'DefaultCacheBehavior.Compress',
    configResponse({ ...snapshot, DefaultCacheBehavior: { ...behavior, SmoothStreaming: false } }),
  ],
  [
    'DefaultCacheBehavior.SmoothStreaming',
    configResponse({ ...snapshot, DefaultCacheBehavior: { ...behavior, Compress: false } }),
  ],
] as const)('blocks Save when the edit snapshot lacks %s', async (missing, response) => {
  readConfig.mockResolvedValueOnce(response);
  renderApp(EDIT);
  expect(await screen.findByText(`Missing required value: ${missing}.`)).toBeInTheDocument();
  expect(screen.queryByText(EDIT_GUIDANCE)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
});

it('disables Save on unchanged and reverted edit drafts and explains why', async () => {
  await openEdit();
  const actions = within(present(createWrapper().findForm()?.findActions(), 'form actions').getElement());
  const save = actions.getByRole('button', { name: 'Save changes' });
  expect(save).toBeDisabled();
  expect(actions.getByText(NO_CHANGES)).toBeVisible();
  expect(save).toHaveAccessibleDescription(NO_CHANGES);
  enter('Comment', CHANGED);
  expect(save).toBeEnabled();
  expect(actions.queryByText(NO_CHANGES)).not.toBeInTheDocument();
  expect(save).not.toHaveAccessibleDescription(NO_CHANGES);
  enter('Comment', INITIAL_COMMENT);
  expect(save).toBeDisabled();
  expect(actions.getByText(NO_CHANGES)).toBeVisible();
  expect(save).toHaveAccessibleDescription(NO_CHANGES);
  expect(write).not.toHaveBeenCalled();
});

it('disables Save and cancels Edit immediately after restoring explicitly empty settings', async () => {
  readConfig.mockResolvedValueOnce(
    configResponse({
      ...snapshot,
      DefaultRootObject: '',
      Logging: { Enabled: false, IncludeCookies: false, Bucket: '', Prefix: '' },
    }),
  );
  const { router } = await openEdit();
  const save = button('Save changes');
  expect(input('Default root object')).toHaveValue('');
  expect(input('Logging prefix')).toHaveValue('');
  expect(save).toBeDisabled();

  enter('Default root object', 'index.html');
  expect(save).toBeEnabled();
  enter('Logging prefix', 'edge/');
  enter('Default root object', '');
  expect(save).toBeEnabled();
  enter('Logging prefix', '');
  expect(save).toBeDisabled();
  expect(save).toHaveAccessibleDescription(NO_CHANGES);

  press('Cancel');
  expect(router.state.location.pathname).toBe(DETAIL);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(write).not.toHaveBeenCalled();
});

it('disables Save and cancels Edit immediately after reverting an empty origin path and encryption config', async () => {
  readConfig.mockResolvedValueOnce(
    configResponse({
      ...snapshot,
      Origins: { Quantity: 1, Items: [{ ...origin, OriginPath: '' }] },
      DefaultCacheBehavior: {
        ...present(snapshot.DefaultCacheBehavior, 'default cache behavior'),
        FieldLevelEncryptionId: '',
      },
    }),
  );
  const { router } = await openEdit();
  const user = userEvent.setup();
  const save = button('Save changes');
  const path = input('Origin path');
  const encryptionLabel = 'Field-level encryption config';
  const encryption = select(encryptionLabel).findTrigger().getElement();
  expect(path).toHaveValue('');
  expect(encryption).toHaveTextContent('Not set');
  expect(save).toBeDisabled();

  await user.type(path, '/assets');
  expect(path).toHaveValue('/assets');
  expect(save).toBeEnabled();
  await user.clear(path);
  expect(path).toHaveValue('');
  expect(save).toBeDisabled();

  await chooseHeld(encryptionLabel, ENCRYPTION);
  expect(encryption).toHaveTextContent(ENCRYPTION);
  expect(save).toBeEnabled();
  await chooseHeld(encryptionLabel, '');
  expect(encryption).toHaveTextContent('Not set');
  expect(save).toBeDisabled();

  press('Cancel');
  expect(router.state.location.pathname).toBe(DETAIL);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(write).not.toHaveBeenCalled();
});

it('blocks Save with unset flags in a collapsed new path behavior and accepts explicit false values', async () => {
  const { router } = await openEdit();
  await addPathBehavior();
  const row = button('Path behavior 1');
  fireEvent.click(row);
  expect(row).toHaveAttribute('aria-expanded', 'false');

  const save = button('Save changes');
  await userEvent.click(save);
  await waitFor(() => expect(select('Compress', 1).findTrigger().getElement()).toHaveFocus());
  expect(row).toHaveAttribute('aria-expanded', 'true');
  expect(formFeedback()).toHaveTextContent('2 fields need attention. First: Path behavior 1, Compress.');
  expect(field('Compress', 1).findError()?.getElement()).toHaveTextContent('Choose a compression setting.');
  expect(field('Smooth streaming', 1).findError()?.getElement()).toHaveTextContent(
    'Choose a smooth streaming setting.',
  );
  expect(router.state.location.pathname).toBe(EDIT);
  expect(write).not.toHaveBeenCalled();

  choose('Compress', 'false', 1);
  press('Save changes');
  expect(field('Compress', 1).findError()).toBeNull();
  expect(write).not.toHaveBeenCalled();

  choose('Smooth streaming', 'false', 1);
  press('Save changes');
  expect(write).toHaveBeenCalledTimes(1);
  expect(writeInput(UpdateDistributionCommand)).toStrictEqual({
    Id: ID,
    IfMatch: ETAG,
    DistributionConfig: {
      ...snapshot,
      CacheBehaviors: { Quantity: 1, Items: [{ ...editBehavior, PathPattern: '/assets/*' }] },
    },
  });
});

const richSnapshot: DistributionConfig = {
  ...snapshot,
  Origins: {
    Quantity: 2,
    Items: [
      {
        ...origin,
        CustomHeaders: { Quantity: 1, Items: [{ HeaderName: 'X-Access', HeaderValue: 'stored-header-value' }] },
        ResponseCompletionTimeout: 10,
      },
      spare,
    ],
  },
  IsIPV6Enabled: false,
  Staging: false,
  ConnectionMode: 'direct',
  AnycastIpListId: 'retained-outside-editor',
  ViewerCertificate: {
    CloudFrontDefaultCertificate: false,
    ACMCertificateArn: 'arn:aws:acm:us-east-1:000000000000:certificate/external',
    Certificate: 'legacy-certificate-property',
    CertificateSource: 'acm',
  },
  Aliases: { Quantity: 2, Items: ['duplicate.example.test', 'duplicate.example.test'] },
  Logging: { Enabled: false, Bucket: 'logs.example.test', IncludeCookies: false },
  CacheBehaviors: {
    Quantity: 2,
    Items: [
      { ...editBehavior, PathPattern: '/assets/*' },
      { ...editBehavior, PathPattern: '/files/*', TargetOriginId: spare.Id },
    ],
  },
  CustomErrorResponses: {
    Quantity: 1,
    Items: [{ ErrorCode: 404, ErrorCachingMinTTL: 0 }],
  },
};

describe('a cache policy beside forwarding or a TTL', () => {
  const forwarding = { QueryString: true, Cookies: { Forward: 'all' as const } };

  function setForwarding() {
    press('Set forwarded values');
    choose('Forward query strings', 'true');
    choose('Cookie forwarding', 'all');
  }

  it('blocks untagged creation until the default forwarding and the later path TTL are cleared', async () => {
    keepThemeLookups();
    await openCreate();
    enter('Comment', CHANGED);
    await fillCreate();
    setForwarding();
    await addPathBehavior();
    addPath('/static/*', 2);
    await chooseCustomPolicy(2);
    enter('Default TTL', '60', 2);

    await expectPolicyConflicts('Create distribution', [0, 2], 3);
    await waitFor(() =>
      expect(formFeedback()).toHaveTextContent('2 fields need attention. First: Default behavior, Cache policy.'),
    );
    expect(select('Cookie forwarding').findTrigger().getElement()).toHaveTextContent('all');
    expect(input('Default TTL', 2)).toHaveDisplayValue('60');

    press('Clear forwarded values');
    await expectPolicyConflicts('Create distribution', [2], 3);
    enter('Default TTL', '', 2);
    press('Create distribution');
    expect(write).toHaveBeenCalledTimes(1);
    expect(writeInput(CreateDistributionCommand)).toStrictEqual({
      DistributionConfig: {
        ...minimal,
        CallerReference: expect.any(String),
        Comment: CHANGED,
        CacheBehaviors: {
          Quantity: 2,
          Items: [
            { ...behavior, PathPattern: '/assets/*' },
            { ...behavior, PathPattern: '/static/*', CachePolicyId: CUSTOM_POLICY },
          ],
        },
      },
    });
  });

  it('blocks tagged creation until the default TTL is cleared and the later path drops its cache policy', async () => {
    keepThemeLookups();
    await openCreate();
    enter('Comment', CHANGED);
    await fillCreate();
    tag('team', 'operations');
    enter('Minimum TTL', '0');
    addPath('/static/*', 1);
    await chooseCustomPolicy(1);
    addPath('/legacy/*', 2);
    await chooseCustomPolicy(2);
    await chooseHeld('Origin request policy', REQUEST_POLICY, 2);
    await chooseHeld('Response headers policy', HEADERS_POLICY, 2);
    fireEvent.click(present(screen.getAllByRole('button', { name: 'Set forwarded values' })[2], 'legacy forwarding'));
    choose('Forward query strings', 'true');
    choose('Cookie forwarding', 'all');

    await expectPolicyConflicts('Create distribution', [0, 2], 3);
    expect(input('Minimum TTL')).toHaveDisplayValue('0');
    enter('Minimum TTL', '');
    await expectPolicyConflicts('Create distribution', [2], 3);
    expect(select('Cache policy', 2).findTrigger().getElement()).toHaveTextContent(CUSTOM_POLICY);

    await chooseHeld('Cache policy', '', 2);
    enter('Minimum TTL', '0', 2);
    press('Create distribution');
    expect(write).toHaveBeenCalledTimes(1);
    expect(writeInput(CreateDistributionWithTagsCommand)).toStrictEqual({
      DistributionConfigWithTags: {
        DistributionConfig: {
          ...minimal,
          CallerReference: expect.any(String),
          Comment: CHANGED,
          CacheBehaviors: {
            Quantity: 2,
            Items: [
              { ...behavior, PathPattern: '/static/*', CachePolicyId: CUSTOM_POLICY },
              {
                PathPattern: '/legacy/*',
                TargetOriginId: origin.Id,
                ViewerProtocolPolicy: 'https-only',
                OriginRequestPolicyId: REQUEST_POLICY,
                ResponseHeadersPolicyId: HEADERS_POLICY,
                ForwardedValues: forwarding,
                MinTTL: 0,
              },
            ],
          },
        },
        Tags: { Items: [{ Key: 'team', Value: 'operations' }] },
      },
    });
  });

  it('blocks saving a stored default conflict and a new path TTL until each is corrected', async () => {
    keepThemeLookups();
    const stored: DistributionConfig = {
      ...richSnapshot,
      DefaultCacheBehavior: { ...editBehavior, ForwardedValues: forwarding },
    };
    readConfig.mockResolvedValueOnce(configResponse(stored));
    await openEdit();
    choose('Smooth streaming', 'true');
    press('Path behavior 2');
    enter('Maximum TTL', '120', 2);

    await expectPolicyConflicts('Save changes', [0, 2], 3);
    expect(select('Cache policy').findTrigger().getElement()).toHaveTextContent(POLICY);
    expect(select('Forward query strings').findTrigger().getElement()).toHaveTextContent('true');
    expect(select('Cookie forwarding').findTrigger().getElement()).toHaveTextContent('all');
    expect(select('Smooth streaming').findTrigger().getElement()).toHaveTextContent('true');
    expect(input('Maximum TTL', 2)).toHaveDisplayValue('120');

    await chooseHeld('Cache policy', '');
    enter('Minimum TTL', '0');
    await expectPolicyConflicts('Save changes', [2], 3);
    enter('Maximum TTL', '', 2);
    press('Save changes');
    expect(write).toHaveBeenCalledTimes(1);
    expect(writeInput(UpdateDistributionCommand)).toStrictEqual({
      Id: ID,
      IfMatch: ETAG,
      DistributionConfig: {
        ...stored,
        DefaultCacheBehavior: {
          TargetOriginId: origin.Id,
          ViewerProtocolPolicy: 'https-only',
          Compress: false,
          SmoothStreaming: true,
          ForwardedValues: forwarding,
          MinTTL: 0,
        },
      },
    });
  });
});

it('builds a full replacement from the versioned read and preserves masked, duplicate and unoffered values', async () => {
  readConfig.mockResolvedValueOnce(configResponse(richSnapshot));
  await openEdit();
  const firstHeaders = present(screen.getAllByRole('button', { name: 'Custom headers' })[0], 'first origin headers');
  fireEvent.click(firstHeaders);
  expect(button('Show value for header 1')).toBeInTheDocument();
  expect(screen.getByDisplayValue('stored-header-value')).toHaveAttribute('type', 'password');
  expect(screen.queryByText('stored-header-value')).not.toBeInTheDocument();
  enter('Comment', CHANGED);
  press('Save changes');
  expect(writeInput(UpdateDistributionCommand)).toStrictEqual({
    Id: ID,
    IfMatch: ETAG,
    DistributionConfig: { ...richSnapshot, Comment: CHANGED },
  });
});

it('reorders origins and path behaviors and clears selected optional branches without changing other members', async () => {
  readConfig.mockResolvedValueOnce(configResponse(richSnapshot));
  await openEdit();
  press('Move origin 2 up');
  press('Path behavior 2');
  press('Move behavior 2 up');
  press('Clear logging');
  press('Remove custom error 1');
  press('Save changes');
  const retained = { ...richSnapshot };
  delete retained.Logging;
  delete retained.CustomErrorResponses;
  const { Origins, CacheBehaviors } = richSnapshot;
  expect(writeInput(UpdateDistributionCommand)).toStrictEqual({
    Id: ID,
    IfMatch: ETAG,
    DistributionConfig: {
      ...retained,
      Origins: { Quantity: 2, Items: [...(Origins?.Items ?? [])].reverse() },
      CacheBehaviors: { Quantity: 2, Items: [...(CacheBehaviors?.Items ?? [])].reverse() },
    },
  });
});

describe('a stale version', () => {
  const external: DistributionConfig = {
    ...snapshot,
    DefaultRootObject: 'external.html',
    Comment: 'Changed outside Studio',
    DefaultCacheBehavior: { ...editBehavior, CachePolicyId: CUSTOM_POLICY },
  };
  const entries = [
    ['the flash action', 'Reload'],
    ['the footer', 'Reload distribution'],
  ] as const;

  function policyText() {
    return select('Cache policy').findTrigger().getElement();
  }

  function flashItems() {
    return createWrapper().findFlashbar()?.findItems() ?? [];
  }

  function staleNotice() {
    return present(flashItems()[0]?.findContent(), 'stale version notice').getElement();
  }

  function reloadButton(action: (typeof entries)[number][1]) {
    if (action === 'Reload distribution') return button(action);
    return present(createWrapper(staleNotice()).findButton(), 'flash action').getElement();
  }

  async function saveStale() {
    write.mockRejectedValueOnce(refusal(412, 'PreconditionFailed', 'The ETag is stale'));
    const view = await openEdit();
    await waitFor(() => expect(policyText()).toHaveTextContent(MANAGED_DESCRIPTION));
    enter('Comment', CHANGED);
    press('Save changes');
    await waitFor(() => expect(staleNotice()).toHaveTextContent(CONFLICT));
    expect(reloadButton('Reload')).toHaveTextContent('Reload');
    expectStaleDraft();
    return view;
  }

  function expectStaleDraft() {
    expect(staleNotice()).toHaveTextContent(CONFLICT);
    expect(screen.queryByText(EDIT_GUIDANCE)).not.toBeInTheDocument();
    expect(input('Comment')).toHaveValue(CHANGED);
    expect(button('Save changes')).toBeDisabled();
    expect(readConfig).toHaveBeenCalledTimes(1);
    expect(readParent).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledTimes(1);
  }

  /** The dialog's answers in the order its footer shows them. */
  const ANSWERS = ['Keep editing', 'Discard'] as const;

  async function discardAnswer(answer: (typeof ANSWERS)[number]) {
    await waitFor(() =>
      expect(createWrapper().findModal()?.findHeader().getElement()).toHaveTextContent('Discard what you entered?'),
    );
    const answers = createWrapper().findModal()?.findFooter()?.findAllButtons() ?? [];
    const chosen = present(answers[ANSWERS.indexOf(answer)], answer).getElement();
    expect(chosen).toHaveAccessibleName(answer);
    return chosen;
  }

  async function answerDiscard(answer: (typeof ANSWERS)[number]) {
    fireEvent.click(await discardAnswer(answer));
    expect(createWrapper().findModal()).toBeNull();
  }

  it('reloads once without asking after the draft returns to its starting values', async () => {
    await saveStale();
    enter('Comment', INITIAL_COMMENT);
    readConfig.mockResolvedValueOnce(configResponse(external, 'new-version'));
    press('Reload distribution');
    expect(createWrapper().findModal()).toBeNull();
    expect(await screen.findByDisplayValue('Changed outside Studio')).toBeInTheDocument();
    await waitFor(() => expect(policyText()).toHaveTextContent(CUSTOM_DESCRIPTION));
    expect(policyText()).toHaveTextContent(CUSTOM_POLICY);
    expect(readConfig).toHaveBeenCalledTimes(2);
    expect(readParent).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it.each(entries)('asks before reloading a changed draft from %s and keeps it on cancel', async (_entry, action) => {
    await saveStale();
    fireEvent.click(reloadButton(action));
    await discardAnswer('Keep editing');
    expectStaleDraft();
    await answerDiscard('Keep editing');
    expectStaleDraft();
  });

  it.each(entries)('reloads once from %s on discard and saves with the fresh version', async (_entry, action) => {
    await saveStale();
    readConfig.mockResolvedValueOnce(configResponse(external, 'new-version'));
    fireEvent.click(reloadButton(action));
    await answerDiscard('Discard');
    expect(await screen.findByDisplayValue('Changed outside Studio')).toBeInTheDocument();
    expect(flashItems()).toHaveLength(0);
    expect(readConfig).toHaveBeenCalledTimes(2);
    expect(readParent).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenCalledTimes(1);
    expect(screen.getByText(EDIT_GUIDANCE)).toBeVisible();
    expect(button('Save changes')).toBeDisabled();
    expect(screen.getByText(NO_CHANGES)).toBeVisible();
    expect(button('Save changes')).toHaveAccessibleDescription(NO_CHANGES);
    enter('Comment', CHANGED);
    press('Save changes');
    expect(write).toHaveBeenCalledTimes(2);
    expect(writeInput(UpdateDistributionCommand, 1)).toStrictEqual({
      Id: ID,
      IfMatch: 'new-version',
      DistributionConfig: { ...external, Comment: CHANGED },
    });
  });

  it.each([
    ['the flash action on a changed draft', 'Reload', true],
    ['the footer on a changed draft', 'Reload distribution', true],
    ['the flash action on an unchanged draft', 'Reload', false],
    ['the footer on an unchanged draft', 'Reload distribution', false],
  ] as const)('moves focus to the page once %s has reloaded it', async (_entry, action, changed) => {
    const user = userEvent.setup();
    await saveStale();
    if (!changed) enter('Comment', INITIAL_COMMENT);
    readConfig.mockResolvedValueOnce(configResponse(external, 'new-version'));
    await user.click(reloadButton(action));
    if (changed) await user.click(await discardAnswer('Discard'));
    expect(await screen.findByDisplayValue('Changed outside Studio')).toBeInTheDocument();
    // Named at once, for what is announced as focus lands, and not from the area's next render on.
    const target = present(main().querySelector<HTMLElement>('.aws-area-content'), 'content target');
    expect(target).toHaveFocus();
    expect(target).toHaveAccessibleName('Edit distribution');
  });

  it('leaves focus where the user moved it while the distribution was read again', async () => {
    const user = userEvent.setup();
    await saveStale();
    enter('Comment', INITIAL_COMMENT);
    const pending = hold();
    readConfig.mockReturnValueOnce(pending.promise);
    await user.click(button('Reload distribution'));
    expect(await screen.findByText('Loading distribution configuration…')).toBeInTheDocument();
    const outside = button('Language: English');
    act(() => outside.focus());
    await act(() => pending.resolve(configResponse(external, 'new-version')));
    expect(await screen.findByDisplayValue('Changed outside Studio')).toBeInTheDocument();
    expect(outside).toHaveFocus();
  });

  it('shows the read failure when a confirmed reload fails', async () => {
    await saveStale();
    readConfig.mockRejectedValueOnce(refusal(400, 'InvalidArgument', 'Could not inspect this resource'));
    press('Reload distribution');
    await answerDiscard('Discard');
    const failure = await screen.findByRole('alert');
    expect(failure).toHaveTextContent('Could not load distribution configuration.');
    expect(failure).toHaveTextContent('Could not inspect this resource');
    expect(within(failure).getByRole('button', { name: 'Retry' })).toBeEnabled();
    expect(document.body).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(readConfig).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('leaves without reloading when Cancel discards a stale draft', async () => {
    const { router } = await saveStale();
    press('Cancel');
    await answerDiscard('Keep editing');
    expectStaleDraft();
    press('Cancel');
    await answerDiscard('Discard');
    await heading(ID);
    expect(router.state.location.pathname).toBe(DETAIL);
    expect(readConfig).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledTimes(1);
  });
});

it('shows the logging bucket refusal and retains the bucket choice and other edited data', async () => {
  readConfig.mockResolvedValueOnce(configResponse(richSnapshot));
  write.mockRejectedValueOnce(refusal(400, 'InvalidArgument', 'The logging bucket does not grant ACL access'));
  await openEdit();
  choose('Logging enabled', 'true');
  enter('Logging prefix', 'logs/');
  press('Save changes');
  expect(await screen.findByText('Could not update distribution.')).toBeInTheDocument();
  expect(flash()).toHaveTextContent('The logging bucket does not grant ACL access');
  expect(select('Logging bucket').findTrigger().getElement()).toHaveTextContent('logs.example.test');
  expect(input('Logging prefix')).toHaveValue('logs/');
  expect(writeInput(UpdateDistributionCommand).DistributionConfig?.Logging).toStrictEqual({
    Enabled: true,
    Bucket: 'logs.example.test',
    IncludeCookies: false,
    Prefix: 'logs/',
  });
});

describe.each([
  {
    operation: 'GetDistribution',
    resource: 'distribution',
    request: readParent,
    answer: (id: string, comment: string) => parent(id, { ...snapshot, Comment: comment }),
  },
  {
    operation: 'GetDistributionConfig',
    resource: 'distribution configuration',
    request: readConfig,
    answer: (_id: string, comment: string) => configResponse({ ...snapshot, Comment: comment }),
  },
])('$operation', ({ operation, resource, request, answer }) => {
  it('announces loading while the read is pending', async () => {
    const pending = hold();
    request.mockReturnValueOnce(pending.promise);
    renderApp(EDIT);
    await waitFor(() => expect(request).toHaveBeenCalledWith({ Id: ID }, expect.any(AbortSignal)));
    expect(screen.getByText(`Loading ${resource}…`)).toBeInTheDocument();
    expect(screen.queryByText(EDIT_GUIDANCE)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    await act(() => pending.resolve(answer(ID, INITIAL_COMMENT)));
    expect(await screen.findByDisplayValue(INITIAL_COMMENT)).toBeInTheDocument();
    expect(screen.getByText(EDIT_GUIDANCE)).toBeVisible();
  });

  it('reopens following external changes and reads both answers afresh', async () => {
    const { router } = await openEdit();
    enter('Comment', CHANGED);
    await act(() => router.navigate(DISTRIBUTIONS_PATH));
    const rec = hold();
    request.mockReturnValueOnce(rec.promise);
    if (operation === 'GetDistribution') {
      readConfig.mockResolvedValueOnce(configResponse({ ...snapshot, Comment: 'Reopened read' }));
    }
    await act(() => router.navigate(EDIT));
    expect(await screen.findByText(`Loading ${resource}…`)).toBeInTheDocument();
    expect(screen.queryByDisplayValue(CHANGED)).not.toBeInTheDocument();
    await act(() => rec.resolve(answer(ID, 'Reopened read')));
    expect(await screen.findByDisplayValue('Reopened read')).toBeInTheDocument();
    expect(readConfig).toHaveBeenCalledTimes(2);
    expect(readParent).toHaveBeenCalledTimes(2);
  });

  it.each([
    [
      'denied',
      refusal(403, 'AccessDenied', 'Denied by the local policy'),
      ['Access denied', 'Denied by the local policy'],
    ],
    [
      'engine unreachable',
      new TypeError('network error'),
      ['The EmuForge engine did not answer.', 'Reconnect to the engine and retry.'],
    ],
    [
      'emulator unreachable',
      refusal(503, 'EmulatorUnavailable', 'Port did not answer'),
      ['The emulator did not answer.', 'Start the local emulator and retry.', 'Port did not answer'],
    ],
    [
      'service refusal',
      refusal(400, 'InvalidArgument', 'Could not inspect this resource'),
      ['InvalidArgument', 'Could not inspect this resource'],
    ],
    ['unreadable refusal', refusal(403, 'SyntaxError', 'SDK failed to decode response'), ['HTTP 403']],
  ] as const)('shows the %s state', async (_name, error, lines) => {
    request.mockRejectedValueOnce(error);
    renderApp(EDIT);
    const failure = await screen.findByRole('alert');
    for (const line of lines) expect(failure).toHaveTextContent(line);
    if (lines[0] === 'InvalidArgument' || lines[0] === 'HTTP 403') {
      expect(failure).toHaveTextContent(`Could not load ${resource}.`);
    }
    expect(failure).not.toHaveTextContent('SDK failed to decode response');
    expect(screen.queryByText(EDIT_GUIDANCE)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('names the unsupported operation and leaves editing unavailable', async () => {
    request.mockRejectedValueOnce(refusal(501, 'NotImplemented'));
    renderApp(EDIT);
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(
      screen.getByText(
        `The emulator answered 501 Not Implemented for ${operation}, so Studio cannot show the ${resource}.`,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(EDIT_GUIDANCE)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('retries a recoverable failure and replaces it with the current settings', async () => {
    request.mockRejectedValueOnce(refusal(400, 'InvalidArgument', 'Recoverable refusal'));
    renderApp(EDIT);
    fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByDisplayValue(INITIAL_COMMENT)).toBeInTheDocument();
    expect(request.mock.calls.map(([input]) => input)).toStrictEqual([{ Id: ID }, { Id: ID }]);
    expect(screen.queryByText('Recoverable refusal')).not.toBeInTheDocument();
  });

  it('aborts a superseded read and ignores it if the reply arrives last', async () => {
    const old = hold();
    request.mockReturnValueOnce(old.promise);
    const { router } = renderApp(EDIT);
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    const current = 'CURRENT';
    readParent.mockImplementation(async ({ Id }) => parent(Id));
    readConfig.mockResolvedValue(configResponse({ ...snapshot, Comment: 'New visit' }));
    await act(() => router.navigate(editDistributionPath(current)));
    const field = await screen.findByDisplayValue('New visit');
    await act(() => old.resolve(answer(ID, 'Old visit')));
    expect(request.mock.calls[0]?.[1].aborted).toBe(true);
    expect(field).toHaveValue('New visit');
    expect(screen.queryByDisplayValue('Old visit')).not.toBeInTheDocument();
    expect(request.mock.calls.map(([input]) => input)).toStrictEqual([{ Id: ID }, { Id: current }]);
  });
});

describe.each([
  { operation: 'CreateDistribution', tagged: false, editing: false, id: CREATED },
  { operation: 'CreateDistributionWithTags', tagged: true, editing: false, id: CREATED },
  { operation: 'UpdateDistribution', tagged: false, editing: true, id: ID },
])('$operation', ({ operation, tagged, editing, id }) => {
  const action = editing ? 'Save changes' : 'Create distribution';
  const result = `${editing ? 'Updated' : 'Created'} distribution ${id} in your local emulator.`;

  async function prepare() {
    const view = editing ? await openEdit() : await openCreate();
    if (!editing) await fillCreate();
    if (tagged) tag('team', 'operations');
    enter('Comment', CHANGED);
    return view;
  }

  it('announces pending work and blocks a second submission while the request is in flight', async () => {
    const pending = hold();
    write.mockReturnValueOnce(pending.promise);
    await prepare();
    const form = present(button(action).closest('form'), 'distribution form');
    press(action);
    fireEvent.submit(form);
    expect(write).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText('Saving…', { selector: '[aria-live="polite"].aws-area-announcer > span' }),
    ).toBeInTheDocument();
    expect(button('Cancel')).toBeDisabled();
    await act(() => pending.resolve(parent(CREATED)));
    await heading(id);
    expect(flash()).toHaveTextContent(result);
  });

  it('reports the refused operation and reason, retains inputs and does not retry automatically', async () => {
    write.mockRejectedValueOnce(refusal(400, 'InvalidArgument', 'The emulator refused the configuration'));
    await prepare();
    press(action);
    expect(
      await screen.findByText(editing ? 'Could not update distribution.' : 'Could not create distribution.'),
    ).toBeInTheDocument();
    expect(flash()).toHaveTextContent(operation);
    expect(flash()).toHaveTextContent('InvalidArgument');
    expect(flash()).toHaveTextContent('The emulator refused the configuration');
    expect(input('Comment')).toHaveValue(CHANGED);
    if (tagged) expect(screen.getByRole('textbox', { name: 'Key' })).toHaveValue('team');
    expect(button(action)).toBeEnabled();
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('keeps the submitted action visible but unavailable after an actual 501', async () => {
    write.mockRejectedValueOnce(refusal(501, 'NotImplemented'));
    await prepare();
    press(action);
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(flash()).toHaveTextContent(operation);
    if (editing) expect(screen.queryByText(EDIT_GUIDANCE)).not.toBeInTheDocument();
    expect(button(action)).toHaveAttribute('aria-disabled', 'true');
    expect(input('Comment')).toHaveValue(CHANGED);
    press(action);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('invalidates affected reads and keeps the success message as detail opens before auxiliary reads', async () => {
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    const tags = hold();
    const monitoring = hold();
    readTags.mockReturnValueOnce(tags.promise);
    readMonitoring.mockReturnValueOnce(monitoring.promise);
    write.mockResolvedValueOnce(parent(CREATED));
    const { router } = await prepare();
    press(action);
    await heading(id);
    expect(router.state.location.pathname).toBe(distributionPath(id));
    expect(flash()).toHaveTextContent(result);
    for (const key of [
      DISTRIBUTIONS_KEY,
      distributionKey(id),
      distributionConfigKey(id),
      tagsKey(ARN),
      monitoringKey(id),
    ]) {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: key, refetchType: 'none' });
    }
    expect(readParent.mock.lastCall?.[0]).toStrictEqual({ Id: id });
    await waitFor(() => {
      expect(readTags.mock.lastCall?.[0]).toStrictEqual({ Resource: ARN });
      expect(readMonitoring.mock.lastCall?.[0]).toStrictEqual({ DistributionId: id });
    });
    expect(screen.queryByText(NO_TAGS)).not.toBeInTheDocument();
    expect(screen.queryByText(NO_MONITORING)).not.toBeInTheDocument();
    await act(() => tags.resolve({ Tags: { Items: [] } }));
    expect(await screen.findByText(NO_TAGS)).toBeInTheDocument();
    expect(flash()).toHaveTextContent(result);
    await act(() =>
      monitoring.resolve({
        MonitoringSubscription: { RealtimeMetricsSubscriptionConfig: { RealtimeMetricsSubscriptionStatus: 'Enabled' } },
      }),
    );
    expect(await screen.findByRole('heading', { name: 'Monitoring subscription' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Loading monitoring subscription…')).not.toBeInTheDocument());
    expect(flash()).toHaveTextContent(result);
  });

  it('keeps the success handover when monitoring finishes before tags', async () => {
    const tags = hold();
    readTags.mockReturnValueOnce(tags.promise);
    write.mockResolvedValueOnce(parent(CREATED));
    await prepare();
    press(action);
    expect(await screen.findByText(NO_MONITORING)).toBeInTheDocument();
    expect(screen.queryByText(NO_TAGS)).not.toBeInTheDocument();
    expect(flash()).toHaveTextContent(result);
    expect(readTags).toHaveBeenCalledTimes(1);
    await act(() => tags.resolve({ Tags: { Items: [] } }));
    expect(await screen.findByText(NO_TAGS)).toBeInTheDocument();
    expect(flash()).toHaveTextContent(result);
  });

  it('keeps success beside a fresh destination read failure on the correct detail route', async () => {
    write.mockResolvedValueOnce(parent(CREATED));
    const { router } = await prepare();
    readParent.mockRejectedValueOnce(refusal(400, 'InvalidArgument', 'Detail could not be read'));
    press(action);
    const failure = await screen.findByText('Could not load distribution.');
    expect(failure.closest('[role="alert"]')).toHaveTextContent('InvalidArgument: Detail could not be read');
    expect(flash()).toHaveTextContent(result);
    expect(router.state.location.pathname).toBe(distributionPath(id));
    expect(readParent.mock.lastCall?.[0]).toStrictEqual({ Id: id });
    expect(readTags).not.toHaveBeenCalled();
    expect(readMonitoring).not.toHaveBeenCalled();
  });
});
