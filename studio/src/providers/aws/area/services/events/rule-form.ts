import type { DescribeRuleResponse, PutRuleCommandInput } from '@aws-sdk/client-eventbridge';

import type { RequestFailure } from '../../../../../lib/aws/request';
import type { RoleChoice } from '../../components/role-choices';
import type { Tag } from '../../components/tags';
import { busDescriptionError } from './bus-form';

export { BUS_DESCRIPTION_RULE as RULE_DESCRIPTION_RULE } from './bus-form';

export const CREATE_RULE_TITLE = 'Create rule';
export const RULE_NAME_RULE = '1 to 64 characters. Use letters, digits, periods, hyphens and underscores.';
export const EVENT_PATTERN_RULE = 'Enter a JSON object of up to 2048 characters.';
export const RATE_NUMBER_RULE = 'Enter a whole number of 1 or more.';

export interface RuleForm {
  name: string;
  description: string;
  trigger: 'pattern' | 'schedule' | 'both';
  pattern: string;
  scheduleKind: 'rate' | 'cron';
  rate: string;
  unit: RateUnit;
  cron: string;
  state: 'ENABLED' | 'DISABLED';
  role: RoleChoice | undefined;
  tags: Tag[];
}

export type RateUnit = 'minute' | 'hour' | 'day';
export type RuleField = 'name' | 'description' | 'pattern' | 'rate' | 'cron';

export const INITIAL_RULE_FORM: RuleForm = {
  name: '',
  description: '',
  trigger: 'pattern',
  pattern: '',
  scheduleKind: 'rate',
  rate: '1',
  unit: 'minute',
  cron: '',
  state: 'ENABLED',
  role: undefined,
  tags: [],
};

export function ruleEditForm(rule: DescribeRuleResponse): RuleForm {
  const { Name, Description, EventPattern, ScheduleExpression, RoleArn } = rule;
  const form: RuleForm = {
    ...INITIAL_RULE_FORM,
    name: Name ?? '',
    description: Description ?? '',
    pattern: EventPattern ?? '',
    role: RoleArn === undefined ? undefined : { name: RoleArn, arn: RoleArn },
  };
  if (ScheduleExpression !== undefined) {
    form.trigger = EventPattern === undefined ? 'schedule' : 'both';
    const [, rate, unit] = /^rate\((\d+) (minute|hour|day)s?\)$/.exec(ScheduleExpression) ?? [];
    if (rate !== undefined && (unit === 'minute' || unit === 'hour' || unit === 'day')) {
      form.rate = rate;
      form.unit = unit;
    } else {
      form.scheduleKind = 'cron';
      form.cron = ScheduleExpression;
    }
  }
  return form;
}

export function ruleFormDiffers(a: RuleForm, b: RuleForm): boolean {
  return (
    a.name !== b.name ||
    a.description !== b.description ||
    a.trigger !== b.trigger ||
    a.pattern !== b.pattern ||
    a.scheduleKind !== b.scheduleKind ||
    a.rate !== b.rate ||
    a.unit !== b.unit ||
    a.cron !== b.cron ||
    a.state !== b.state ||
    a.role?.arn !== b.role?.arn ||
    a.tags.length !== b.tags.length ||
    a.tags.some(({ key, value }, index) => key !== b.tags[index]?.key || value !== b.tags[index]?.value)
  );
}

export function chooseRuleBus(form: RuleForm, bus: string): RuleForm {
  return bus === 'default' || form.trigger === 'pattern' ? form : { ...form, trigger: 'pattern' };
}

function rateNumber(value: string): string {
  return value.replace(/^0+/, '');
}

export function rateExpression(value: string, unit: RateUnit): string {
  const number = rateNumber(value);
  return `rate(${number} ${unit}${number === '1' ? '' : 's'})`;
}

function validPattern(value: string): boolean {
  if ([...value].length > 2048) return false;
  try {
    const json: unknown = JSON.parse(value);
    return json !== null && typeof json === 'object' && !Array.isArray(json);
  } catch {
    return false;
  }
}

export function validateRule(
  form: RuleForm,
  { edit = false }: { edit?: boolean } = {},
): Partial<Record<RuleField, string>> {
  const errors: Partial<Record<RuleField, string>> = {};
  if (!edit && !/^[A-Za-z0-9._-]{1,64}$/.test(form.name)) {
    errors.name = form.name === '' ? 'Enter a rule name.' : RULE_NAME_RULE;
  }
  const descriptionError = busDescriptionError(form.description);
  if (descriptionError) errors.description = descriptionError;
  if (form.trigger !== 'schedule' && !validPattern(form.pattern)) errors.pattern = EVENT_PATTERN_RULE;
  if (form.trigger !== 'pattern') {
    if (form.scheduleKind === 'rate') {
      if (!/^\d+$/.test(form.rate) || rateNumber(form.rate) === '') errors.rate = RATE_NUMBER_RULE;
    } else if (form.cron.trim() === '') {
      errors.cron = 'Enter a cron expression.';
    }
  }
  return errors;
}

function ruleInput(
  form: RuleForm,
  bus: string,
  name: string,
  state: PutRuleCommandInput['State'],
): PutRuleCommandInput {
  return {
    Name: name,
    EventBusName: bus,
    State: state,
    ...(form.description !== '' && { Description: form.description }),
    ...(form.trigger !== 'schedule' && { EventPattern: form.pattern }),
    ...(form.trigger !== 'pattern' && {
      ScheduleExpression: form.scheduleKind === 'rate' ? rateExpression(form.rate, form.unit) : form.cron,
    }),
    ...(form.role !== undefined && { RoleArn: form.role.arn }),
  };
}

export function createRuleInput(form: RuleForm, bus: string): PutRuleCommandInput {
  return {
    ...ruleInput(form, bus, form.name, form.state),
    ...(form.tags.length > 0 && { Tags: form.tags.map(({ key, value }) => ({ Key: key, Value: value })) }),
  };
}

export function editRuleInput(
  form: RuleForm,
  bus: string,
  name: string,
  read: DescribeRuleResponse,
): PutRuleCommandInput {
  return ruleInput(form, bus, name, read.State);
}

export function ruleRefusalField(
  failure: RequestFailure,
  input: PutRuleCommandInput,
): 'pattern' | 'schedule' | undefined {
  if (failure.kind !== 'other') return undefined;
  if (failure.code === 'InvalidEventPatternException') return 'pattern';
  if (failure.code === 'ValidationException' && input.ScheduleExpression !== undefined) return 'schedule';
  return undefined;
}
