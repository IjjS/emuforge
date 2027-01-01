import type { DestinationDescription } from '@aws-sdk/client-firehose';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { useFollow } from '../../../../components/use-follow';
import { EDIT_DESTINATION_TITLE, editDestinationPath } from '../../paths';
import { destinationSettings } from '../../requests/readings';
import { destinationLabel } from '../list/labels';
import { SettingGroup, Settings } from './settings';

/** What each setting is for. A member of no group here is about the target itself. */
const PURPOSES: readonly { title: string; members: ReadonlySet<string> }[] = [
  {
    title: 'Access',
    members: new Set([
      'RoleARN',
      'Username',
      'User',
      'HECToken',
      'SnowflakeRoleConfiguration',
      'SecretsManagerConfiguration',
      'VpcConfigurationDescription',
      'SnowflakeVpcConfiguration',
    ]),
  },
  {
    title: 'Buffering and retries',
    members: new Set(['BufferingHints', 'RetryOptions', 'HECAcknowledgmentTimeoutInSeconds']),
  },
  {
    title: 'Processing',
    members: new Set([
      'ProcessingConfiguration',
      'DataFormatConversionConfiguration',
      'DynamicPartitioningConfiguration',
    ]),
  },
  { title: 'Encryption and logging', members: new Set(['EncryptionConfiguration', 'CloudWatchLoggingOptions']) },
  { title: 'S3 storage', members: new Set(['S3BackupMode', 'S3BackupDescription', 'S3DestinationDescription']) },
];

function byPurpose(settings: object): { title: string; settings: object }[] {
  const returned = Object.entries(settings).filter(([, value]) => value !== undefined && value !== null);
  const target = returned.filter(([member]) => !PURPOSES.some(({ members }) => members.has(member)));
  return [
    { title: 'Target', members: target },
    ...PURPOSES.map(({ title, members }) => ({ title, members: returned.filter(([member]) => members.has(member)) })),
  ].flatMap(({ title, members }) => (members.length === 0 ? [] : [{ title, settings: Object.fromEntries(members) }]));
}

export function DestinationDetails({
  streamName,
  destination,
}: {
  streamName: string;
  destination: DestinationDescription;
}) {
  const follow = useFollow();
  const { DestinationId: id, ...descriptions } = destination;
  const read = destinationSettings(destination);
  const distinctBasic = read?.kind === 'S3' ? read.distinctBasic : {};
  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            id !== undefined &&
            read !== undefined && (
              <Button href={editDestinationPath(streamName, id)} onFollow={follow}>
                {EDIT_DESTINATION_TITLE}
              </Button>
            )
          }
        >
          Destination: {destinationLabel(read?.kind)}
        </Header>
      }
    >
      <SpaceBetween size="l">
        {id !== undefined && <Settings settings={{ DestinationId: id }} level={3} />}
        {read === undefined ? (
          <Settings settings={descriptions} level={3} />
        ) : (
          byPurpose(read.settings).map(({ title, settings }) => (
            <SettingGroup key={title} title={title} level={3}>
              <Settings settings={settings} level={4} />
            </SettingGroup>
          ))
        )}
        {Object.keys(distinctBasic).length > 0 && (
          <SettingGroup title="Different values in the basic S3 description" level={3}>
            <Box color="text-body-secondary">
              The emulator describes this destination twice. These values differ from the ones above.
            </Box>
            <Settings settings={distinctBasic} level={4} />
          </SettingGroup>
        )}
      </SpaceBetween>
    </Container>
  );
}
