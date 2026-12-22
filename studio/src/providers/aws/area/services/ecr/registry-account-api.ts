import { GetAccountSettingCommand, PutAccountSettingCommand } from '@aws-sdk/client-ecr';

import { sendEcr } from './client';

export const GET_ACCOUNT_SETTING = 'GetAccountSetting';
export const PUT_ACCOUNT_SETTING = 'PutAccountSetting';

export type AccountSettingName = 'BASIC_SCAN_TYPE_VERSION' | 'REGISTRY_POLICY_SCOPE' | 'BLOB_MOUNTING';
export type BlobMountingValue = 'ENABLED' | 'DISABLED';

export type AccountSettingChange =
  { name: 'REGISTRY_POLICY_SCOPE'; value: 'V2' } | { name: 'BLOB_MOUNTING'; value: BlobMountingValue };

interface AccountSetting {
  name: string | undefined;
  value: string | undefined;
  canChangeToV2?: boolean;
}

export async function readAccountSetting(
  endpoint: string,
  name: AccountSettingName,
  signal: AbortSignal,
): Promise<AccountSetting> {
  const output = await sendEcr(
    endpoint,
    GET_ACCOUNT_SETTING,
    (client, abortSignal) => client.send(new GetAccountSettingCommand({ name }), { abortSignal }),
    signal,
  );
  const setting = { name: output.name, value: output.value };
  return name === 'REGISTRY_POLICY_SCOPE' ? { ...setting, canChangeToV2: output.value === 'V1' } : setting;
}

export function putAccountSetting(endpoint: string, { name, value }: AccountSettingChange, signal: AbortSignal) {
  return sendEcr(
    endpoint,
    PUT_ACCOUNT_SETTING,
    (client, abortSignal) => client.send(new PutAccountSettingCommand({ name, value }), { abortSignal }),
    signal,
  );
}
