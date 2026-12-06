import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Table from '@cloudscape-design/components/table';
import { useEffect } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState, ReadFailure, useAnnouncer } from '../../../components/failure-states';
import { ValueText } from '../../../components/value-text';
import type { useResourceTags } from '../queries';

interface TagsTableProps {
  connection: AreaConnection;
  tags: ReturnType<typeof useResourceTags>;
  things: string;
  disabled: boolean;
  onManage: () => void;
}

export function TagsTable({ connection, tags, things, disabled, onManage }: TagsTableProps) {
  const [announcement, announce] = useAnnouncer();
  const failure = tags.failure && readFailureState(tags.failure, connection, things);
  const message = failure?.firstText ?? '';

  useEffect(() => {
    announce(message);
  }, [announce, message]);

  return (
    <>
      <Table
        ariaLabels={{ tableLabel: 'Tags' }}
        header={
          <Header
            variant="h2"
            actions={
              <Button disabled={disabled} onClick={onManage}>
                Manage tags
              </Button>
            }
          >
            Tags
          </Header>
        }
        items={Object.entries(tags.value ?? {}).map(([key, value]) => ({ key, value }))}
        trackBy="key"
        columnDefinitions={[
          {
            id: 'key',
            header: 'Key',
            isRowHeader: true,
            minWidth: '28ch',
            cell: ({ key }) => <ValueText kind="name" value={key} />,
          },
          { id: 'value', header: 'Value', cell: ({ value }) => <ValueText kind="text" value={value} /> },
        ]}
        wrapLines
        loading={tags.loading}
        loadingText="Loading tags"
        empty={
          failure === undefined ? (
            <Box textAlign="center">No tags</Box>
          ) : (
            <ReadFailure state={failure} onRetry={tags.refresh} />
          )
        }
      />
      {announcement}
    </>
  );
}
