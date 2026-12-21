import type { CreateEmailIdentityRequest, DkimSigningKeyLength } from '@aws-sdk/client-sesv2';

import type { TagRow } from '../../lib/tag-rows';

export interface CreateIdentityForm {
  name: string;
  configurationSet: string | undefined;
  keyLength: DkimSigningKeyLength | undefined;
  rows: TagRow[];
}

export const INITIAL_CREATE_FORM: CreateIdentityForm = {
  name: '',
  configurationSet: undefined,
  keyLength: undefined,
  rows: [],
};

export function identityKind(name: string): 'empty' | 'email' | 'domain' {
  if (name === '') return 'empty';
  return name.includes('@') ? 'email' : 'domain';
}

export function createFormChanged({ name, configurationSet, keyLength, rows }: CreateIdentityForm): boolean {
  return name !== '' || configurationSet !== undefined || keyLength !== undefined || rows.length !== 0;
}

export function createFormInput(
  { name, configurationSet, keyLength }: CreateIdentityForm,
  tags: readonly TagRow[],
): CreateEmailIdentityRequest {
  return {
    EmailIdentity: name,
    ...(configurationSet === undefined ? {} : { ConfigurationSetName: configurationSet }),
    ...(tags.length === 0 ? {} : { Tags: tags.map(({ key, value }) => ({ Key: key, Value: value })) }),
    ...(identityKind(name) === 'domain' && keyLength !== undefined
      ? { DkimSigningAttributes: { NextSigningKeyLength: keyLength } }
      : {}),
  };
}
