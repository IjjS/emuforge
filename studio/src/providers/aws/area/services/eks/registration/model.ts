import type { ConnectorConfigProvider } from '@aws-sdk/client-eks';

import type { RoleChoice } from '../../../components/role-choices';
import type { FieldErrors } from '../contracts';
import { tagsModel, type TagsDraft, type TagsField } from '../labels/models';
import type { RegisterClusterInput } from '../requests/clusters';

export const PROVIDERS = [
  'EKS_ANYWHERE',
  'ANTHOS',
  'GKE',
  'AKS',
  'OPENSHIFT',
  'TANZU',
  'RANCHER',
  'EC2',
  'OTHER',
] as const satisfies readonly ConnectorConfigProvider[];

export interface RegistrationDraft {
  name: string;
  provider: ConnectorConfigProvider | undefined;
  role: RoleChoice | undefined;
  tags: TagsDraft;
}

export type RegistrationField = 'name' | 'provider' | 'role' | TagsField;

export const EMPTY_REGISTRATION: RegistrationDraft = {
  name: '',
  provider: undefined,
  role: undefined,
  tags: tagsModel.initial(),
};

export function isRegistrationChanged({ name, provider, role, tags }: RegistrationDraft): boolean {
  return (
    name !== '' || provider !== undefined || role !== undefined || tagsModel.isChanged(EMPTY_REGISTRATION.tags, tags)
  );
}

export function registrationErrors({ name, provider, role, tags }: RegistrationDraft): FieldErrors<RegistrationField> {
  return {
    ...(name === '' && { name: 'Enter cluster name.' }),
    ...(provider === undefined && { provider: 'Choose provider.' }),
    ...(role === undefined && { role: 'Choose connector role.' }),
    ...tagsModel.errors(undefined, tags),
  };
}

/** `undefined` while a required choice is missing. */
export function registerInput({ name, provider, role, tags }: RegistrationDraft): RegisterClusterInput | undefined {
  if (provider === undefined || role === undefined) return undefined;
  return { name, connectorConfig: { provider, roleArn: role.arn }, ...tagsModel.createFragment(tags) };
}
