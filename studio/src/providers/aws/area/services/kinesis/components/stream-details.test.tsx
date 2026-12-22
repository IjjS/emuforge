import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { creationDateText } from '../../../components/format-date';
import type { StreamDetails as Stream } from '../streams-api';
import { StreamDetails } from './stream-details';

const stream: Stream = {
  name: 'orders',
  arn: 'arn:aws:kinesis:us-east-1:000000000000:stream/orders',
  status: 'ACTIVE',
  mode: 'PROVISIONED',
  createdAt: new Date('2026-11-20T10:11:12Z'),
  openShardCount: 3,
  retentionHours: 24,
  encryptionType: 'NONE',
  keyId: undefined,
  consumerCount: 2,
  maxRecordSizeInKiB: 1024,
  shardLevelMetrics: ['OutgoingBytes', 'IncomingBytes'],
};

it('shows the stream summary and offers to copy the ARN', () => {
  const { container } = render(<StreamDetails stream={stream} />);
  expect(screen.getByRole('button', { name: 'Copy ARN' })).toBeVisible();
  expect(container).toHaveTextContent(stream.arn ?? '');
  expect(screen.getByRole('heading', { name: 'Settings', level: 3 })).toBeVisible();
  const values = Object.fromEntries(
    createWrapper()
      .findAllKeyValuePairs()
      .flatMap((pairs) => pairs.findItems())
      .map((item) => [item.findLabel()?.getElement().textContent, item.findValue()?.getElement().textContent]),
  );
  expect(values).toMatchObject({
    Status: 'Active',
    'Capacity mode': 'Provisioned',
    'Open shards': '3',
    Retention: '24 hours',
    Created: creationDateText(stream.createdAt),
    Consumers: '2',
    'Largest record size': '1024 KiB',
    'Shard-level metrics': 'OutgoingBytes, IncomingBytes',
    Encryption: 'None',
  });
});

it('shows KMS with its key and a dash for a value the summary lacks', () => {
  const { container } = render(
    <StreamDetails
      stream={{ ...stream, arn: undefined, encryptionType: 'KMS', keyId: 'alias/key', consumerCount: undefined }}
    />,
  );
  expect(screen.getByText('KMS')).toBeVisible();
  expect(container).toHaveTextContent('alias/key');
  expect(screen.getAllByText('-')).toHaveLength(2);
  expect(screen.queryByRole('button', { name: 'Copy ARN' })).not.toBeInTheDocument();
});

it('shows an unknown status as given', () => {
  render(<StreamDetails stream={{ ...stream, status: 'NEW_STATUS' }} />);
  expect(screen.getByText('NEW_STATUS')).toBeVisible();
});
