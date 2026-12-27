import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { ReactNode } from 'react';

import { CopyValue } from '../../../../components/copy-value';
import { creationDateText } from '../../../../components/format-date';
import { ValueText } from '../../../../components/value-text';
import { readStreamEncryption, streamSummary } from '../../requests/readings';
import type { StreamDescription } from '../../requests/streams';
import { destinationLabel, sourceLabel } from '../list/labels';
import { StatusText } from '../list/status-text';
import { DestinationDetails } from './destination-details';
import { Pairs, SettingGroup, Settings } from './settings';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Container header={<Header variant="h2">{title}</Header>}>
      <SpaceBetween size="m">{children}</SpaceBetween>
    </Container>
  );
}

function Overview({ stream }: { stream: StreamDescription }) {
  const { status, sourceType, destinationKinds, createdAt } = streamSummary(stream);
  const { LastUpdateTimestamp: updatedAt, FailureDescription: failure } = stream;
  const destinations = destinationKinds.map(destinationLabel).join(', ') || 'No destination';
  const route = sourceType ? `${sourceLabel(sourceType)} → ${destinations}` : destinations;
  return (
    <Section title="Overview">
      <Pairs
        items={[
          { label: 'Status', value: <StatusText status={status} /> },
          { label: 'Source and destination', value: <ValueText kind="fixed" value={route} /> },
          { label: 'Version', value: <ValueText kind="fixed" value={stream.VersionId} none="-" /> },
          {
            label: 'Delivery stream ARN',
            value: <CopyValue label="Delivery stream ARN" value={stream.DeliveryStreamARN} none="-" />,
            wide: true,
          },
          ...(createdAt === undefined
            ? []
            : [{ label: 'Created', value: <ValueText kind="fixed" value={creationDateText(createdAt)} /> }]),
          ...(updatedAt === undefined
            ? []
            : [{ label: 'Last updated', value: <ValueText kind="fixed" value={creationDateText(updatedAt)} /> }]),
        ]}
      />
      {failure !== undefined && (
        <SettingGroup title="Failure" level={3}>
          <Settings settings={failure} level={4} />
        </SettingGroup>
      )}
    </Section>
  );
}

function Encryption({
  encryption,
}: {
  encryption: NonNullable<StreamDescription['DeliveryStreamEncryptionConfiguration']>;
}) {
  const { Status: status, ...key } = encryption;
  const hasKey = Object.values(key).some((value) => value !== undefined);
  return (
    <Section title="Stream encryption">
      <KeyValuePairs items={[{ label: 'Encryption status', value: <StatusText status={status} /> }]} />
      {hasKey && <Settings settings={key} level={3} />}
      {readStreamEncryption(encryption).historicalKey && (
        <Box color="text-body-secondary">Encryption is off. The key settings are the last ones the stream had.</Box>
      )}
    </Section>
  );
}

/** Everything a description says of a stream. What it leaves out is not shown. */
export function StreamDetails({ stream }: { stream: StreamDescription }) {
  const {
    DeliveryStreamEncryptionConfiguration: encryption,
    DeliveryStreamType: type,
    Destinations: destinations = [],
  } = stream;
  const sources = Object.values(stream.Source ?? {}).filter((source) => source !== undefined);
  return (
    <SpaceBetween size="l">
      <Overview stream={stream} />
      <Section title="Source">
        <Settings settings={{ DeliveryStreamType: type }} level={3} />
        {sources.map((source, at) => (
          <Settings key={at} settings={source} level={3} />
        ))}
      </Section>
      {destinations.map((destination, at) => (
        <DestinationDetails
          key={destination.DestinationId ?? at}
          streamName={stream.DeliveryStreamName}
          destination={destination}
        />
      ))}
      {stream.HasMoreDestinations === true && (
        <Box color="text-body-secondary">The emulator holds more destinations than it returned.</Box>
      )}
      {encryption !== undefined && <Encryption encryption={encryption} />}
    </SpaceBetween>
  );
}
