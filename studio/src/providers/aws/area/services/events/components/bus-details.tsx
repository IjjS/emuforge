import type { DescribeEventBusResponse } from '@aws-sdk/client-eventbridge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import { ValueText } from '../../../components/value-text';
import type { useResourceTags } from '../queries';
import { TagsTable } from './tags-table';

interface BusDetailsProps {
  connection: AreaConnection;
  bus: DescribeEventBusResponse;
  tags: ReturnType<typeof useResourceTags>;
  detailsLoading?: boolean;
  editDescriptionDisabled: boolean;
  onEditDescription: () => void;
  manageTagsDisabled: boolean;
  onManageTags: () => void;
}

export function BusDetails({
  connection,
  bus,
  tags,
  detailsLoading = false,
  editDescriptionDisabled,
  onEditDescription,
  manageTagsDisabled,
  onManageTags,
}: BusDetailsProps) {
  const deadLetterArn = bus.DeadLetterConfig?.Arn;

  return (
    <SpaceBetween size="m">
      <Container
        header={
          <Header
            variant="h2"
            actions={
              <Button disabled={editDescriptionDisabled} onClick={onEditDescription}>
                Edit description
              </Button>
            }
          >
            Details
          </Header>
        }
      >
        {detailsLoading ? (
          <Box textAlign="center">
            <StatusIndicator type="loading">Loading event bus</StatusIndicator>
          </Box>
        ) : (
          <SpaceBetween size="m">
            <KeyValuePairs
              items={[
                { label: 'ARN', value: <CopyValue label="ARN" value={bus.Arn} none="-" /> },
                { label: 'Description', value: <ValueText kind="text" value={bus.Description} none="-" /> },
              ]}
            />
            <KeyValuePairs
              columns={2}
              items={[
                {
                  label: 'Creation time',
                  value: <ValueText kind="fixed" value={creationDateText(bus.CreationTime)} />,
                },
                {
                  label: 'Last change',
                  value: <ValueText kind="fixed" value={creationDateText(bus.LastModifiedTime)} />,
                },
              ]}
            />
            {bus.KmsKeyIdentifier && (
              <KeyValuePairs
                items={[{ label: 'KMS key', value: <CopyValue label="KMS key" value={bus.KmsKeyIdentifier} /> }]}
              />
            )}
            {deadLetterArn && (
              <KeyValuePairs
                items={[
                  {
                    label: 'Dead-letter queue ARN',
                    value: <CopyValue label="Dead-letter queue ARN" value={deadLetterArn} />,
                  },
                ]}
              />
            )}
            {bus.Policy && (
              <KeyValuePairs
                items={[
                  {
                    label: 'Resource policy',
                    value: (
                      <Box
                        variant="pre"
                        margin={{ top: 'n', bottom: 'n' }}
                        nativeAttributes={{ style: { whiteSpace: 'pre-wrap' } }}
                      >
                        <ValueText kind="text" value={bus.Policy} />
                      </Box>
                    ),
                  },
                ]}
              />
            )}
          </SpaceBetween>
        )}
      </Container>
      <TagsTable
        connection={connection}
        tags={tags}
        things="event bus tags"
        disabled={manageTagsDisabled}
        onManage={onManageTags}
      />
    </SpaceBetween>
  );
}
