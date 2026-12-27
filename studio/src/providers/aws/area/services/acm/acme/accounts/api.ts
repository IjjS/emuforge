import {
  DescribeAcmeAccountCommand,
  ListAcmeAccountsCommand,
  RevokeAcmeAccountCommand,
  type AcmeAccount,
  type AcmeAccountSummary,
} from '@aws-sdk/client-acm';

import { RequestError, sendRequest, UNREADABLE_ANSWER } from '../../../../../../../lib/aws/request';
import { acmClient } from '../../../../components/certificate-list';
import type { TokenPage } from '../../../../components/use-token-listing';
import { isAcmeResourceMissing } from '../shared/missing';

export const ACCOUNT_OPERATIONS = {
  list: 'ListAcmeAccounts',
  describe: 'DescribeAcmeAccount',
  revoke: 'RevokeAcmeAccount',
} as const;

const PAGE_SIZE = 10;

export interface AccountRow {
  /** What identifies the account with its endpoint. It is read and copied, never opened. */
  url: string | undefined;
  status: string | undefined;
}

export type AccountRead = { found: false } | { found: true; account: AcmeAccount };

export function isAccountRevoked(account: AcmeAccount): boolean {
  return account.Status === 'REVOKED';
}

function accountRow(summary: AcmeAccountSummary): AccountRow {
  return { url: summary.AccountUrl, status: summary.Status };
}

export async function listAcmeAccounts(
  endpoint: string,
  endpointArn: string,
  token: string | undefined,
  signal: AbortSignal,
  pageSize = PAGE_SIZE,
): Promise<TokenPage<AccountRow>> {
  const command = new ListAcmeAccountsCommand({
    AcmeEndpointArn: endpointArn,
    MaxResults: pageSize,
    ...(token === undefined ? {} : { NextToken: token }),
  });
  const answer = await sendRequest(
    ACCOUNT_OPERATIONS.list,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return {
    items: (answer.AcmeAccounts ?? []).map(accountRow),
    ...(answer.NextToken ? { next: answer.NextToken } : {}),
  };
}

export async function describeAcmeAccount(
  endpoint: string,
  endpointArn: string,
  accountUrl: string,
  signal: AbortSignal,
): Promise<AccountRead> {
  const operation = ACCOUNT_OPERATIONS.describe;
  const command = new DescribeAcmeAccountCommand({ AcmeEndpointArn: endpointArn, AccountUrl: accountUrl });
  try {
    const { AcmeAccount: account } = await sendRequest(
      operation,
      (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
      signal,
    );
    if (account === undefined) throw new RequestError({ kind: 'other', operation, code: UNREADABLE_ANSWER });
    return { found: true, account };
  } catch (error) {
    if (isAcmeResourceMissing(error)) return { found: false };
    throw error;
  }
}

export async function revokeAcmeAccount(
  endpoint: string,
  endpointArn: string,
  accountUrl: string,
  signal: AbortSignal,
): Promise<void> {
  const command = new RevokeAcmeAccountCommand({ AcmeEndpointArn: endpointArn, AccountUrl: accountUrl });
  await sendRequest(
    ACCOUNT_OPERATIONS.revoke,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
