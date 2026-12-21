import type { Target } from '@aws-sdk/client-eventbridge';

import type { RoleChoice } from '../../components/role-choices';

export const MAX_TARGETS = 5;
export const MAX_INPUT_PATHS = 100;
export const INPUT_PATHS_CONSTRAINT = 'Up to 100. A path starts with $.';
export const TARGET_LIMIT_TEXT = 'A rule holds at most 5 targets.';
export const TARGET_ID_CONSTRAINT = '1 to 64 characters. Use letters, digits, periods, hyphens and underscores.';
export const EXISTING_TARGET_ID = 'The rule already holds a target with this ID.';

export type TargetKind = 'sqs' | 'sns' | 'logs' | 'lambda';
export type TargetInputKind = 'matched' | 'constant' | 'path' | 'transformed';

export interface TargetResource {
  value: string;
  label: string;
  description: string;
}

export interface InputPathRow {
  key: number;
  name: string;
  path: string;
  start?: { name: string; path: string };
}

export interface DeadLetterQueue {
  arn: string;
  label: string;
}

export interface TargetDraft {
  id: string;
  kind?: TargetKind | undefined;
  resource?: TargetResource | undefined;
  queueArn?: { url: string; arn: string } | undefined;
  messageGroupId: string;
  inputKind: TargetInputKind;
  input: string;
  path: string;
  paths: InputPathRow[];
  template: string;
  deadLetter: DeadLetterQueue | undefined;
  retryAttempts: string;
  eventAge: string;
  role: RoleChoice | undefined;
}

export type TargetField =
  | 'id'
  | 'kind'
  | 'resource'
  | 'messageGroupId'
  | 'input'
  | 'path'
  | 'paths'
  | 'template'
  | 'deadLetter'
  | 'retryAttempts'
  | 'eventAge'
  | 'role';
export type TargetErrors = Partial<Record<TargetField, string>>;

export function emptyTarget(): TargetDraft {
  return {
    id: '',
    messageGroupId: '',
    inputKind: 'matched',
    input: '',
    path: '',
    paths: [],
    template: '',
    deadLetter: undefined,
    retryAttempts: '',
    eventAge: '',
    role: undefined,
  };
}

export function chooseTargetKind(draft: TargetDraft, kind: TargetKind): TargetDraft {
  return draft.kind === kind ? draft : { ...draft, kind, resource: undefined, queueArn: undefined, messageGroupId: '' };
}

export function chooseTargetResource(draft: TargetDraft, resource: TargetResource | undefined): TargetDraft {
  return draft.resource?.value === resource?.value
    ? draft
    : { ...draft, resource, queueArn: undefined, messageGroupId: '' };
}

export function setTargetQueueArn(draft: TargetDraft, url: string, arn: string): TargetDraft {
  return draft.kind === 'sqs' && draft.resource?.value === url ? { ...draft, queueArn: { url, arn } } : draft;
}

export function isFifoTarget(draft: TargetDraft): boolean {
  return draft.kind === 'sqs' && draft.resource?.label.endsWith('.fifo') === true;
}

function resourceArn(draft: TargetDraft): string | undefined {
  if (draft.kind !== 'sqs') return draft.resource?.value;
  return draft.queueArn?.url === draft.resource?.value ? draft.queueArn?.arn : undefined;
}

export function validateTarget(
  draft: TargetDraft,
  { duplicate = false, existingIds = [] }: { duplicate?: boolean; existingIds?: readonly (string | undefined)[] } = {},
): TargetErrors {
  const errors: TargetErrors = {};
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(draft.id)) {
    errors.id = draft.id === '' ? 'Enter a target ID.' : TARGET_ID_CONSTRAINT;
  } else if (duplicate) {
    errors.id = 'Use each target ID only once.';
  } else if (existingIds.includes(draft.id)) {
    errors.id = EXISTING_TARGET_ID;
  }
  if (draft.kind === undefined) errors.kind = 'Choose a target kind.';
  else if (draft.resource === undefined) {
    errors.resource = draft.kind === 'lambda' ? 'Choose a function.' : 'Choose a target resource.';
  } else if (resourceArn(draft) === undefined) errors.resource = 'The queue ARN must be read before saving.';
  return { ...errors, ...validateSettings(draft, isFifoTarget(draft)) };
}

function rowUnchanged({ start, name, path }: InputPathRow): boolean {
  return start?.name === name && start.path === path;
}

export function validatePathRows(draft: TargetDraft): { name?: string; path?: string }[] {
  const names = new Set(draft.paths.filter(rowUnchanged).map(({ name }) => name));
  return draft.paths.map((row) => {
    if (rowUnchanged(row)) return {};
    const errors: { name?: string; path?: string } = {};
    if (row.name === '') errors.name = 'Enter a name.';
    else if (names.has(row.name)) errors.name = 'This name is already used by another row.';
    names.add(row.name);
    if (!row.path.startsWith('$')) errors.path = 'Enter a path that starts with $.';
    return errors;
  });
}

function wholeNumberInRange(text: string, min: number, max: number): boolean {
  return text === '' || (/^[0-9]+$/.test(text) && Number(text) >= min && Number(text) <= max);
}

function samePaths(a: TargetDraft, b: TargetDraft): boolean {
  return (
    a.paths.length === b.paths.length &&
    a.paths.every(({ name, path }, index) => b.paths[index]?.name === name && b.paths[index].path === path)
  );
}

function validateSettings(draft: TargetDraft, fifo: boolean, start?: TargetDraft): TargetErrors {
  const errors: TargetErrors = {};
  if (fifo && draft.messageGroupId !== start?.messageGroupId && draft.messageGroupId.trim() === '') {
    errors.messageGroupId = 'Enter a message group ID.';
  }
  const sameKind = draft.inputKind === start?.inputKind;
  if (draft.inputKind === 'constant' && (!sameKind || draft.input !== start.input)) {
    if ([...draft.input].length > 8192) errors.input = 'Enter at most 8192 characters.';
    else {
      try {
        JSON.parse(draft.input);
      } catch {
        errors.input = 'Enter valid JSON.';
      }
    }
  }
  if (draft.inputKind === 'path' && (!sameKind || draft.path !== start.path)) {
    if ([...draft.path].length > 256) errors.path = 'Enter at most 256 characters.';
    else if (draft.path.trim() === '') errors.path = 'Enter a JSON path.';
  }
  if (draft.inputKind === 'transformed') {
    if (draft.paths.length > MAX_INPUT_PATHS && (!sameKind || !samePaths(draft, start))) {
      errors.paths = INPUT_PATHS_CONSTRAINT;
    } else {
      const row = validatePathRows(draft).find(({ name, path }) => name !== undefined || path !== undefined);
      const first = row?.name ?? row?.path;
      if (first !== undefined) errors.paths = first;
    }
    if (
      (!sameKind || draft.template !== start.template) &&
      (draft.template.length === 0 || [...draft.template].length > 8192)
    ) {
      errors.template = 'Enter a template of 1 to 8192 characters.';
    }
  }
  if (draft.retryAttempts !== start?.retryAttempts && !wholeNumberInRange(draft.retryAttempts, 0, 185)) {
    errors.retryAttempts = 'Enter a whole number from 0 to 185.';
  }
  if (draft.eventAge !== start?.eventAge && !wholeNumberInRange(draft.eventAge, 60, 86400)) {
    errors.eventAge = 'Enter a whole number from 60 to 86400.';
  }
  return errors;
}

export function isFifoTargetArn(target: Target): boolean {
  return target.SqsParameters !== undefined || /^arn:[^:]+:sqs:[^:]+:[^:]+:[^:]+\.fifo$/.test(target.Arn ?? '');
}

export function validateTargetEdit(draft: TargetDraft, read: Target): TargetErrors {
  return validateSettings(draft, isFifoTargetArn(read), targetDraftFrom(read));
}

function inputSettings(draft: TargetDraft): Pick<Target, 'Input' | 'InputPath' | 'InputTransformer'> {
  switch (draft.inputKind) {
    case 'matched':
      return {};
    case 'constant':
      return { Input: draft.input };
    case 'path':
      return { InputPath: draft.path };
    case 'transformed':
      return {
        InputTransformer: {
          ...(draft.paths.length > 0 && {
            InputPathsMap: Object.fromEntries(draft.paths.map(({ name, path }) => [name, path])),
          }),
          InputTemplate: draft.template,
        },
      };
  }
}

function deliverySettings(draft: TargetDraft): Pick<Target, 'DeadLetterConfig' | 'RetryPolicy' | 'RoleArn'> {
  return {
    ...(draft.deadLetter !== undefined && { DeadLetterConfig: { Arn: draft.deadLetter.arn } }),
    ...((draft.retryAttempts !== '' || draft.eventAge !== '') && {
      RetryPolicy: {
        ...(draft.retryAttempts !== '' && { MaximumRetryAttempts: Number(draft.retryAttempts) }),
        ...(draft.eventAge !== '' && { MaximumEventAgeInSeconds: Number(draft.eventAge) }),
      },
    }),
    ...(draft.role !== undefined && { RoleArn: draft.role.arn }),
  };
}

export function buildTarget(draft: TargetDraft): Target | undefined {
  const arn = resourceArn(draft);
  if (arn === undefined || Object.keys(validateTarget(draft)).length > 0) return undefined;
  return {
    Id: draft.id,
    Arn: arn,
    ...(isFifoTarget(draft) && { SqsParameters: { MessageGroupId: draft.messageGroupId } }),
    ...inputSettings(draft),
    ...deliverySettings(draft),
  };
}

export function targetDraftFrom(target: Target): TargetDraft {
  const { Id, Input, InputPath, InputTransformer, DeadLetterConfig, RetryPolicy, RoleArn, SqsParameters } = target;
  const deadLetterArn = DeadLetterConfig?.Arn;
  return {
    ...emptyTarget(),
    id: Id ?? '',
    inputKind:
      Input !== undefined
        ? 'constant'
        : InputPath !== undefined
          ? 'path'
          : InputTransformer
            ? 'transformed'
            : 'matched',
    input: Input ?? '',
    path: InputPath ?? '',
    paths: Object.entries(InputTransformer?.InputPathsMap ?? {}).map(([name, path], key) => ({
      key,
      name,
      path,
      start: { name, path },
    })),
    template: InputTransformer?.InputTemplate ?? '',
    deadLetter:
      deadLetterArn === undefined
        ? undefined
        : { arn: deadLetterArn, label: deadLetterArn.split(':').at(-1) ?? deadLetterArn },
    retryAttempts: RetryPolicy?.MaximumRetryAttempts?.toString() ?? '',
    eventAge: RetryPolicy?.MaximumEventAgeInSeconds?.toString() ?? '',
    role: RoleArn === undefined ? undefined : { name: RoleArn, arn: RoleArn },
    messageGroupId: SqsParameters?.MessageGroupId ?? '',
  };
}

function sameInput(a: TargetDraft, b: TargetDraft): boolean {
  if (a.inputKind !== b.inputKind) return false;
  switch (a.inputKind) {
    case 'matched':
      return true;
    case 'constant':
      return a.input === b.input;
    case 'path':
      return a.path === b.path;
    case 'transformed':
      return a.template === b.template && samePaths(a, b);
  }
}

export function targetDraftDiffers(a: TargetDraft, b: TargetDraft): boolean {
  return (
    a.id !== b.id ||
    a.kind !== b.kind ||
    resourceArn(a) !== resourceArn(b) ||
    a.resource?.value !== b.resource?.value ||
    a.messageGroupId !== b.messageGroupId ||
    !sameInput(a, b) ||
    a.deadLetter?.arn !== b.deadLetter?.arn ||
    a.retryAttempts !== b.retryAttempts ||
    a.eventAge !== b.eventAge ||
    a.role?.arn !== b.role?.arn
  );
}

export function editTargetInput(draft: TargetDraft, read: Target): Target {
  const {
    Input,
    InputPath,
    InputTransformer,
    DeadLetterConfig,
    RetryPolicy,
    RoleArn: _roleArn,
    SqsParameters,
    ...other
  } = read;
  void _roleArn;
  const start = targetDraftFrom(read);
  return {
    ...other,
    ...(sameInput(draft, start)
      ? {
          ...(Input !== undefined && { Input }),
          ...(InputPath !== undefined && { InputPath }),
          ...(InputTransformer !== undefined && { InputTransformer }),
        }
      : inputSettings(draft)),
    ...deliverySettings(draft),
    ...(draft.deadLetter === undefined &&
      DeadLetterConfig !== undefined &&
      DeadLetterConfig.Arn === undefined && { DeadLetterConfig }),
    ...(RetryPolicy !== undefined &&
      draft.retryAttempts === '' &&
      draft.eventAge === '' &&
      start.retryAttempts === '' &&
      start.eventAge === '' && { RetryPolicy }),
    ...(draft.messageGroupId !== ''
      ? { SqsParameters: { ...SqsParameters, MessageGroupId: draft.messageGroupId } }
      : SqsParameters !== undefined && SqsParameters.MessageGroupId === undefined && { SqsParameters }),
  };
}
