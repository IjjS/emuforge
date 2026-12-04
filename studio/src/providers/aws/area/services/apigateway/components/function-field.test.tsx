import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { lambdaFunctionChoices } from '../../../components/lambda-function-choices';
import { FunctionField } from './function-field';

vi.mock('../../../components/lambda-function-choices', { spy: true });

const engineOrigin = 'http://127.0.0.1:9682';
const endpoint = 'https://127.0.0.1:9683';
const connected: AreaConnection = {
  engineOrigin,
  result: { kind: 'connected', checkedAt: 1, emulator: { endpoint, port: 9683 } },
};
const stopped: AreaConnection = {
  engineOrigin,
  result: {
    kind: 'emulator-unreachable',
    reason: 'not_started',
    message: 'The emulator is stopped.',
    checkedAt: 1,
    emulator: { endpoint, port: 9683 },
  },
};
const item = {
  name: 'orders',
  arn: 'arn:aws:lambda:us-west-2:123456789012:function:orders',
  runtime: 'nodejs22.x',
  description: 'Handles orders',
};
const { lambdaFunctionChoices: originalChoices } = await vi.importActual<
  typeof import('../../../components/lambda-function-choices')
>('../../../components/lambda-function-choices');
const read = vi.fn<ReturnType<typeof lambdaFunctionChoices>['read']>();

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(lambdaFunctionChoices).mockImplementation((origin) => ({ ...originalChoices(origin), read }));
});

function renderField(connection = connected) {
  const user = userEvent.setup();
  const onChange = vi.fn();
  const onAllowChange = vi.fn();
  const { container } = render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <FunctionField connection={connection} value={undefined} onChange={onChange} onAllowChange={onAllowChange} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  const wrapper = createWrapper(container);
  const field = wrapper.findFormField();
  const select = field && createWrapper(field.getElement()).findSelect();
  if (!field || !select) throw new Error('Missing function choice');
  return { field, select, onChange, onAllowChange, user, wrapper };
}

it('reads on opening the choice and offers the function by its ARN with its name, runtime and description', async () => {
  read.mockResolvedValueOnce({ items: [item] });
  const { field, select, onChange, user } = renderField();
  expect(select.findTrigger().getElement()).toHaveAccessibleName('Lambda function Choose a Lambda function');
  expect(field.findDescription()?.getElement()).toHaveTextContent('A function the emulator holds.');
  expect(read).not.toHaveBeenCalled();
  await user.click(select.findTrigger().getElement());
  await waitFor(() =>
    expect(select.findDropdown().findOptionByValue(item.arn)?.getElement()).toHaveTextContent(
      `${item.name}${item.runtime} · ${item.description}`,
    ),
  );
  select.selectOptionByValue(item.arn);
  expect(onChange).toHaveBeenCalledWith(item);
  read.mockResolvedValueOnce({ items: [] });
  await user.click(select.findTrigger().getElement());
  await waitFor(() => expect(screen.getByText('No functions in the emulator')).toBeVisible());
  expect(read).toHaveBeenCalledTimes(2);
});

it('describes the empty function choice and checks permission by default', async () => {
  read.mockResolvedValueOnce({ items: [] });
  const { select, onAllowChange, user, wrapper } = renderField();
  const checkbox = wrapper.findCheckbox()?.findNativeInput().getElement();
  expect(checkbox).toHaveAccessibleName('Allow API Gateway to invoke this function');
  expect(checkbox).toBeChecked();
  expect(checkbox).toHaveAccessibleDescription(
    "Adds a permission to the function's resource policy for this API. Without it the emulator answers 500.",
  );
  await user.click(screen.getByRole('checkbox', { name: 'Allow API Gateway to invoke this function' }));
  expect(onAllowChange).toHaveBeenCalledWith(false);
  await user.click(select.findTrigger().getElement());
  await waitFor(() => expect(select.findDropdown().getElement()).toHaveTextContent('No functions in the emulator'));
});

const operation = 'ListFunctions';
const emulatorFailure = { kind: 'emulator-did-not-answer', operation, message: 'Request timed out.' } as const;

it.each<{ failure: RequestFailure; status: string; connection?: AreaConnection }>([
  {
    failure: { kind: 'not-implemented', operation },
    status: 'Not implemented by the emulator. The emulator answered 501 Not Implemented for ListFunctions.',
  },
  {
    failure: { kind: 'access-denied', operation, message: 'No functions for this caller' },
    status: 'Access denied. ListFunctions was refused: No functions for this caller',
  },
  {
    failure: { kind: 'other', operation, code: 'Denied', message: 'Function list refused' },
    connection: stopped,
    status: 'Denied: Function list refused',
  },
  { failure: emulatorFailure, connection: stopped, status: 'Not started on port 9683' },
  { failure: emulatorFailure, status: 'The emulator did not answer' },
  {
    failure: { kind: 'engine-did-not-answer', operation },
    status: `The EmuForge engine at ${engineOrigin} did not answer`,
  },
])('shows $status for ListFunctions and restores the options on Retry', async ({ failure, status, connection }) => {
  read.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValueOnce({ items: [item] });
  const { select, user } = renderField(connection);
  await user.click(select.findTrigger().getElement());
  await waitFor(() =>
    expect(select.findStatusIndicator()?.getElement()).toHaveTextContent(
      `The functions could not be loaded: ${status}`,
    ),
  );
  expect(select.findDropdown().findOptionByValue(item.arn)).toBeNull();
  const retry = select.findErrorRecoveryButton()?.getElement();
  if (!retry) throw new Error('Missing Retry in the choice');
  expect(retry).toHaveTextContent('Retry');
  await user.click(retry);
  await waitFor(() =>
    expect(select.findDropdown().findOptionByValue(item.arn)?.getElement()).toHaveTextContent(item.name),
  );
});
