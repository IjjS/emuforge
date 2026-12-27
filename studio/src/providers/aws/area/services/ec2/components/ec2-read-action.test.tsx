import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState } from '../../../components/failure-states';
import { Ec2ReadButton, Ec2ReadFailure } from './ec2-read-action';

const connection: AreaConnection = {
  engineOrigin: 'http://127.0.0.1:8398',
  result: { kind: 'connected', checkedAt: 0, emulator: { port: 9398, endpoint: 'https://127.0.0.1:9398' } },
};

function show(failure: RequestFailure) {
  const onRead = vi.fn();
  const { container } = render(
    <MemoryRouter>
      <Ec2ReadButton iconName="refresh" ariaLabel="Refresh" failure={failure} onRead={onRead} />
      <Ec2ReadFailure failure={failure} state={readFailureState(failure, connection, 'thing list')} onRetry={onRead} />
    </MemoryRouter>,
  );
  const page = createWrapper(container);
  const buttons = page.findAllButtons();
  expect(buttons).toHaveLength(2);
  return { onRead, page, buttons, container };
}

it('names an operation answered 501 and makes Refresh and Retry unavailable', () => {
  const { onRead, page, buttons, container } = show({ kind: 'not-implemented', operation: 'DescribeThings' });
  expect(page.findStatusIndicator()?.getElement()).toHaveTextContent('Not implemented by the emulator');
  expect(container).toHaveTextContent('501 Not Implemented for DescribeThings, so Studio cannot show the thing list.');
  for (const button of buttons) {
    expect(button.isDisabled()).toBe(true);
    act(() => button.focus());
    expect(button.findDisabledReason()?.getElement()).toHaveTextContent('501 Not Implemented for DescribeThings.');
    act(() => button.click());
  }
  expect(onRead).not.toHaveBeenCalled();
});

it('leaves both callable after a failure that can pass', () => {
  const { onRead, page, buttons } = show({ kind: 'access-denied', operation: 'DescribeThings', message: 'No policy' });
  expect(page.findStatusIndicator()?.getElement()).toHaveTextContent('Access denied');
  for (const button of buttons) {
    expect(button.isDisabled()).toBe(false);
    act(() => button.click());
  }
  expect(onRead).toHaveBeenCalledTimes(2);
});
