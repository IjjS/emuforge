import {
  CreateRepositoryCreationTemplateCommand,
  DeleteRepositoryCreationTemplateCommand,
  DescribeRepositoryCreationTemplatesCommand,
  UpdateRepositoryCreationTemplateCommand,
  type ECRClient,
} from '@aws-sdk/client-ecr';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { EngineCommandSessionRefusal } from '../../../../../lib/aws/engine-session';
import { UNREADABLE_ANSWER } from '../../../../../lib/aws/request';
import {
  CREATE_TEMPLATE,
  createTemplate,
  DELETE_TEMPLATE,
  deleteTemplate,
  listTemplates,
  readTemplate,
  UPDATE_TEMPLATE,
  updateTemplate,
  type CreateTemplateInput,
  type UpdateTemplateInput,
} from './template-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const endpoint = 'http://127.0.0.1:8308';
const prefix = 'team/cache/';
const identity = { prefix };
const minimalCreate = { prefix, appliedFor: [] };
const send = vi.fn();

function serviceError(name: string, message: string, status = 400) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode: status } };
}

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

it('lists first and subsequent pages in emulator order with only the supplied opaque token', async () => {
  const signal = new AbortController().signal;
  const rows = [identity, { prefix: 'ROOT' }, { prefix: 'root' }];
  const nextToken = '/+= opaque token';
  send
    .mockResolvedValueOnce({ repositoryCreationTemplates: rows, nextToken })
    .mockResolvedValueOnce({ repositoryCreationTemplates: [{ prefix: 'a' }] })
    .mockResolvedValueOnce({});

  await expect(listTemplates(endpoint, undefined, signal)).resolves.toStrictEqual({ items: rows, next: nextToken });
  await expect(listTemplates(endpoint, nextToken, signal)).resolves.toStrictEqual({ items: [{ prefix: 'a' }] });
  await expect(listTemplates(endpoint, undefined, signal)).resolves.toStrictEqual({ items: [] });
  expect(send).toHaveBeenNthCalledWith(1, expect.any(DescribeRepositoryCreationTemplatesCommand), {
    abortSignal: signal,
  });
  expect(send).toHaveBeenNthCalledWith(2, expect.any(DescribeRepositoryCreationTemplatesCommand), {
    abortSignal: signal,
  });
  expect(send.mock.calls.map(([command]) => command.input)).toStrictEqual([
    { maxResults: 25 },
    { maxResults: 25, nextToken },
    { maxResults: 25 },
  ]);
});

it.each([prefix, 'ROOT', 'root'])('reads only the exact %s without changing returned properties', async (name) => {
  const signal = new AbortController().signal;
  const registryId = '000000000000';
  const template = {
    prefix: name,
    description: '',
    repositoryPolicy: '  literal\npolicy  ',
    appliedFor: ['REPLICATION', 'REPLICATION', 'CREATE_ON_PUSH'],
    resourceTags: [
      { Key: 'a', Value: '' },
      { Key: 'a', Value: '' },
    ],
    imageTagMutabilityExclusionFilters: [],
    createdAt: new Date('2026-12-22T00:00:00Z'),
    updatedAt: new Date('2026-12-22T00:10:00Z'),
  };
  const siblings = ['ROOT', 'root', 'team/cache'].filter((value) => value !== name).map((value) => ({ prefix: value }));
  send.mockResolvedValueOnce({ registryId, repositoryCreationTemplates: [...siblings, template] });

  await expect(readTemplate(endpoint, name, signal)).resolves.toStrictEqual({ kind: 'found', registryId, template });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(DescribeRepositoryCreationTemplatesCommand), {
    abortSignal: signal,
  });
  expect(send.mock.calls[0]?.[0].input).toStrictEqual({ prefixes: [name] });
});

it.each([{ rows: [] }, { rows: [{ prefix: 'team/cache' }] }])('reports $rows as missing', async ({ rows }) => {
  send.mockResolvedValueOnce({ repositoryCreationTemplates: rows });
  await expect(readTemplate(endpoint, prefix, new AbortController().signal)).resolves.toEqual({ kind: 'missing' });
});

const settings = {
  description: '',
  encryptionConfiguration: { encryptionType: 'KMS', kmsKey: 'key-id' },
  resourceTags: [{ Key: 'team', Value: '' }],
  imageTagMutability: 'IMMUTABLE_WITH_EXCLUSION',
  imageTagMutabilityExclusionFilters: [{ filterType: 'WILDCARD', filter: 'release-*' }],
  repositoryPolicy: ' policy ',
  lifecyclePolicy: 'line 1\nline 2',
  customRoleArn: '',
} satisfies Omit<UpdateTemplateInput, 'prefix'>;

it.each([minimalCreate, { ...minimalCreate, ...settings }] satisfies CreateTemplateInput[])(
  'creates with exactly the supplied input and returns the stored identity',
  async (input) => {
    const signal = new AbortController().signal;
    const template = { ...input, prefix: 'team/cache' };
    send.mockResolvedValueOnce({ repositoryCreationTemplate: template });

    await expect(createTemplate(endpoint, input, signal)).resolves.toStrictEqual(template);
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(CreateRepositoryCreationTemplateCommand), {
      abortSignal: signal,
    });
    expect(send.mock.calls[0]?.[0].input).toStrictEqual(input);
  },
);

it.each([{}, { repositoryCreationTemplate: {} }, { repositoryCreationTemplate: { prefix: '' } }])(
  'fails a Create answer without a stored identity',
  async (answer) => {
    send.mockResolvedValueOnce(answer);
    await expect(createTemplate(endpoint, minimalCreate, new AbortController().signal)).rejects.toMatchObject({
      failure: { kind: 'other', operation: CREATE_TEMPLATE, code: UNREADABLE_ANSWER },
    });
  },
);

it.each([
  { ...identity, description: '' },
  { ...identity, appliedFor: [], resourceTags: [], customRoleArn: '' },
  { ...identity, ...settings },
] satisfies UpdateTemplateInput[])(
  'updates exactly the supplied settings and returns the stored template',
  async (input) => {
    const signal = new AbortController().signal;
    const template = { appliedFor: ['REPLICATION'], ...input };
    send.mockResolvedValueOnce({ repositoryCreationTemplate: template });

    await expect(updateTemplate(endpoint, input, signal)).resolves.toStrictEqual({ kind: 'success', template });
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(UpdateRepositoryCreationTemplateCommand), {
      abortSignal: signal,
    });
    expect(send.mock.calls[0]?.[0].input).toStrictEqual(input);
  },
);

it('deletes by the stored prefix alone and returns the removed template', async () => {
  const signal = new AbortController().signal;
  const template = { ...identity, description: 'removed' };
  send.mockResolvedValueOnce({ repositoryCreationTemplate: template });

  await expect(deleteTemplate(endpoint, prefix, signal)).resolves.toStrictEqual({ kind: 'success', template });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(DeleteRepositoryCreationTemplateCommand), {
    abortSignal: signal,
  });
  expect(send.mock.calls[0]?.[0].input).toStrictEqual(identity);
});

const update = (signal: AbortSignal) => updateTemplate(endpoint, identity, signal);
const remove = (signal: AbortSignal) => deleteTemplate(endpoint, prefix, signal);
const create = (signal: AbortSignal) => createTemplate(endpoint, minimalCreate, signal);

it.each([
  [UPDATE_TEMPLATE, update],
  [DELETE_TEMPLATE, remove],
] as const)('classifies the missing target on %s and retains its reason', async (operation, request) => {
  const code = 'TemplateNotFoundException';
  const message = 'The template was removed.';
  send.mockRejectedValueOnce(serviceError(code, message));
  await expect(request(new AbortController().signal)).resolves.toEqual({
    kind: 'missing',
    failure: { kind: 'other', operation, code, message },
  });
});

it.each([
  [CREATE_TEMPLATE, create, 'TemplateAlreadyExistsException', 'Already stored.'],
  [UPDATE_TEMPLATE, update, 'InvalidParameterException', 'The configuration was refused.'],
  [DELETE_TEMPLATE, remove, 'ServerException', 'The service rejected Delete.'],
] as const)('preserves an ordinary %s refusal', async (operation, request, code, message) => {
  send.mockRejectedValueOnce(serviceError(code, message));
  await expect(request(new AbortController().signal)).rejects.toMatchObject({
    failure: { kind: 'other', operation, code, message },
  });
});

it.each([
  [UPDATE_TEMPLATE, update],
  [DELETE_TEMPLATE, remove],
] as const)('preserves a session refusal on %s with a missing-template code', async (operation, request) => {
  const code = 'TemplateNotFoundException';
  const message = 'Refused by the session gate.';
  send.mockRejectedValueOnce(new EngineCommandSessionRefusal(serviceError(code, message, 401)));
  await expect(request(new AbortController().signal)).rejects.toMatchObject({
    failure: { kind: 'other', operation, code, message, sessionRefused: true },
  });
});

it.each(
  Object.entries({
    list: (signal: AbortSignal) => listTemplates(endpoint, undefined, signal),
    read: (signal: AbortSignal) => readTemplate(endpoint, prefix, signal),
    create,
    update,
    delete: remove,
  }),
)('ends an aborted %s before a response can be used', async (_name, request) => {
  let finish: (response: object) => void = () => {};
  const late = new Promise<object>((resolve) => {
    finish = resolve;
  });
  send.mockReturnValueOnce(late);
  const controller = new AbortController();
  const pending = request(controller.signal);
  controller.abort(new DOMException('The read or write is obsolete.', 'AbortError'));
  await expect(pending).rejects.toBe(controller.signal.reason);
  finish({ repositoryCreationTemplate: identity, repositoryCreationTemplates: [identity] });
  await expect(request(controller.signal)).rejects.toBe(controller.signal.reason);
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.anything(), { abortSignal: controller.signal });
});
