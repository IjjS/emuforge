import type { Repository, Tag } from '@aws-sdk/client-ecr';
import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';

import { CopyValue } from '../../../components/copy-value';
import { ReadFailure, type ReadFailureState } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { ValueText } from '../../../components/value-text';
import { encryptionText, scanOnPushText, tagMutabilityText } from '../format';

export function RepositoryDetails({ repository }: { repository: Repository }) {
  const mutability = repository.imageTagMutability;
  const filters = repository.imageTagMutabilityExclusionFilters ?? [];
  const encryption = repository.encryptionConfiguration;
  const hasExclusions = mutability === 'MUTABLE_WITH_EXCLUSION' || mutability === 'IMMUTABLE_WITH_EXCLUSION';

  return (
    <Container header={<Header variant="h2">Details</Header>}>
      <KeyValuePairs
        columns={2}
        items={[
          { label: 'URI', value: <CopyValue label="URI" value={repository.repositoryUri} none="-" /> },
          { label: 'ARN', value: <CopyValue label="ARN" value={repository.repositoryArn} none="-" /> },
          { label: 'Registry ID', value: <ValueText kind="name" value={repository.registryId} none="-" /> },
          { label: 'Created', value: <ValueText kind="fixed" value={creationDateText(repository.createdAt)} /> },
          { label: 'Tag mutability', value: <ValueText kind="fixed" value={tagMutabilityText(mutability)} /> },
          {
            label: 'Scan on push',
            value: <ValueText kind="fixed" value={scanOnPushText(repository.imageScanningConfiguration?.scanOnPush)} />,
          },
          { label: 'Encryption', value: <ValueText kind="fixed" value={encryptionText(encryption?.encryptionType)} /> },
          ...(encryption?.kmsKey
            ? [{ label: 'KMS key', value: <CopyValue label="KMS key" value={encryption.kmsKey} /> }]
            : []),
          ...(hasExclusions
            ? [
                {
                  label: 'Exclusion filters',
                  value:
                    filters.length === 0 ? (
                      'No exclusion filters'
                    ) : (
                      <SpaceBetween size="xxxs">
                        {filters.map(({ filter }, index) => (
                          <ValueText key={index} kind="name" value={filter} none="-" />
                        ))}
                      </SpaceBetween>
                    ),
                },
              ]
            : []),
        ]}
      />
    </Container>
  );
}

interface RepositoryTagsProps {
  tags: Tag[] | undefined;
  loading: boolean;
  failure: ReadFailureState | undefined;
  onRetry: () => void;
}

export function RepositoryTags({ tags, loading, failure, onRetry }: RepositoryTagsProps) {
  return (
    <Table
      header={<Header variant="h2">Resource tags</Header>}
      ariaLabels={{ tableLabel: 'Resource tags' }}
      items={failure ? [] : (tags ?? [])}
      loading={loading}
      loadingText="Loading resource tags"
      wrapLines
      columnDefinitions={[
        {
          id: 'key',
          header: 'Key',
          isRowHeader: true,
          minWidth: '24ch',
          cell: (tag) => <ValueText kind="name" value={tag.Key} />,
        },
        { id: 'value', header: 'Value', cell: (tag) => <ValueText kind="text" value={tag.Value} /> },
      ]}
      empty={
        failure ? (
          <ReadFailure state={failure} onRetry={onRetry} />
        ) : tags === undefined && loading ? (
          <StatusIndicator type="loading">Loading resource tags</StatusIndicator>
        ) : (
          <Box textAlign="center" variant="strong">
            No resource tags
          </Box>
        )
      }
    />
  );
}
