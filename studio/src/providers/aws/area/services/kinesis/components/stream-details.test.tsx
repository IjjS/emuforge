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
  const details = createWrapper().findAllKeyValuePairs()[1];
  expect(details?.getElement()).toBeVisible();
  expect(details?.findItems().map((item) => item.findValue()?.getElement().textContent)).toEqual([
    'Active',
    'Provisioned',
    '3',
    '24 hours',
    creationDateText(stream.createdAt),
    '2',
    '1024 KiB',
    'OutgoingBytes, IncomingBytes',
    'None',
  ]);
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
