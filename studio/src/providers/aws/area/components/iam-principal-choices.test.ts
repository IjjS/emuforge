import { ListRolesCommand, ListUsersCommand } from '@aws-sdk/client-iam';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../lib/aws/client-factory';
import { principalChoices } from '../services/kms/principal-choices';
import { readIamPrincipals } from './iam-principal-choices';

vi.mock('../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const endpoint = 'http://127.0.0.1:8316';
const account = '000000000000';
const prefix = `arn:aws:iam::${account}:`;
const roleArn = `${prefix}role/team/Puller`;
const userArn = `${prefix}user/team/Alice`;
const send = vi.fn<(command: ListRolesCommand | ListUsersCommand) => Promise<unknown>>();

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ReturnType<typeof createAwsClient>);
});

it('reads 50 roles then 50 users per page and preserves the data and each opaque marker', async () => {
  send
    .mockResolvedValueOnce({
      Roles: [{ RoleName: 'Puller', Arn: roleArn, Path: '/team/', Description: 'Pulls images' }],
      IsTruncated: true,
      Marker: 'roles:more',
    })
    .mockResolvedValueOnce({ Roles: [{ RoleName: 'Second', Arn: `${prefix}role/Second` }], Marker: 'ignored' })
    .mockResolvedValueOnce({
      Users: [{ UserName: 'Alice', Arn: userArn, Path: '/team/' }],
      IsTruncated: true,
      Marker: 'users:more',
    })
    .mockResolvedValueOnce({ Users: [{ UserName: 'Bob', Arn: `${prefix}user/Bob` }], Marker: 'ignored' });

  const signal = new AbortController().signal;
  const first = await readIamPrincipals(endpoint, '', undefined, signal);
  const second = await readIamPrincipals(endpoint, '', first.next, signal);
  const third = await readIamPrincipals(endpoint, '', second.next, signal);
  const last = await readIamPrincipals(endpoint, '', third.next, signal);

  expect(first.items).toEqual([
    { kind: 'role', arn: roleArn, name: 'Puller', path: '/team/', description: 'Pulls images' },
  ]);
  expect(second.items).toEqual([{ kind: 'role', arn: `${prefix}role/Second`, name: 'Second' }]);
  expect(third.items).toEqual([{ kind: 'user', arn: userArn, name: 'Alice', path: '/team/' }]);
  expect(last).toEqual({ items: [{ kind: 'user', arn: `${prefix}user/Bob`, name: 'Bob' }] });
  expect(send.mock.calls.map(([command]) => [command.constructor, command.input])).toEqual([
    [ListRolesCommand, { MaxItems: 50 }],
    [ListRolesCommand, { MaxItems: 50, Marker: 'roles:more' }],
    [ListUsersCommand, { MaxItems: 50 }],
    [ListUsersCommand, { MaxItems: 50, Marker: 'users:more' }],
  ]);
});

it('keeps KMS waiting for the key account, then offers its root once before roles and users', async () => {
  expect(principalChoices(endpoint, undefined).ready).toBe(false);
  expect(send).not.toHaveBeenCalled();

  const source = principalChoices(endpoint, account);
  expect(source.ready).toBe(true);
  expect(source.readAgainOnOpen).toBe(true);
  send
    .mockResolvedValueOnce({ Roles: [{ RoleName: 'Puller', Arn: roleArn }], IsTruncated: true, Marker: 'roles' })
    .mockResolvedValueOnce({ Roles: [{ RoleName: 'Other', Arn: `${prefix}role/Other` }] })
    .mockResolvedValueOnce({ Users: [{ UserName: 'Alice', Arn: userArn }] });
  const signal = new AbortController().signal;
  const first = await source.read(endpoint, '', undefined, signal);
  const second = await source.read(endpoint, '', first.next, signal);
  const third = await source.read(endpoint, '', second.next, signal);
  expect([...first.items, ...second.items, ...third.items].map(source.optionOf)).toEqual([
    { value: `${prefix}root`, label: 'This account', description: `${prefix}root`, tags: [`${prefix}root`] },
    { value: roleArn, label: 'Puller', description: 'Role', tags: [roleArn] },
    { value: `${prefix}role/Other`, label: 'Other', description: 'Role', tags: [`${prefix}role/Other`] },
    { value: userArn, label: 'Alice', description: 'User', tags: [userArn] },
  ]);
});
