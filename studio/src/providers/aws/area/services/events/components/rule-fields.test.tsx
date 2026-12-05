import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState, type ComponentProps } from 'react';
import { expect, it } from 'vitest';

import { INITIAL_RULE_FORM, type RuleForm } from '../rule-form';
import { RuleFields } from './rule-fields';

function open({
  start = INITIAL_RULE_FORM,
  ...props
}: Partial<ComponentProps<typeof RuleFields>> & { start?: RuleForm } = {}) {
  function Form() {
    const [form, setForm] = useState(start);
    return (
      <RuleFields
        connection={{ engineOrigin: 'http://127.0.0.1:8346', result: undefined }}
        form={form}
        defaultBus
        errors={{}}
        shown
        onChange={(patch) => setForm((current) => ({ ...current, ...patch }))}
        {...props}
      >
        <button type="button">Try the pattern</button>
      </RuleFields>
    );
  }
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <Form />
    </QueryClientProvider>,
  );
}

const radio = (name: string) => screen.getByRole('radio', { name });
const textbox = (name: string) => screen.getByRole('textbox', { name });

it('shows the shared description, pattern and schedule constraints and their field errors', () => {
  const { container } = open({
    errors: { description: 'Description error', pattern: 'Pattern error', rate: 'Rate error', cron: 'Cron error' },
  });
  expect(textbox('Description')).toHaveAccessibleDescription(expect.stringContaining('Up to 512 characters.'));
  expect(textbox('Description')).toHaveAccessibleDescription(expect.stringContaining('Description error'));
  expect(radio('Event pattern')).toBeChecked();
  expect(textbox('Event pattern')).toHaveAccessibleDescription(
    expect.stringContaining('A JSON object of up to 2048 characters.'),
  );
  expect(textbox('Event pattern')).toHaveAccessibleDescription(expect.stringContaining('Pattern error'));
  expect(screen.queryByRole('radio', { name: 'Event pattern and schedule' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Role None The rule has no role.' })).toBeVisible();
  const trigger = createWrapper(container).findAllContainers()[1]?.getElement();
  expect(trigger).toContainElement(textbox('Event pattern'));
  expect(trigger).toContainElement(screen.getByRole('button', { name: 'Try the pattern' }));

  fireEvent.click(radio('Schedule'));
  expect(screen.queryByRole('button', { name: 'Try the pattern' })).not.toBeInTheDocument();
  expect(radio('Fixed rate')).toBeChecked();
  expect(radio('Fixed rate')).toHaveAccessibleDescription(
    'Runs again each time the number of minutes, hours or days has passed.',
  );
  expect(radio('Cron expression')).toHaveAccessibleDescription(
    'Runs at the times a cron expression of six fields names, such as cron(0 12 * * ? *).',
  );
  expect(textbox('Rate')).toHaveAccessibleDescription(expect.stringContaining('Enter a whole number of 1 or more.'));
  expect(textbox('Rate')).toHaveAccessibleDescription(expect.stringContaining('Rate error'));
  fireEvent.click(radio('Cron expression'));
  expect(textbox('Cron expression')).toHaveAccessibleDescription('Cron error');
});

it('shows the expressions for the rate currently entered', () => {
  open();
  fireEvent.click(radio('Schedule'));
  for (const [name, unit, plural] of [
    ['Minutes', 'minute', 'minutes'],
    ['Hours', 'hour', 'hours'],
    ['Days', 'day', 'days'],
  ] as const) {
    expect(radio(name)).toHaveAccessibleDescription(`rate(1 ${unit})`);
    fireEvent.change(textbox('Rate'), { target: { value: '5' } });
    expect(radio(name)).toHaveAccessibleDescription(`rate(5 ${plural})`);
    fireEvent.change(textbox('Rate'), { target: { value: '1' } });
  }
});

it('keeps an offered combined trigger available on the default bus after switching away', () => {
  open({ bothOffered: true, start: { ...INITIAL_RULE_FORM, trigger: 'both', pattern: '{}', rate: '5' } });
  const both = radio('Event pattern and schedule');
  expect(both).toBeChecked();
  expect(both).toHaveAccessibleDescription(
    'The rule holds both, as one made outside Studio can. What the emulator does with both was not observed.',
  );
  expect(textbox('Event pattern')).toHaveValue('{}');
  expect(textbox('Rate')).toHaveValue('5');
  fireEvent.click(radio('Event pattern'));
  expect(screen.queryByRole('textbox', { name: 'Rate' })).not.toBeInTheDocument();
  fireEvent.click(both);
  expect(textbox('Rate')).toHaveValue('5');
});

it('disables schedule choices on another bus and explains the restriction', () => {
  open({ defaultBus: false, bothOffered: true });
  expect(radio('Schedule')).toBeDisabled();
  expect(radio('Event pattern and schedule')).toBeDisabled();
  expect(screen.getByText('Schedules are available only on the default event bus.')).toBeVisible();
});

it.each(['rate', 'cron'] as const)('holds all rule fields while disabled with %s', (scheduleKind) => {
  open({ disabled: true, bothOffered: true, start: { ...INITIAL_RULE_FORM, trigger: 'both', scheduleKind } });
  expect(textbox('Description')).toHaveAttribute('readonly');
  expect(textbox('Event pattern')).toHaveAttribute('readonly');
  expect(textbox(scheduleKind === 'rate' ? 'Rate' : 'Cron expression')).toHaveAttribute('readonly');
  for (const input of screen.getAllByRole('radio')) expect(input).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByRole('button', { name: 'Role None The rule has no role.' }).closest('[inert]')).not.toBeNull();
});
