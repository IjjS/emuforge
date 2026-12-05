import {
  DescribeRepositoriesCommand,
  GetLifecyclePolicyCommand,
  GetLifecyclePolicyPreviewCommand,
  GetRepositoryPolicyCommand,
  PutLifecyclePolicyCommand,
  SetRepositoryPolicyCommand,
  type ECRClient,
} from '@aws-sdk/client-ecr';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { useAreaFlash } from '../../../components/use-area-flash';
import { LifecyclePolicyPage } from '../pages/lifecycle-policy-page';
import { RepositoryPolicyPage } from '../pages/repository-policy-page';
import { lifecyclePolicyPath, repositoryPath, repositoryPolicyPath } from '../paths';
import { EXAMPLE_LIFECYCLE_POLICY, EXAMPLE_REPOSITORY_POLICY } from '../policy-text';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const name = 'team/app';
const endpoint = 'http://127.0.0.1:8326';
const emulator = { port: 9326, endpoint: 'https://127.0.0.1:9326' };
const connected = { kind: 'connected', checkedAt: 0, emulator } as const;
const metadata = { httpStatusCode: 200 };
const describeRepository = vi.fn();
const readPolicy = vi.fn();
const savePolicy = vi.fn();
const send = vi.fn();

const policyPages = [
  {
    kind: 'repository',
    label: 'Policy document',
    constraint: 'Up to 10,240 characters. A JSON policy document.',
    Page: RepositoryPolicyPage,
    path: repositoryPolicyPath,
    stored: '{\n "Statement" : [{"Effect" : "Allow"}]\n}',
    example: EXAMPLE_REPOSITORY_POLICY,
    readCommand: GetRepositoryPolicyCommand,
    readOperation: 'GetRepositoryPolicy',
    saveCommand: SetRepositoryPolicyCommand,
    saveOperation: 'SetRepositoryPolicy',
    missing: 'RepositoryPolicyNotFoundException',
    textMember: 'policyText',
    confirmation: 'Repository policy of team/app saved.',
    max: 10240,
  },
  {
    kind: 'lifecycle',
    label: 'Lifecycle policy document',
    constraint: '100 to 30,720 characters. A JSON document with a list of rules.',
    Page: LifecyclePolicyPage,
    path: lifecyclePolicyPath,
    stored: JSON.stringify(JSON.parse(EXAMPLE_LIFECYCLE_POLICY)),
    example: EXAMPLE_LIFECYCLE_POLICY,
    readCommand: GetLifecyclePolicyCommand,
    readOperation: 'GetLifecyclePolicy',
    saveCommand: PutLifecyclePolicyCommand,
    saveOperation: 'PutLifecyclePolicy',
    missing: 'LifecyclePolicyNotFoundException',
    textMember: 'lifecyclePolicyText',
    confirmation: 'Lifecycle policy of team/app saved.',
    max: 30720,
  },
] as const;

function refusal(code: string, message: string, status = 400) {
  return { name: code, message, $fault: 'client', $metadata: { httpStatusCode: status } };
}

const failures = [
  { label: 'engine silence', error: new TypeError('Failed to fetch'), text: 'did not answer' },
  {
    label: 'emulator not started',
    error: refusal('EmulatorUnavailable', 'Start the emulator.', 502),
    connection: {
      kind: 'emulator-unreachable',
      checkedAt: 0,
      emulator,
      reason: 'not_started',
      message: 'Start the emulator.',
    } as const,
    text: 'Not started on port 9326',
  },
  {
    label: 'emulator silence',
    error: refusal('EmulatorTimeout', 'The emulator timed out.', 502),
    text: 'The emulator did not answer',
  },
  { label: '501', error: refusal('NotImplemented', 'Refused.', 501), text: 'Not implemented by the emulator' },
  {
    label: 'access denied',
    error: refusal('AccessDeniedException', 'Missing permission.', 403),
    text: 'Missing permission.',
  },
  {
    label: 'other refusal',
    error: refusal('InvalidParameterException', 'Invalid input.'),
    text: 'InvalidParameterException: Invalid input.',
  },
];

function button(name: string) {
  return screen.getByRole('button', { name });
}

function change(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

describe.each(policyPages)('the $kind policy editor', (policy) => {
  const {
    Page,
    kind,
    label,
    path,
    stored,
    example,
    readCommand,
    saveCommand,
    textMember,
    readOperation,
    saveOperation,
  } = policy;
  const initial = kind === 'repository' ? stored : example;

  beforeEach(() => {
    describeRepository.mockReset().mockResolvedValue({ repositories: [{ repositoryName: name }], $metadata: metadata });
    readPolicy.mockReset().mockResolvedValue({ [textMember]: stored, $metadata: metadata });
    savePolicy.mockReset().mockResolvedValue({ $metadata: metadata });
    send.mockReset().mockImplementation((command: object) => {
      if (command instanceof DescribeRepositoriesCommand) return describeRepository(command);
      if (command instanceof readCommand) return readPolicy(command);
      if (command instanceof saveCommand) return savePolicy(command);
      if (command instanceof GetLifecyclePolicyPreviewCommand) {
        return Promise.reject(refusal('LifecyclePolicyPreviewNotFoundException', 'No preview.'));
      }
      throw new Error(`Unexpected request: ${command.constructor.name}`);
    });
    vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
  });

  function open(address = path(name), result: AreaConnection['result'] = connected) {
    const resources = vi.fn();
    function Area() {
      const root = useRef<HTMLDivElement>(null);
      const location = useLocation();
      const editing = location.pathname === path(name).split('?')[0];
      const { pageFlash, shown } = useAreaFlash(location.pathname, editing ? 0 : 1, true);
      return (
        <AreaRootContext.Provider value={root}>
          <div ref={root}>
            <PageResourcesContext.Provider value={resources}>
              <PageFlashContext.Provider value={pageFlash}>
                <div aria-label="Page results" role="region">
                  {shown?.items.map(({ key, item }) => (
                    <div key={key}>
                      {item.header} {item.content}
                    </div>
                  ))}
                </div>
                {editing && <Page params={{}} connection={{ engineOrigin: endpoint, result }} />}
                <output aria-label="Address">{location.pathname + location.search}</output>
              </PageFlashContext.Provider>
            </PageResourcesContext.Provider>
          </div>
        </AreaRootContext.Provider>
      );
    }
    const view = render(
      <MemoryRouter initialEntries={[address]}>
        <QueryClientProvider client={new QueryClient()}>
          <Area />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    return { ...view, resources };
  }

  function results() {
    return screen.getByRole('region', { name: 'Page results' });
  }

  const field = () => screen.findByRole('textbox', { name: label });

  it.each(['absent', 'ill-formed', 'not held'])('shows repository not found for a %s name', async (condition) => {
    describeRepository.mockResolvedValue({ repositories: [], $metadata: metadata });
    const url = condition === 'absent' ? path(name).split('?')[0] : path(condition === 'ill-formed' ? 'Bad' : name);
    open(url);
    expect(await screen.findByRole('heading', { name: 'Repository not found' })).toBeInTheDocument();
    expect(describeRepository).toHaveBeenCalledTimes(condition === 'not held' ? 1 : 0);
    expect(readPolicy).not.toHaveBeenCalled();
    expect(send.mock.calls.some(([command]) => command instanceof GetLifecyclePolicyPreviewCommand)).toBe(false);
  });

  it.each(['repository', 'policy'].flatMap((read) => failures.map((failure) => ({ read, ...failure }))))(
    'shows $label from the $read read and opens the form on retry',
    async ({ read, error, text, connection }) => {
      const query = read === 'repository' ? describeRepository : readPolicy;
      query.mockRejectedValueOnce(error);
      const { container } = open(path(name), connection ?? connected);
      const retry = await screen.findByRole('button', { name: 'Retry' });
      expect(container).toHaveTextContent(text);
      if (text === 'Not implemented by the emulator') {
        expect(container).toHaveTextContent(read === 'repository' ? 'DescribeRepositories' : readOperation);
      }
      if (read === 'repository') expect(readPolicy).not.toHaveBeenCalled();
      expect(screen.queryByRole('textbox', { name: label })).toBeNull();
      fireEvent.click(retry);
      expect(await field()).toHaveValue(initial);
      expect(query).toHaveBeenCalledTimes(2);
    },
  );

  it('loads the stored text with its constraint and names the frame resources', async () => {
    const { resources } = open();
    expect(screen.getByText('Loading repository')).toBeInTheDocument();
    const input = await field();
    expect(input).toHaveValue(initial);
    expect(input).toHaveAccessibleDescription(policy.constraint);
    expect(resources).toHaveBeenCalledWith({ word: 'repositories' });
    expect(screen.queryByRole('button', { name: 'Use example' })).toBeNull();
    expect(describeRepository.mock.calls[0]?.[0].input).toEqual({ repositoryNames: [name] });
    expect(readPolicy.mock.calls[0]?.[0].input).toEqual({ repositoryName: name });
  });

  it('offers an example for an empty field and inserts it only when chosen', async () => {
    readPolicy.mockRejectedValueOnce(refusal(policy.missing, 'No policy.'));
    open();
    const input = await field();
    expect(input).toHaveValue('');
    expect(screen.getByText('An example the emulator accepts.')).toBeInTheDocument();
    fireEvent.click(button('Use example'));
    expect(input).toHaveValue(example);
    expect(screen.queryByRole('button', { name: 'Use example' })).toBeNull();
    expect(savePolicy).not.toHaveBeenCalled();
  });

  it.each([
    { value: '', message: 'Enter a policy document.' },
    { value: `["${'x'.repeat(100)}"]`, message: 'The text is not a JSON object.' },
    {
      value: `{"a":"${'😀'.repeat(policy.max - 7)}"}`,
      message: `The text is longer than ${policy.max.toLocaleString('en-US')} characters.`,
    },
    ...(kind === 'lifecycle'
      ? [{ value: `{"a":"${'😀'.repeat(91)}"}`, message: 'The text is shorter than 100 characters.' }]
      : []),
  ])('focuses the document and reports $message', async ({ value, message }) => {
    open();
    const input = await field();
    change(input, value);
    fireEvent.click(button('Save changes'));
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(input).toHaveFocus();
    expect(savePolicy).not.toHaveBeenCalled();
  });

  it('reports no changes without sending a save', async () => {
    open();
    await field();
    fireEvent.click(button('Save changes'));
    expect(results()).toHaveTextContent('Nothing was changed.');
    expect(savePolicy).not.toHaveBeenCalled();
  });

  it('locks the form during one save and hands over the flash without rereading the editor', async () => {
    let answer!: (value: object) => void;
    savePolicy.mockReturnValueOnce(
      new Promise<object>((resolve) => {
        answer = resolve;
      }),
    );
    open();
    const input = await field();
    const draft = ` ${example}\n`;
    change(input, draft);
    fireEvent.click(button('Save changes'));
    await waitFor(() => expect(savePolicy).toHaveBeenCalledTimes(1));
    expect(savePolicy.mock.calls[0]?.[0].input).toEqual({ repositoryName: name, [textMember]: draft });
    expect(input).toBeDisabled();
    expect(button('Save changes')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Saving changes')).toBeInTheDocument();
    const form = input.closest('form');
    if (!form) throw new Error('Expected the document form');
    fireEvent.submit(form);

    await act(async () => answer({ $metadata: metadata }));
    expect(screen.getByLabelText('Address')).toHaveTextContent(repositoryPath(name));
    expect(results()).toHaveTextContent(policy.confirmation);
    expect(savePolicy).toHaveBeenCalledTimes(1);
    expect(readPolicy).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['InvalidParameterException', 'Rule priority was refused.', 400, 'InvalidParameterException'],
    ['AccessDeniedException', 'Setting this policy was denied.', 403, 'Access denied'],
    ['NotImplemented', 'Refused.', 501, 'Not implemented by the emulator'],
  ])('keeps the draft after a %s save response', async (code, message, status, feedback) => {
    savePolicy.mockRejectedValueOnce(refusal(code, message, status));
    open();
    const input = await field();
    const draft = ` ${example}\n`;
    change(input, draft);
    const toggle = screen.queryByRole('checkbox', { name: 'Allow a policy that blocks later changes' });
    if (toggle) fireEvent.click(toggle);
    fireEvent.click(button('Save changes'));
    expect(await within(results()).findByText(feedback, { exact: false })).toBeInTheDocument();
    expect(results()).toHaveTextContent(saveOperation);
    if (status === 501) expect(button('Save changes')).toHaveAttribute('aria-disabled', 'true');
    else expect(results()).toHaveTextContent(message);
    expect(input).toHaveValue(draft);
    if (toggle) expect(toggle).toBeChecked();
  });

  it('cancels an unchanged form without a question', async () => {
    open();
    await field();
    fireEvent.click(button('Cancel'));
    expect(screen.getByLabelText('Address')).toHaveTextContent(repositoryPath(name));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks before discarding changes and restores focus on Keep editing', async () => {
    open();
    const input = await field();
    const draft = ` ${example}\n`;
    change(input, draft);
    fireEvent.click(button('Cancel'));
    expect(screen.getByRole('dialog', { name: 'Discard what you entered?' })).toBeInTheDocument();
    fireEvent.click(button('Keep editing'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button('Cancel')).toHaveFocus();
    expect(input).toHaveValue(draft);
    fireEvent.click(button('Cancel'));
    fireEvent.click(button('Discard'));
    expect(screen.getByLabelText('Address')).toHaveTextContent(repositoryPath(name));
    expect(savePolicy).not.toHaveBeenCalled();
  });

  if (kind === 'repository') {
    it('starts with force off, asks on cancel when only force changed, and sends force with unchanged text', async () => {
      open();
      await field();
      const toggle = screen.getByRole('checkbox', { name: 'Allow a policy that blocks later changes' });
      expect(toggle).not.toBeChecked();
      expect(toggle).toHaveAccessibleDescription(
        'Sent as force. Without it, the emulator refuses a policy that would deny setting the repository policy again. Delete repository policy still removes such a policy.',
      );
      fireEvent.click(toggle);
      fireEvent.click(button('Cancel'));
      expect(screen.getByRole('dialog', { name: 'Discard what you entered?' })).toBeInTheDocument();
      fireEvent.click(button('Keep editing'));
      expect(toggle).toBeChecked();
      fireEvent.click(button('Save changes'));
      await waitFor(() => expect(savePolicy).toHaveBeenCalledTimes(1));
      expect(savePolicy.mock.calls[0]?.[0].input).toEqual({ repositoryName: name, policyText: stored, force: true });
      await waitFor(() => expect(results()).toHaveTextContent(policy.confirmation));
    });
  }

  if (kind === 'lifecycle') {
    it('preserves stored text when compacting changes its representation and omits force', async () => {
      const distinct = '{"rules":[],"rules":[1]}';
      readPolicy.mockResolvedValueOnce({ lifecyclePolicyText: distinct, $metadata: metadata });
      open();
      expect(await field()).toHaveValue(distinct);
      expect(screen.queryByRole('checkbox', { name: 'Allow a policy that blocks later changes' })).toBeNull();
    });
  }
});
