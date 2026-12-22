import type { AddPermissionFields } from './policy-api';

export interface PermissionDraft {
  StatementId: string;
  Principal: string;
  Action: string;
  SourceArn: string;
  SourceAccount: string;
  EventSourceToken: string;
  PrincipalOrgID: string;
  FunctionUrlAuthType: 'NONE' | 'AWS_IAM' | undefined;
  InvokedViaFunctionUrl: boolean | undefined;
}

export const INITIAL_PERMISSION: PermissionDraft = {
  StatementId: '',
  Principal: '',
  Action: 'lambda:InvokeFunction',
  SourceArn: '',
  SourceAccount: '',
  EventSourceToken: '',
  PrincipalOrgID: '',
  FunctionUrlAuthType: undefined,
  InvokedViaFunctionUrl: undefined,
};

type TextField = Exclude<keyof PermissionDraft, 'FunctionUrlAuthType' | 'InvokedViaFunctionUrl'>;

interface PermissionField {
  key: TextField;
  label: string;
  required?: string;
  description?: string;
  constraint?: { text: string; pattern: RegExp };
}

export const PERMISSION_FIELDS: readonly PermissionField[] = [
  {
    key: 'StatementId',
    label: 'Statement ID',
    required: 'Enter a statement ID.',
    constraint: {
      text: '1 to 100 characters. Use English letters, digits, hyphens or underscores.',
      pattern: /^[A-Za-z0-9_-]{1,100}$/,
    },
  },
  {
    key: 'Principal',
    label: 'Principal',
    required: 'Enter a principal.',
    description: 'Enter an account ID, IAM ARN, service principal or *.',
  },
  { key: 'Action', label: 'Action', required: 'Enter an action.' },
];

export const CONDITION_FIELDS: readonly PermissionField[] = [
  { key: 'SourceArn', label: 'Source ARN', description: 'Enter an ARN or ARN pattern.' },
  {
    key: 'SourceAccount',
    label: 'Source account',
    constraint: { text: 'Use exactly 12 digits.', pattern: /^[0-9]{12}$/ },
  },
  {
    key: 'EventSourceToken',
    label: 'Event source token',
    constraint: {
      text: '1 to 256 characters. Use English letters, digits, periods, hyphens or underscores.',
      pattern: /^[A-Za-z0-9._-]{1,256}$/,
    },
  },
  {
    key: 'PrincipalOrgID',
    label: 'Principal organization ID',
    constraint: {
      text: '12 to 34 characters. Start with o- followed by 10 to 32 lowercase English letters or digits.',
      pattern: /^o-[a-z0-9]{10,32}$/,
    },
  },
];

export function permissionFieldError(field: PermissionField, value: string): string | undefined {
  if (value.trim() === '') return field.required;
  if (field.constraint && !field.constraint.pattern.test(value)) return field.constraint.text;
  return undefined;
}

export function permissionFields(draft: PermissionDraft): AddPermissionFields & { StatementId: string } {
  const { StatementId, Principal, Action, FunctionUrlAuthType, InvokedViaFunctionUrl } = draft;
  const fields: AddPermissionFields & { StatementId: string } = { StatementId, Principal, Action };
  for (const { key } of CONDITION_FIELDS) {
    if (draft[key].trim() !== '') fields[key] = draft[key];
  }
  if (FunctionUrlAuthType !== undefined) fields.FunctionUrlAuthType = FunctionUrlAuthType;
  if (InvokedViaFunctionUrl !== undefined) fields.InvokedViaFunctionUrl = InvokedViaFunctionUrl;
  return fields;
}
