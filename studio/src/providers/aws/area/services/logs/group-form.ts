import type { CreateLogGroupCommandInput } from '@aws-sdk/client-cloudwatch-logs';

import type { KmsKeyChoice } from '../../components/kms-key-choices';
import type { EmulatorLogGroupClass } from './format';
import { tagsToRecord, type LogGroupTag } from './tags';

/** What `CreateLogGroup` is sent: the SDK's input with the class widened to the emulator's four. */
export type CreateLogGroupInput = Omit<CreateLogGroupCommandInput, 'logGroupClass'> & {
  logGroupClass: EmulatorLogGroupClass;
};

export interface CreateLogGroupForm {
  name: string;
  logClass: EmulatorLogGroupClass;
  retention: number | undefined;
  deletionProtection: boolean;
  /** The key chosen from the emulator's; none sends no key. */
  kmsKey: KmsKeyChoice | undefined;
  tags: LogGroupTag[];
}

export const INITIAL_GROUP_FORM: CreateLogGroupForm = {
  name: '',
  logClass: 'STANDARD',
  retention: undefined,
  deletionProtection: false,
  kmsKey: undefined,
  tags: [],
};

export const NAME_RULE = '1 to 512 characters. Use letters, digits and . - _ / #. The name cannot start with aws/.';

export function logGroupNameError(name: string): string | undefined {
  if (name.length < 1 || name.length > 512) return 'Enter a name of 1 to 512 characters.';
  if (/[^.\-_/#A-Za-z0-9]/.test(name)) return 'Use only letters, digits and . - _ / #.';
  if (name.startsWith('aws/')) return 'The name cannot start with aws/.';
  return undefined;
}

export function groupFormChanged(form: CreateLogGroupForm): boolean {
  return (
    form.name !== INITIAL_GROUP_FORM.name ||
    form.logClass !== INITIAL_GROUP_FORM.logClass ||
    form.retention !== INITIAL_GROUP_FORM.retention ||
    form.deletionProtection !== INITIAL_GROUP_FORM.deletionProtection ||
    form.kmsKey !== INITIAL_GROUP_FORM.kmsKey ||
    form.tags.length !== 0
  );
}

export function createGroupInput(form: CreateLogGroupForm): CreateLogGroupInput {
  return {
    logGroupName: form.name,
    logGroupClass: form.logClass,
    ...(form.deletionProtection ? { deletionProtectionEnabled: true } : {}),
    ...(form.kmsKey === undefined ? {} : { kmsKeyId: form.kmsKey.arn }),
    ...(form.tags.length > 0 ? { tags: tagsToRecord(form.tags) } : {}),
  };
}
