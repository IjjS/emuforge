import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it } from 'vitest';

import type { TrustedEntityValues } from './create-role-rules';
import { TrustedEntityStep } from './trusted-entity-step';

function Step() {
  const [values, setValues] = useState<TrustedEntityValues>({
    type: 'aws-service',
    principal: '',
    account: 'this',
    accountId: '',
    requireExternalId: false,
    externalId: '',
    requireMfa: false,
    document: '{}',
  });
  return (
    <TrustedEntityStep
      values={values}
      onChange={(change) => setValues((current) => ({ ...current, ...change }))}
      accountChoice="this"
      thisAccountDisabled={false}
      thisAccountFailure={undefined}
      messages={{}}
      principalRef={{ current: null }}
      accountIdRef={{ current: null }}
      externalIdRef={{ current: null }}
      documentRef={{ current: null }}
    />
  );
}

it('describes each trusted entity tile', () => {
  const { container } = render(<Step />);
  const tiles = createWrapper(container).findTiles();
  expect(tiles?.findItemByValue('aws-service')?.getElement()).toHaveTextContent(
    'A service of the emulator may assume the role.',
  );
  expect(tiles?.findItemByValue('aws-account')?.getElement()).toHaveTextContent(
    'Principals of an account may assume the role.',
  );
  expect(tiles?.findItemByValue('custom')?.getElement()).toHaveTextContent('The trust policy is written by hand.');
});

it('describes the seven suggestions and keeps a custom principal as typed', () => {
  const { container } = render(<Step />);
  expect(
    screen.getByText(
      "Any service principal is accepted. The emulator lists none, so the suggestions are Studio's own.",
    ),
  ).toBeInTheDocument();
  const suggest = createWrapper(container).findAutosuggest();
  const input = screen.getByRole('combobox', { name: 'Service or use case' });
  fireEvent.focus(input);
  const dropdown = suggest?.findDropdown();
  const principals = [
    ['ec2.amazonaws.com', 'EC2'],
    ['lambda.amazonaws.com', 'Lambda'],
    ['ecs-tasks.amazonaws.com', 'ECS tasks'],
    ['states.amazonaws.com', 'Step Functions'],
    ['events.amazonaws.com', 'EventBridge'],
    ['apigateway.amazonaws.com', 'API Gateway'],
    ['cloudformation.amazonaws.com', 'CloudFormation'],
  ] as const;
  expect(dropdown?.findOptions()).toHaveLength(principals.length);
  for (const [value, service] of principals) {
    expect(dropdown?.findOptionByValue(value)?.getElement()).toHaveTextContent(`${service} may assume the role.`);
  }
  fireEvent.change(input, { target: { value: 'custom.example' } });
  expect(input).toHaveValue('custom.example');
});
