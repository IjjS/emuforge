import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import CopyToClipboard from '@cloudscape-design/components/copy-to-clipboard';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import type { ReactNode } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { ReadFailure, readFailureState } from '../../../components/failure-states';
import { useFollow } from '../../../components/use-follow';
import { failureOf } from '../../../components/use-token-listing';
import { repositoryPolicyPath } from '../paths';
import { DELETE_REPOSITORY_POLICY, GET_REPOSITORY_POLICY } from '../policy-api';
import { useRepositoryPolicy } from '../policy-queries';

export interface PolicySectionActions {
  connection: AreaConnection;
  name: string;
  deleteUnavailable: boolean;
  onDelete: () => void;
}

interface PolicySectionProps {
  title: string;
  thing: string;
  connection: AreaConnection;
  read: ReturnType<typeof useRepositoryPolicy>;
  readOperation: string;
  editPath: string;
  deleteReason: string | undefined;
  onDelete: () => void;
  extraAction?: ReactNode;
  format?: (text: string) => string;
}

export function PolicySection({
  title,
  thing,
  connection,
  read,
  readOperation,
  editPath,
  deleteReason,
  onDelete,
  extraAction,
  format,
}: PolicySectionProps) {
  const handleFollow = useFollow();
  const text = read.data?.kind === 'set' ? read.data.text : undefined;

  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button ariaLabel={`Edit ${thing}`} href={editPath} onFollow={handleFollow}>
                Edit
              </Button>
              <Button
                ariaLabel={`Delete ${thing}`}
                disabled={deleteReason !== undefined}
                disabledReason={deleteReason}
                onClick={onDelete}
              >
                Delete
              </Button>
              {extraAction}
            </SpaceBetween>
          }
        >
          {title}
        </Header>
      }
    >
      {read.isPending && <StatusIndicator type="loading">Loading {thing}</StatusIndicator>}
      {read.isError && (
        <ReadFailure
          state={readFailureState(failureOf(read.error, readOperation), connection, thing)}
          onRetry={() => void read.refetch()}
        />
      )}
      {read.isSuccess && read.data.kind === 'none' && <Box>No {thing}</Box>}
      {read.isSuccess && text !== undefined && (
        <SpaceBetween size="xs">
          <CopyToClipboard
            textToCopy={text}
            copyButtonText="Copy"
            copyButtonAriaLabel={`Copy ${thing}`}
            copySuccessText={`${title} copied`}
            copyErrorText={`${title} could not be copied`}
            popoverRenderWithPortal={false}
          />
          <Box variant="pre" nativeAttributes={{ style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }}>
            {format ? format(text) : text}
          </Box>
        </SpaceBetween>
      )}
    </Container>
  );
}

export function RepositoryPolicySection({ connection, name, deleteUnavailable, onDelete }: PolicySectionActions) {
  const read = useRepositoryPolicy(connection.engineOrigin, name);
  const deleteReason = deleteUnavailable
    ? `${DELETE_REPOSITORY_POLICY} is not implemented by the emulator.`
    : read.isSuccess && read.data.kind === 'set'
      ? undefined
      : read.data?.kind === 'none'
        ? 'No repository policy is set.'
        : 'The repository policy is unavailable.';

  return (
    <PolicySection
      title="Repository policy"
      thing="repository policy"
      connection={connection}
      read={read}
      readOperation={GET_REPOSITORY_POLICY}
      editPath={repositoryPolicyPath(name)}
      deleteReason={deleteReason}
      onDelete={onDelete}
    />
  );
}
