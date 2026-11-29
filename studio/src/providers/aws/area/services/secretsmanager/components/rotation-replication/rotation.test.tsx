import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { creationDateText } from '../../../../components/format-date';
import { choose, functionArn } from '../../engine-fakes.test';
import {
  buttonNamed,
  click,
  delayedRefresh,
  denied,
  dialogButton,
  dialogInput,
  dialogSelect,
  dialogNamed,
  expectDialogAlert,
  expectSuccess,
  flashContents,
  NAME,
  openSecret,
  ORDERS,
  page,
  REFUSAL,
  required,
} from './detail-support.test';

const ROTATE = 'RotateSecret';
const CANCEL = 'CancelRotateSecret';
const FUNCTION = functionArn('local-rotation');
const NEXT = 1_800_000_000;
const ACTIVE = {
  RotationEnabled: true,
  RotationLambdaARN: FUNCTION,
  RotationRules: { AutomaticallyAfterDays: 7 },
  NextRotationDate: NEXT,
};
const CANCELED = { ...ACTIVE, RotationEnabled: false, NextRotationDate: undefined };
const SAVED = 'Rotation schedule saved.';
const ACCEPTED = 'Rotation request accepted.';
const STOPPED = 'Rotation canceled.';
const NO_NEXT = 'No next rotation date';

afterEach(() => vi.unstubAllGlobals());

async function enterSchedule() {
  await click('Configure rotation');
  const dialog = await dialogNamed('Configure rotation');
  await choose(dialogSelect(dialog, 'Rotation function'), FUNCTION);
  dialogInput(dialog, 'Rotation interval (days)').setInputValue('30');
  return dialog;
}

async function openRotationAction(title: string, submit: string) {
  await click(title);
  const dialog = await dialogNamed(title);
  dialogButton(dialog, submit).click();
  return dialog;
}

function expectField(label: string, value: string) {
  const pairs = page.findAllKeyValuePairs().flatMap((group) => group.findItems());
  const field = pairs
    .flatMap((item) => {
      const group = item.findGroupPairs();
      return group?.length ? group : [item];
    })
    .find((pair) => pair.findLabel()?.getElement().textContent?.trim() === label);
  const fieldValue = required(field?.findValue(), `value for "${label}"`).getElement();
  expect(fieldValue).toBeVisible();
  expect(fieldValue).toHaveTextContent(value);
}

describe('Secret rotation', () => {
  it('sends the function and interval with immediate rotation disabled', async () => {
    const { calls } = openSecret({ handler: (operation) => (operation === ROTATE ? { body: {} } : undefined) });
    const dialog = await enterSchedule();
    dialogButton(dialog, 'Save schedule').click();
    await waitFor(() => expectSuccess(SAVED));
    expect(calls).toHaveBeenCalledWith(ROTATE, {
      ClientRequestToken: expect.any(String),
      SecretId: NAME,
      RotationLambdaARN: FUNCTION,
      RotationRules: { AutomaticallyAfterDays: 30 },
      RotateImmediately: false,
    });
  });

  it('requests immediate rotation and reports acceptance without claiming completion', async () => {
    const { calls } = openSecret({
      metadata: ACTIVE,
      handler: (operation) => (operation === ROTATE ? { body: { VersionId: 'pending-rotation' } } : undefined),
    });
    await openRotationAction('Rotate now', 'Request rotation');
    await waitFor(() => expectSuccess(ACCEPTED));
    expect(flashContents()).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/rotation (completed|succeeded)/i)]),
    );
    expect(calls).toHaveBeenCalledWith(ROTATE, {
      ClientRequestToken: expect.any(String),
      SecretId: NAME,
      RotateImmediately: true,
    });
  });

  it('reads disabled rotation and an absent next date after cancel despite retained settings', async () => {
    let canceled = false;
    const { calls } = openSecret({
      metadata: ACTIVE,
      handler: (operation) => {
        if (operation === CANCEL) {
          canceled = true;
          return { body: {} };
        }
        if (operation === 'DescribeSecret' && canceled) return { body: { Name: NAME, ...CANCELED } };
      },
    });
    await openRotationAction('Cancel rotation', 'Cancel rotation');
    await waitFor(() => expectField('Rotation status', 'Disabled'));
    expectField('Next rotation date', NO_NEXT);
    expectField('Rotation interval', '7 days');
    expectField('Rotation function', FUNCTION);
    expect(calls).toHaveBeenCalledWith(CANCEL, { SecretId: NAME });
  });

  it.each(ORDERS)('saves an interval without immediate rotation and shows refreshed settings (%s)', async (order) => {
    const next = NEXT + 86_400;
    const refresh = delayedRefresh(ROTATE, {
      ...ACTIVE,
      RotationRules: { AutomaticallyAfterDays: 30 },
      NextRotationDate: next,
    });
    openSecret({ handler: refresh.handler, observe: true });
    const dialog = await enterSchedule();
    dialogButton(dialog, 'Save schedule').click();
    await refresh.complete(order, SAVED, () => {
      expectField('Rotation interval', '30 days');
      expectField('Next rotation date', creationDateText(new Date(next * 1000)));
      expectField('Rotation status', 'Enabled');
    });
  });

  it.each(ORDERS)('shows acceptance and rereads settings after requesting immediate rotation (%s)', async (order) => {
    const next = NEXT + 86_400;
    const refresh = delayedRefresh(ROTATE, { ...ACTIVE, NextRotationDate: next });
    openSecret({ metadata: ACTIVE, handler: refresh.handler, observe: true });
    await openRotationAction('Rotate now', 'Request rotation');
    await refresh.complete(order, ACCEPTED, () => {
      expectField('Rotation status', 'Enabled');
      expectField('Next rotation date', creationDateText(new Date(next * 1000)));
    });
  });

  it.each(ORDERS)(
    'shows disabled rotation after cancel even when the schedule and function remain (%s)',
    async (order) => {
      const refresh = delayedRefresh(CANCEL, CANCELED);
      openSecret({ metadata: ACTIVE, handler: refresh.handler, observe: true });
      await openRotationAction('Cancel rotation', 'Cancel rotation');
      await refresh.complete(order, STOPPED, () => {
        expectField('Rotation status', 'Disabled');
      });
    },
  );

  it('preserves the schedule draft and shows the function invocation denial', async () => {
    const reason = 'Secrets Manager is not allowed to invoke the selected Lambda function.';
    openSecret({ handler: (operation) => (operation === ROTATE ? denied(reason) : undefined) });
    const dialog = await enterSchedule();
    dialogButton(dialog, 'Save schedule').click();
    await waitFor(() => expectDialogAlert(dialog, `${ROTATE} was refused: ${reason}`));
    expect(dialogSelect(dialog, 'Rotation function').findTrigger().getElement()).toHaveTextContent('local-rotation');
    expect(flashContents()).not.toContain(SAVED);
    dialogButton(dialog, 'Cancel').click();
    expectField('Rotation status', 'Disabled');
  });

  it('shows why immediate rotation was refused without claiming acceptance', async () => {
    openSecret({
      metadata: ACTIVE,
      handler: (operation) => (operation === ROTATE ? denied() : undefined),
    });
    const dialog = await openRotationAction('Rotate now', 'Request rotation');
    await waitFor(() => expectDialogAlert(dialog, `${ROTATE} was refused: ${REFUSAL}`));
    expect(flashContents()).not.toContain(ACCEPTED);
  });

  it('shows the cancel refusal and still shows active rotation after refresh', async () => {
    const { calls } = openSecret({
      metadata: ACTIVE,
      handler: (operation) => (operation === CANCEL ? denied() : undefined),
    });
    const dialog = await openRotationAction('Cancel rotation', 'Cancel rotation');
    await waitFor(() => expectDialogAlert(dialog, `${CANCEL} was refused: ${REFUSAL}`));
    expect(flashContents()).not.toContain(STOPPED);
    dialogButton(dialog, 'Keep rotation').click();
    await click('Refresh');
    await waitFor(() =>
      expect(calls.mock.calls.filter(([operation]) => operation === 'DescribeSecret')).toHaveLength(2),
    );
    await waitFor(() => expect(buttonNamed('Refresh').getElement()).toBeEnabled());
    await waitFor(() => expectField('Rotation status', 'Enabled'));
    expectField('Next rotation date', creationDateText(new Date(NEXT * 1000)));
  });
});

describe('The rotation form chooses its function and its schedule', () => {
  const DAYS_ERROR = 'Enter a whole number of days from 1 to 1000.';
  const EXPRESSION_ERROR = 'Enter a rate() or cron() expression.';
  const WINDOW_ERROR = 'Whole hours, such as 3h.';

  async function openSchedule(options?: Parameters<typeof openSecret>[0]) {
    const subject = openSecret(options);
    await click('Configure rotation');
    const dialog = await dialogNamed('Configure rotation');
    return { ...subject, dialog };
  }

  function chooseKind(dialog: Awaited<ReturnType<typeof dialogNamed>>, kind: 'days' | 'expression') {
    required(
      createWrapper(dialog.findContent().getElement()).findRadioGroup()?.findInputByValue(kind),
      `schedule kind ${kind}`,
    ).click();
  }

  function errorOf(dialog: Awaited<ReturnType<typeof dialogNamed>>, label: string) {
    const field = required(
      createWrapper(dialog.findContent().getElement())
        .findAllFormFields()
        .find((item) => item.findLabel()?.getElement().textContent?.trim() === label),
      `field "${label}"`,
    );
    return field.findError()?.getElement();
  }

  function rotationCalls(calls: { mock: { calls: unknown[][] } }) {
    return calls.mock.calls.filter(([operation]) => operation === ROTATE);
  }

  it("offers the emulator's functions with their runtime and description, and says what the policy must do", async () => {
    const { dialog } = await openSchedule();
    const field = required(
      createWrapper(dialog.findContent().getElement())
        .findAllFormFields()
        .find((item) => item.findLabel()?.getElement().textContent?.trim() === 'Rotation function'),
      'function field',
    );
    expect(field.findDescription()?.getElement()).toHaveTextContent('Its policy must let Secrets Manager invoke it.');
    const select = dialogSelect(dialog, 'Rotation function');
    select.openDropdown();
    await waitFor(() => expect(select.findDropdown().findOptionByValue(FUNCTION)).not.toBeNull());
    expect(select.findDropdown().findOptionByValue(FUNCTION)?.findDescription()?.getElement()).toHaveTextContent(
      'python3.12 · Rotates a secret',
    );
    expect(select.findDropdown().findOptionByValue(functionArn('other'))).not.toBeNull();
  });

  it('starts on the secret\'s own function, and keeps one the emulator lacks described "Not in the emulator\'s list"', async () => {
    const { dialog } = await openSchedule({ metadata: ACTIVE });
    const select = dialogSelect(dialog, 'Rotation function');
    expect(select.findTrigger().getElement()).toHaveTextContent('local-rotation');
    select.openDropdown();
    await waitFor(() => expect(select.findDropdown().findOptionByValue(functionArn('other'))).not.toBeNull());
    select.closeDropdown();
    expect(select.findTrigger().getElement()).not.toHaveTextContent("Not in the emulator's list");
  });

  it("describes a function that is gone as not in the emulator's list", async () => {
    const { dialog } = await openSchedule({
      metadata: { ...ACTIVE },
      adjust: (held) => {
        held.functions = [{ name: 'other' }];
      },
    });
    const select = dialogSelect(dialog, 'Rotation function');
    select.openDropdown();
    await waitFor(() => expect(select.findDropdown().findOptionByValue(functionArn('other'))).not.toBeNull());
    select.closeDropdown();
    await waitFor(() => expect(select.findTrigger().getElement()).toHaveTextContent("Not in the emulator's list"));
    expect(select.findTrigger().getElement()).toHaveTextContent('local-rotation');
  });

  it("says on the field that the emulator has no Lambda function, keeps Save schedule unavailable and the list's own words", async () => {
    const { dialog, calls } = await openSchedule({
      adjust: (held) => {
        held.functions = [];
      },
    });
    const field = required(
      createWrapper(dialog.findContent().getElement())
        .findAllFormFields()
        .find((item) => item.findLabel()?.getElement().textContent?.trim() === 'Rotation function'),
      'function field',
    );
    await waitFor(() =>
      expect(field.findDescription()?.getElement()).toHaveTextContent(
        'The emulator has no Lambda function. Create one with a policy that lets Secrets Manager invoke it.',
      ),
    );
    expect(dialogButton(dialog, 'Save schedule').isDisabled()).toBe(true);
    const select = dialogSelect(dialog, 'Rotation function');
    select.openDropdown();
    await waitFor(() => expect(select.findDropdown().getElement()).toHaveTextContent('No functions in the emulator'));
    expect(rotationCalls(calls)).toHaveLength(0);
  });

  it('keeps Save schedule available when the emulator has no function but the secret has its own', async () => {
    const { dialog } = await openSchedule({
      metadata: ACTIVE,
      adjust: (held) => {
        held.functions = [];
      },
    });
    const select = dialogSelect(dialog, 'Rotation function');
    await waitFor(() => expect(select.findTrigger().getElement()).toHaveTextContent("Not in the emulator's list"));
    expect(dialogButton(dialog, 'Save schedule').isDisabled()).toBe(false);
  });

  it('does not say the emulator has no function while it holds one', async () => {
    const { dialog } = await openSchedule();
    const select = dialogSelect(dialog, 'Rotation function');
    select.openDropdown();
    await waitFor(() => expect(select.findDropdown().findOptionByValue(FUNCTION)).not.toBeNull());
    const field = required(
      createWrapper(dialog.findContent().getElement())
        .findAllFormFields()
        .find((item) => item.findLabel()?.getElement().textContent?.trim() === 'Rotation function'),
      'function field',
    );
    expect(field.findDescription()?.getElement()).toHaveTextContent('Its policy must let Secrets Manager invoke it.');
    expect(dialogButton(dialog, 'Save schedule').isDisabled()).toBe(false);
  });

  it('shows "Choose a rotation function." and sends nothing when none is chosen', async () => {
    const { dialog, calls } = await openSchedule();
    dialogInput(dialog, 'Rotation interval (days)').setInputValue('30');
    dialogButton(dialog, 'Save schedule').click();
    await waitFor(() => expect(errorOf(dialog, 'Rotation function')).toHaveTextContent('Choose a rotation function.'));
    expect(rotationCalls(calls)).toHaveLength(0);
  });

  it.each(['0', '1001', '1.5'])('refuses %s days and sends nothing', async (days) => {
    const { dialog, calls } = await openSchedule();
    await choose(dialogSelect(dialog, 'Rotation function'), FUNCTION);
    dialogInput(dialog, 'Rotation interval (days)').setInputValue(days);
    dialogButton(dialog, 'Save schedule').click();
    await waitFor(() => expect(errorOf(dialog, 'Rotation interval (days)')).toHaveTextContent(DAYS_ERROR));
    expect(rotationCalls(calls)).toHaveLength(0);
  });

  it.each([
    ['1', 1],
    ['1000', 1000],
  ])('sends %s days as AutomaticallyAfterDays', async (days, sent) => {
    const { dialog, calls } = await openSchedule({
      handler: (operation) => (operation === ROTATE ? { body: {} } : undefined),
    });
    await choose(dialogSelect(dialog, 'Rotation function'), FUNCTION);
    dialogInput(dialog, 'Rotation interval (days)').setInputValue(days);
    dialogButton(dialog, 'Save schedule').click();
    await waitFor(() =>
      expect(calls).toHaveBeenCalledWith(ROTATE, {
        ClientRequestToken: expect.any(String),
        SecretId: NAME,
        RotationLambdaARN: FUNCTION,
        RotationRules: { AutomaticallyAfterDays: sent },
        RotateImmediately: false,
      }),
    );
  });

  it('sends an expression with its window as ScheduleExpression and Duration, and no days', async () => {
    const { dialog, calls } = await openSchedule({
      handler: (operation) => (operation === ROTATE ? { body: {} } : undefined),
    });
    await choose(dialogSelect(dialog, 'Rotation function'), FUNCTION);
    chooseKind(dialog, 'expression');
    dialogInput(dialog, 'Schedule expression').setInputValue('rate(10 days)');
    dialogInput(dialog, 'Rotation window - optional').setInputValue('3h');
    dialogButton(dialog, 'Save schedule').click();
    await waitFor(() =>
      expect(calls).toHaveBeenCalledWith(ROTATE, {
        ClientRequestToken: expect.any(String),
        SecretId: NAME,
        RotationLambdaARN: FUNCTION,
        RotationRules: { ScheduleExpression: 'rate(10 days)', Duration: '3h' },
        RotateImmediately: false,
      }),
    );
  });

  it('refuses an expression that is not rate() or cron(), and a window that is not whole hours', async () => {
    const { dialog, calls } = await openSchedule();
    await choose(dialogSelect(dialog, 'Rotation function'), FUNCTION);
    chooseKind(dialog, 'expression');
    dialogInput(dialog, 'Schedule expression').setInputValue('every day');
    dialogInput(dialog, 'Rotation window - optional').setInputValue('3');
    dialogButton(dialog, 'Save schedule').click();
    await waitFor(() => expect(errorOf(dialog, 'Schedule expression')).toHaveTextContent(EXPRESSION_ERROR));
    expect(errorOf(dialog, 'Rotation window - optional')).toHaveTextContent(WINDOW_ERROR);
    expect(rotationCalls(calls)).toHaveLength(0);
  });

  it('names the two schedule kinds with their sentences', async () => {
    const { dialog } = await openSchedule();
    const kinds = createWrapper(dialog.findContent().getElement()).findRadioGroup();
    expect(kinds?.getElement()).toHaveTextContent('Every number of days');
    expect(kinds?.getElement()).toHaveTextContent('1 to 1000 days.');
    expect(kinds?.getElement()).toHaveTextContent('Schedule expression');
    expect(kinds?.getElement()).toHaveTextContent('A rate() or cron() expression, such as rate(10 days).');
  });

  it("opens on the expression kind with the secret's own expression and window", async () => {
    const { dialog } = await openSchedule({
      metadata: {
        ...ACTIVE,
        RotationRules: { ScheduleExpression: 'rate(4 days)', Duration: '2h' },
      },
    });
    const kinds = createWrapper(dialog.findContent().getElement()).findRadioGroup();
    expect(kinds?.findInputByValue('expression')?.getElement()).toBeChecked();
    expect(dialogInput(dialog, 'Schedule expression').getInputValue()).toBe('rate(4 days)');
    expect(dialogInput(dialog, 'Rotation window - optional').getInputValue()).toBe('2h');
  });

  it.each(ORDERS)('shows the saved expression once both reads are back (%s)', async (order) => {
    const refresh = delayedRefresh(ROTATE, {
      ...ACTIVE,
      RotationRules: { ScheduleExpression: 'rate(10 days)', Duration: '3h' },
    });
    openSecret({ handler: refresh.handler, observe: true });
    await click('Configure rotation');
    const dialog = await dialogNamed('Configure rotation');
    await choose(dialogSelect(dialog, 'Rotation function'), FUNCTION);
    chooseKind(dialog, 'expression');
    dialogInput(dialog, 'Schedule expression').setInputValue('rate(10 days)');
    dialogInput(dialog, 'Rotation window - optional').setInputValue('3h');
    dialogButton(dialog, 'Save schedule').click();
    await refresh.complete(order, SAVED, () => {
      expectField('Rotation interval', 'rate(10 days)');
      expectField('Rotation window', '3h');
    });
  });
});
