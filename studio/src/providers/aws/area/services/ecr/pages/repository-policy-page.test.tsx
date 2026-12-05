import {
  DescribeRepositoriesCommand,
  GetRepositoryPolicyCommand,
  SetRepositoryPolicyCommand,
  type ECRClient,
  type SetRepositoryPolicyCommandInput,
} from '@aws-sdk/client-ecr';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { AreaRootContext } from '../../../area-root';
import { PageFlashContext } from '../../../components/page-flash';
import { repositoryPath, repositoryPolicyPath } from '../paths';
import { RepositoryPolicyPage } from './repository-policy-page';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

it('asks before discarding a force-only change and sends force with the original text', async () => {
  const repositoryName = 'team/app';
  const policyText = '{\n "Statement" : [{"Effect" : "Allow"}]\n}';
  let answer!: (value: object) => void;
  const response = new Promise<object>((resolve) => {
    answer = resolve;
  });
  const save = vi.fn<(_input: SetRepositoryPolicyCommandInput) => Promise<object>>(() => response);
  const handOver = vi.fn();
  const send = vi.fn((command: object) => {
    if (command instanceof DescribeRepositoriesCommand) return Promise.resolve({ repositories: [{ repositoryName }] });
    if (command instanceof GetRepositoryPolicyCommand) return Promise.resolve({ policyText });
    if (command instanceof SetRepositoryPolicyCommand) return save(command.input);
    throw new Error(`Unexpected request: ${command.constructor.name}`);
  });
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);

  function Area() {
    const root = useRef<HTMLDivElement>(null);
    return (
      <AreaRootContext.Provider value={root}>
        <PageFlashContext.Provider value={{ handOver, show: vi.fn() }}>
          <div ref={root}>
            <RepositoryPolicyPage
              connection={{ engineOrigin: 'http://127.0.0.1:8326', result: undefined }}
              params={{}}
            />
          </div>
        </PageFlashContext.Provider>
      </AreaRootContext.Provider>
    );
  }

  render(
    <MemoryRouter initialEntries={[repositoryPolicyPath(repositoryName)]}>
      <QueryClientProvider client={new QueryClient()}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );

  const toggle = await screen.findByRole('checkbox', { name: 'Allow a policy that blocks later changes' });
  expect(toggle).not.toBeChecked();
  expect(toggle).toHaveAccessibleDescription(
    'Sent as force. Without it, the emulator refuses a policy that would deny setting the repository policy again. Delete repository policy still removes such a policy.',
  );
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText('Discard what you entered?')).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
  expect(toggle).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(save.mock.calls).toEqual([[{ repositoryName, policyText, force: true }]]));
  expect(toggle).toBeDisabled();
  await act(async () => answer({ policyText }));
  expect(handOver).toHaveBeenCalledWith(repositoryPath(repositoryName), [expect.objectContaining({ type: 'success' })]);
});
