import { UpdateRepositoryCreationTemplateCommand } from '@aws-sdk/client-ecr';
import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { creationDateText } from '../../../components/format-date';
import type { StoredTemplate } from '../template-api';
import { editTemplatePath, TEMPLATES_PATH, templatePath } from '../template-paths';
import { useTemplate } from '../template-queries';
import {
  announced,
  defer,
  DETAIL_TITLE,
  ENDPOINT,
  notice,
  openDetail,
  openTemplates,
  OTHER_PREFIX,
  page,
  PREFIX,
  refused,
  required,
  send,
  sendOther,
} from './template-page-support.test';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const registryId = '123456789012';
const role = 'arn:aws:iam::123456789012:role/team/Build';
const key = 'arn:aws:kms:us-east-1:123456789012:key/key-id';
const createdAt = new Date('2026-12-12T08:01:02Z');
const updatedAt = new Date('2026-12-13T09:02:03Z');
const repositoryPolicy = '  policy\n<script>document.body.dataset.executed = "yes"</script>\n  last line ';
const lifecyclePolicy = ' { \t\n  <strong>literal</strong>\n}  ';
const template = {
  prefix: PREFIX,
  description: 'Original description',
  appliedFor: ['CREATE_ON_PUSH', 'REPLICATION', 'REPLICATION'],
  customRoleArn: role,
  imageTagMutability: 'IMMUTABLE',
  encryptionConfiguration: { encryptionType: 'KMS', kmsKey: key },
  imageTagMutabilityExclusionFilters: [
    { filterType: 'WILDCARD', filter: 'z*' },
    { filterType: 'WILDCARD', filter: 'a*' },
    { filterType: 'WILDCARD', filter: 'z*' },
  ],
  resourceTags: [
    { Key: ' same ', Value: ' original\nvalue ' },
    { Key: ' same ', Value: '' },
    { Key: '', Value: 'last' },
  ],
  repositoryPolicy,
  lifecyclePolicy,
  createdAt,
  updatedAt,
} satisfies StoredTemplate;

it('opens the decoded prefix, names the surrounding crumbs and reads afresh on Refresh', async () => {
  const first = defer();
  send
    .mockReturnValueOnce(first.pending)
    .mockResolvedValueOnce(page([{ ...template, description: 'Refreshed detail' }]));
  const app = openDetail();
  expect(screen.getByRole('heading', { level: 1, name: DETAIL_TITLE })).toBeVisible();
  expect(screen.getByText('Loading repository creation template')).toBeVisible();
  expect(app.onPageTitle).toHaveBeenLastCalledWith(DETAIL_TITLE);
  await notice();

  const links = required(app.wrapper.findBreadcrumbGroup())
    .findBreadcrumbLinks()
    .map((crumb) => {
      const element = crumb.getElement();
      const link = element.closest('a[href]') ?? element.querySelector('a[href]');
      return [element.textContent, link?.getAttribute('href') ?? null];
    });
  expect(links).toEqual([
    ['EmuForge', '/'],
    ['AWS', '/aws'],
    ['ECR', '/aws/ecr'],
    ['Repository creation templates', TEMPLATES_PATH],
    [PREFIX, null],
  ]);
  await act(async () => first.resolve(page([template])));
  await screen.findByText('Original description');
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(screen.queryByText('Original description')).not.toBeInTheDocument();
  await screen.findByText('Refreshed detail');
  expect(send.mock.calls.map(([command]) => command.input)).toEqual([{ prefixes: [PREFIX] }, { prefixes: [PREFIX] }]);
});

it.each([
  ['TEAM/cache', [], false],
  [PREFIX, [], true],
  [`${PREFIX}/`, [template], true],
] as const)('shows a back link without write actions for %s (%j)', async (prefix, rows, read) => {
  send.mockResolvedValueOnce(page([...rows]));
  openTemplates(templatePath(prefix));
  expect(await screen.findByRole('link', { name: 'Back to repository creation templates' })).toHaveAttribute(
    'href',
    TEMPLATES_PATH,
  );
  expect(screen.getByText(/not found/)).toHaveTextContent(`Repository creation template ${prefix} not found`);
  expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  expect(send.mock.calls.map(([command]) => command.input)).toEqual(read ? [{ prefixes: [prefix] }] : []);
});

it.each([
  [refused('AccessDeniedException', 'Exact read denied.'), 'Exact read denied.'],
  [refused('NotImplemented', 'Exact read unavailable.', 501), 'Not implemented by the emulator'],
] as const)('names the operation and retries the same prefix after %j', async (failure, reason) => {
  send.mockRejectedValueOnce(failure).mockResolvedValueOnce(page([template]));
  const app = openDetail();
  const retry = await screen.findByRole('button', { name: 'Retry' });
  expect(app.container).toHaveTextContent(reason);
  expect(app.container).toHaveTextContent('DescribeRepositoryCreationTemplates');
  expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  fireEvent.click(retry);
  await screen.findByText('Original description');
  expect(send.mock.calls.map(([command]) => command.input)).toEqual([{ prefixes: [PREFIX] }, { prefixes: [PREFIX] }]);
});

it('shows every member, preserves ordered duplicate values and copies the existing ID and ARNs exactly', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  send.mockResolvedValueOnce({ ...page([template]), registryId });

  const app = openDetail();
  await screen.findByText('Original description');
  const details = required(app.wrapper.findKeyValuePairs());
  const displayed = Object.fromEntries(
    details
      .findItems()
      .map((item) => [item.findLabel()?.getElement().textContent, item.findValue()?.getElement().textContent]),
  );
  expect(displayed).toEqual({
    Prefix: PREFIX,
    'Registry ID': registryId,
    Description: template.description,
    'Applied for': template.appliedFor.join(', '),
    'Created at': creationDateText(createdAt),
    'Updated at': creationDateText(updatedAt),
    'Custom role': role,
    'Image tag mutability': 'IMMUTABLE',
    Encryption: 'KMS',
    'KMS key': key,
  });

  const rows = (name: string) => {
    const table = required(
      app.wrapper.findAllTables().find((item) => item.findHeaderSlot()?.getElement().textContent === name),
    );
    return table
      .findRows()
      .map((_, index) => [1, 2].map((column) => table.findBodyCell(index + 1, column)?.getElement().textContent));
  };
  expect(rows('Exclusion filters')).toEqual([
    ['WILDCARD', 'z*'],
    ['WILDCARD', 'a*'],
    ['WILDCARD', 'z*'],
  ]);
  expect(rows('Resource tags')).toEqual([
    [' same ', ' original\nvalue '],
    [' same ', 'Empty string'],
    ['Empty string', 'last'],
  ]);
  expect([...app.container.querySelectorAll('pre')].map((block) => block.textContent)).toEqual([
    repositoryPolicy,
    lifecyclePolicy,
  ]);
  expect(app.container.querySelector('pre script, pre strong')).toBeNull();
  expect(document.body).not.toHaveAttribute('data-executed');

  for (const [label, value] of [
    ['Registry ID', registryId],
    ['Custom role', role],
    ['KMS key', key],
  ]) {
    fireEvent.click(screen.getByRole('button', { name: `Copy ${label}` }));
    expect(writeText).toHaveBeenLastCalledWith(value);
    expect(await screen.findByText(`${label} copied`)).toBeInTheDocument();
  }
  expect(writeText).toHaveBeenCalledTimes(3);

  expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute('href', editTemplatePath(PREFIX));
  send.mockResolvedValueOnce(page([template]));
  fireEvent.click(screen.getByRole('link', { name: 'Edit' }));
  expect(app.router.state.location.pathname).toBe(editTemplatePath(PREFIX));
});

it('distinguishes absent values, present empty strings and empty collections without copy controls', async () => {
  send.mockResolvedValueOnce(
    page([{ prefix: PREFIX, description: '', appliedFor: [], repositoryPolicy: '', resourceTags: [] }]),
  );
  const app = openDetail();
  await screen.findByRole('heading', { name: 'Details' });
  const details = required(app.wrapper.findKeyValuePairs());
  const displayed = Object.fromEntries(
    details
      .findItems()
      .map((item) => [item.findLabel()?.getElement().textContent, item.findValue()?.getElement().textContent]),
  );
  expect(displayed).toMatchObject({
    'Registry ID': 'Not set',
    Description: 'Empty string',
    'Applied for': 'None',
    'Custom role': 'Not set',
    'KMS key': 'Not set',
  });
  for (const [heading, marker] of [
    ['Exclusion filters', 'Not set'],
    ['Resource tags', 'None'],
    ['Repository policy', 'Empty string'],
    ['Lifecycle policy', 'Not set'],
  ]) {
    const section = required(
      app.wrapper.findAllContainers().find((item) => item.findHeader()?.getElement().textContent === heading),
    );
    expect(section.findContent()?.getElement()).toHaveTextContent(marker ?? '');
  }
  expect(screen.queryByRole('button', { name: /^Copy / })).not.toBeInTheDocument();
});

it.each(['prefix', 'target'])(
  'retires the old detail and open dialog when the %s changes with a read pending',
  async (change) => {
    const old = defer();
    const nextPrefix = change === 'prefix' ? OTHER_PREFIX : PREFIX;
    const fresh = page([{ prefix: nextPrefix, description: 'New scope detail' }]);
    send
      .mockResolvedValueOnce(page([template]))
      .mockReturnValueOnce(old.pending)
      .mockResolvedValueOnce(fresh);
    sendOther.mockResolvedValueOnce(fresh);
    const app = openDetail();

    const opener = await screen.findByRole('button', { name: 'Delete' });
    const refresh = screen.getByRole('button', { name: 'Refresh' });
    fireEvent.click(opener);
    expect(await screen.findByRole('dialog')).toBeVisible();
    fireEvent.click(refresh);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));

    if (change === 'prefix') await app.navigate(templatePath(OTHER_PREFIX));
    else app.retarget();
    await screen.findByText('New scope detail');
    expect(send.mock.calls[1]?.[1].abortSignal.aborted).toBe(true);
    await act(async () => old.resolve(page([template])));
    expect(screen.queryByText('Original description')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute('href', editTemplatePath(nextPrefix));
  },
);

it.each(['old first', 'fresh first', 'fresh fails'])(
  'keeps one updated announcement and excludes a stale missing read when %s',
  async (order) => {
    const old = defer();
    const fresh = defer();
    send
      .mockResolvedValueOnce(page([template]))
      .mockReturnValueOnce(old.pending)
      .mockResolvedValueOnce({ repositoryCreationTemplate: { prefix: PREFIX, description: 'New detail' } })
      .mockReturnValueOnce(fresh.pending);
    const app = openTemplates(editTemplatePath(PREFIX));
    const description = await screen.findByRole('textbox', { name: 'Description' });
    renderHook(() => useTemplate(ENDPOINT, PREFIX), { wrapper: app.queryScope });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));

    fireEvent.change(description, { target: { value: 'New detail' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(4));
    expect(send.mock.calls[2]?.[0]).toBeInstanceOf(UpdateRepositoryCreationTemplateCommand);
    expect(send.mock.calls[1]?.[1].abortSignal.aborted).toBe(true);
    expect(app.router.state.location.pathname).toBe(templatePath(PREFIX));
    const flash = await announced(`Updated template ${PREFIX}.`);
    const finishOld = () => act(async () => old.resolve(page()));
    if (order === 'old first') {
      await finishOld();
      expect(screen.getByText('Loading repository creation template')).toBeVisible();
      expect(screen.queryByText(/template .+ not found/)).not.toBeInTheDocument();
    }
    await act(async () => {
      if (order === 'fresh fails') fresh.reject(refused('AccessDeniedException', 'Fresh detail denied.'));
      else fresh.resolve(page([{ prefix: PREFIX, description: 'New detail' }]));
    });
    if (order !== 'old first') await finishOld();
    expect(await screen.findByText(order === 'fresh fails' ? /Fresh detail denied/ : 'New detail')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Back to repository creation templates' })).not.toBeInTheDocument();
    expect(await announced(`Updated template ${PREFIX}.`)).toBe(flash);
  },
);
