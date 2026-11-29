import type { DescribeSecretCommandOutput } from '@aws-sdk/client-secrets-manager';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import RadioGroup from '@cloudscape-design/components/radio-group';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';

import { ChoiceSelect } from '../../../../components/choice-select';
import { CopyValue } from '../../../../components/copy-value';
import { creationDateText, NO_DATE } from '../../../../components/format-date';
import { lambdaFunctionChoices, type LambdaFunctionChoice } from '../../../../components/lambda-function-choices';
import { ValueText } from '../../../../components/value-text';
import { useStartedChoice } from '../lifecycle/started-choice';
import { CANCEL_ROTATE_SECRET, ROTATE_SECRET, cancelRotateSecret, rotateSecret } from '../../rotation-replication-api';
import { ChangeDialog, type ChangeDialogContext } from './change-dialog';

type RotationEdit = 'schedule' | 'rotate' | 'cancel';

const MAX_DAYS = 1000;
const FUNCTION_DESCRIPTION = 'Its policy must let Secrets Manager invoke it.';
const NO_FUNCTION = 'Choose a rotation function.';
const NO_LAMBDA_FUNCTION =
  'The emulator has no Lambda function. Create one with a policy that lets Secrets Manager invoke it.';
const DAYS_ERROR = 'Enter a whole number of days from 1 to 1000.';
const EXPRESSION_ERROR = 'Enter a rate() or cron() expression.';
const WINDOW_ERROR = 'Whole hours, such as 3h.';

type ScheduleKind = 'days' | 'expression';

const SCHEDULE_KINDS = [
  { value: 'days', label: 'Every number of days', description: '1 to 1000 days.' },
  {
    value: 'expression',
    label: 'Schedule expression',
    description: 'A rate() or cron() expression, such as rate(10 days).',
  },
];

/** The function the secret rotates with, as a choice, from its ARN. */
function startingFunction(arn: string | undefined): LambdaFunctionChoice | undefined {
  if (arn === undefined || arn === '') return undefined;
  return { arn, name: arn.split(':function:')[1]?.split(':')[0] ?? arn };
}

/** The unqualified ARN of a function: the first seven parts of `arn:aws:lambda:{region}:{account}:function:{name}`. */
function unqualified(arn: string): string {
  return arn.split(':').slice(0, 7).join(':');
}

function isRotationFunction(listed: LambdaFunctionChoice, start: LambdaFunctionChoice): boolean {
  return unqualified(listed.arn) === unqualified(start.arn);
}

function ScheduleDialog({ details, ...context }: ChangeDialogContext & { details: DescribeSecretCommandOutput }) {
  const rules = details.RotationRules;
  const fn = useStartedChoice(
    lambdaFunctionChoices(context.connection.engineOrigin),
    startingFunction(details.RotationLambdaARN),
    isRotationFunction,
    { readOnMount: true },
  );
  const [kind, setKind] = useState<ScheduleKind>(rules?.ScheduleExpression === undefined ? 'days' : 'expression');
  const [days, setDays] = useState(String(rules?.AutomaticallyAfterDays ?? ''));
  const [expression, setExpression] = useState(rules?.ScheduleExpression ?? '');
  const [rotationWindow, setRotationWindow] = useState(rules?.Duration ?? '');
  const [tried, setTried] = useState(false);
  const pending = context.action.pending !== undefined;

  const interval = Number(days);
  const daysValid = /^\d+$/.test(days) && Number.isSafeInteger(interval) && interval >= 1 && interval <= MAX_DAYS;
  const trimmed = expression.trim();
  const expressionValid = /^(rate|cron)\(.*\)$/.test(trimmed);
  const windowValid = rotationWindow === '' || /^\d+h$/.test(rotationWindow);
  // The list is empty and the secret has no function of its own: there is nothing to choose.
  const nothingToChoose = fn.empty && fn.value === undefined;
  const errors = {
    function: fn.value === undefined ? NO_FUNCTION : undefined,
    days: kind === 'days' && !daysValid ? DAYS_ERROR : undefined,
    expression: kind === 'expression' && !expressionValid ? EXPRESSION_ERROR : undefined,
    window: windowValid ? undefined : WINDOW_ERROR,
  };

  return (
    <ChangeDialog
      {...context}
      operation={ROTATE_SECRET}
      title="Configure rotation"
      submit="Save schedule"
      valid={!nothingToChoose}
      result="Rotation schedule saved."
      check={() => {
        setTried(true);
        return Object.values(errors).every((error) => error === undefined);
      }}
      send={(endpoint, signal) =>
        rotateSecret(
          endpoint,
          {
            SecretId: context.name,
            RotationLambdaARN: fn.value?.arn ?? '',
            RotationRules: {
              ...(kind === 'days' ? { AutomaticallyAfterDays: interval } : { ScheduleExpression: trimmed }),
              ...(rotationWindow !== '' && { Duration: rotationWindow }),
            },
            RotateImmediately: false,
          },
          signal,
        )
      }
    >
      <FormField
        label="Rotation function"
        description={nothingToChoose ? NO_LAMBDA_FUNCTION : FUNCTION_DESCRIPTION}
        errorText={tried ? errors.function : undefined}
      >
        <ChoiceSelect<LambdaFunctionChoice>
          source={fn.source}
          connection={context.connection}
          things="functions"
          none="No functions in the emulator"
          placeholder="Choose a function"
          ariaLabel="Rotation function"
          invalid={tried && errors.function !== undefined}
          triggerVariant={fn.missing ? 'option' : undefined}
          value={fn.value}
          onChange={fn.choose}
        />
      </FormField>
      <FormField label="Schedule">
        <RadioGroup
          value={kind}
          items={SCHEDULE_KINDS}
          onChange={({ detail }) => setKind(detail.value as ScheduleKind)}
        />
      </FormField>
      {kind === 'days' ? (
        <FormField label="Rotation interval (days)" errorText={tried ? errors.days : undefined}>
          <Input inputMode="numeric" value={days} onChange={({ detail }) => setDays(detail.value)} disabled={pending} />
        </FormField>
      ) : (
        <FormField label="Schedule expression" errorText={tried ? errors.expression : undefined}>
          <Input value={expression} onChange={({ detail }) => setExpression(detail.value)} disabled={pending} />
        </FormField>
      )}
      <FormField
        label="Rotation window - optional"
        constraintText={WINDOW_ERROR}
        errorText={tried ? errors.window : undefined}
      >
        <Input value={rotationWindow} onChange={({ detail }) => setRotationWindow(detail.value)} disabled={pending} />
      </FormField>
    </ChangeDialog>
  );
}

export function Rotation({
  details,
  scheduled,
  ...props
}: Omit<ChangeDialogContext, 'onClose'> & { details: DescribeSecretCommandOutput; scheduled: boolean }) {
  const { action, name } = props;
  const [edit, setEdit] = useState<RotationEdit>();
  const enabled = details.RotationEnabled === true;
  const interval = details.RotationRules?.AutomaticallyAfterDays;
  const intervalLabel = interval === undefined ? undefined : `${interval} ${interval === 1 ? 'day' : 'days'}`;
  const nextDate = creationDateText(details.NextRotationDate);
  const context = { ...props, onClose: () => setEdit(undefined) };
  const handleOpen = (target: RotationEdit) => {
    action.clearFailure();
    setEdit(target);
  };

  const blocked = (operation: string) => action.pending !== undefined || action.disabled(operation);

  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            !scheduled && (
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={blocked(ROTATE_SECRET)} onClick={() => handleOpen('schedule')}>
                  Configure rotation
                </Button>
                <Button disabled={!enabled || blocked(ROTATE_SECRET)} onClick={() => handleOpen('rotate')}>
                  Rotate now
                </Button>
                <Button disabled={!enabled || blocked(CANCEL_ROTATE_SECRET)} onClick={() => handleOpen('cancel')}>
                  Cancel rotation
                </Button>
              </SpaceBetween>
            )
          }
        >
          Rotation
        </Header>
      }
    >
      <KeyValuePairs
        columns={2}
        items={[
          {
            type: 'group',
            items: [
              {
                label: 'Rotation status',
                value: (
                  <StatusIndicator type={enabled ? 'success' : 'stopped'}>
                    {enabled ? 'Enabled' : 'Disabled'}
                  </StatusIndicator>
                ),
              },
              {
                label: 'Next rotation date',
                value: nextDate === NO_DATE ? 'No next rotation date' : <ValueText kind="fixed" value={nextDate} />,
              },
            ],
          },
          {
            type: 'group',
            items: [
              {
                label: 'Rotation function',
                value: <CopyValue label="Rotation function" value={details.RotationLambdaARN} none="-" />,
              },
              ...(details.RotationRules?.Duration === undefined
                ? []
                : [
                    {
                      label: 'Rotation window',
                      value: <ValueText kind="fixed" value={details.RotationRules.Duration} />,
                    },
                  ]),
              {
                label: 'Rotation interval',
                value:
                  intervalLabel === undefined ? (
                    <ValueText kind="text" value={details.RotationRules?.ScheduleExpression} none="-" />
                  ) : (
                    <ValueText kind="fixed" value={intervalLabel} />
                  ),
              },
            ],
          },
        ]}
      />
      {edit === 'schedule' && <ScheduleDialog {...context} details={details} />}
      {edit === 'rotate' && (
        <ChangeDialog
          {...context}
          operation={ROTATE_SECRET}
          title="Rotate now"
          submit="Request rotation"
          result="Rotation request accepted."
          send={(endpoint, signal) => rotateSecret(endpoint, { SecretId: name, RotateImmediately: true }, signal)}
        >
          <Box>Request immediate rotation for {name} in your local emulator?</Box>
        </ChangeDialog>
      )}
      {edit === 'cancel' && (
        <ChangeDialog
          {...context}
          operation={CANCEL_ROTATE_SECRET}
          title="Cancel rotation"
          submit="Cancel rotation"
          dismiss="Keep rotation"
          result="Rotation canceled."
          send={(endpoint, signal) => cancelRotateSecret(endpoint, name, signal)}
        >
          <Box>Cancel rotation for {name} in your local emulator?</Box>
        </ChangeDialog>
      )}
    </Container>
  );
}
