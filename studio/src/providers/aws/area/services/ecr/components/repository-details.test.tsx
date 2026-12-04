import type { Repository } from '@aws-sdk/client-ecr';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { creationDateText } from '../../../components/format-date';
import { RepositoryDetails, RepositoryTags } from './repository-details';

const uri = '000000000000.dkr.ecr.us-east-1.localhost/team/app';
const arn = 'arn:aws:ecr:us-east-1:000000000000:repository/team/app';
const kmsKey = 'arn:aws:kms:us-east-1:000000000000:key/test-key';
const registryId = '000000000000';
const createdAt = new Date('2026-12-01T10:00:00Z');
const repository: Repository = {
  repositoryUri: uri,
  repositoryArn: arn,
  registryId,
  createdAt,
  imageTagMutability: 'IMMUTABLE_WITH_EXCLUSION',
  imageScanningConfiguration: { scanOnPush: true },
  encryptionConfiguration: { encryptionType: 'KMS_DSSE', kmsKey },
};

afterEach(() => vi.unstubAllGlobals());

it('shows details and copies the URI, ARN and KMS key exactly as read', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  const { container } = render(<RepositoryDetails repository={repository} />);
  expect(screen.getByRole('heading', { name: 'Details' })).toBeInTheDocument();
  expect(container).toHaveTextContent(registryId);
  expect(container).toHaveTextContent(creationDateText(createdAt));
  expect(container).toHaveTextContent('Immutable, with exclusions');
  expect(screen.getByText('On')).toBeInTheDocument();
  expect(container).toHaveTextContent('KMS, dual-layer');
  for (const [label, value] of [
    ['URI', uri],
    ['ARN', arn],
    ['KMS key', kmsKey],
  ] as const) {
    expect(container).toHaveTextContent(value);
    fireEvent.click(screen.getByRole('button', { name: `Copy ${label}` }));
    expect(writeText).toHaveBeenLastCalledWith(value);
    expect(await screen.findByText(`${label} copied`)).toBeInTheDocument();
  }
});

it('shows filters in order, their empty state for an exclusion mode, and omits irrelevant filters and KMS key', () => {
  const filters = ['z*', 'a*'];
  const { rerender } = render(
    <RepositoryDetails
      repository={{
        ...repository,
        imageTagMutabilityExclusionFilters: filters.map((filter) => ({ filterType: 'WILDCARD', filter })),
      }}
    />,
  );
  expect(screen.getAllByText(/^[za]\*$/).map((entry) => entry.textContent)).toEqual(filters);

  rerender(<RepositoryDetails repository={repository} />);
  expect(screen.getByText('No exclusion filters')).toBeInTheDocument();

  rerender(
    <RepositoryDetails
      repository={{ imageTagMutability: 'MUTABLE', encryptionConfiguration: { encryptionType: 'AES256' } }}
    />,
  );
  expect(screen.queryByText('Exclusion filters')).not.toBeInTheDocument();
  expect(screen.queryByText('KMS key')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Copy KMS key' })).not.toBeInTheDocument();
});

it('shows tag loading and empty states and keeps order, empty values, and markup as text', () => {
  const onRetry = vi.fn();
  const { container, rerender } = render(
    <RepositoryTags tags={undefined} loading failure={undefined} onRetry={onRetry} />,
  );
  const table = createWrapper(container).findTable();
  expect(table?.findLoadingText()?.getElement()).toHaveTextContent('Loading resource tags');

  rerender(<RepositoryTags tags={[]} loading={false} failure={undefined} onRetry={onRetry} />);
  expect(screen.getByText('No resource tags')).toBeInTheDocument();

  const tags = [
    { Key: 'z', Value: '' },
    { Key: '', Value: 'blank key' },
    { Key: '<b>', Value: '<b>' },
  ];
  rerender(<RepositoryTags tags={tags} loading={false} failure={undefined} onRetry={onRetry} />);
  expect(
    tags.map((_, index) => [1, 2].map((column) => table?.findBodyCell(index + 1, column)?.getElement().textContent)),
  ).toEqual([
    ['z', ''],
    ['', 'blank key'],
    ['<b>', '<b>'],
  ]);
  expect(table?.getElement().querySelector('b')).toBeNull();
});
