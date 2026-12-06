import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Table from '@cloudscape-design/components/table';
import { useEffect } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState, ReadFailure, useAnnouncer } from '../../../components/failure-states';
import { ValueText } from '../../../components/value-text';
import type { useResourceTags } from '../queries';
import { useOverflowHint } from '../use-overflow-hint';

const OVERFLOW_HINT = 'Scroll sideways to see tag values.';

interface TagsTableProps {
  connection: AreaConnection;
  tags: ReturnType<typeof useResourceTags>;
  things: string;
  disabled: boolean;
  onManage: () => void;
}

export function TagsTable({ connection, tags, things, disabled, onManage }: TagsTableProps) {
  const [announcement, announce] = useAnnouncer();
  const items = Object.entries(tags.value ?? {}).map(([key, value]) => ({ key, value }));
  const { tableSection, showOverflow } = useOverflowHint(!tags.loading && items.length > 0);
  const failure = tags.failure && readFailureState(tags.failure, connection, things);
  const message = failure?.firstText ?? '';

  useEffect(() => {
    announce(message);
  }, [announce, message]);

  return (
    <div ref={tableSection}>
      <Table
        ariaLabels={{ tableLabel: showOverflow ? `Tags. ${OVERFLOW_HINT}` : 'Tags' }}
        header={
          <Header
            variant="h2"
            description={showOverflow ? OVERFLOW_HINT : undefined}
            actions={
              <Button disabled={disabled} onClick={onManage}>
                Manage tags
              </Button>
            }
          >
            Tags
          </Header>
        }
        items={items}
        trackBy="key"
        columnDefinitions={[
          {
            id: 'key',
            header: 'Key',
            isRowHeader: true,
            minWidth: '28ch',
            cell: ({ key }) => <ValueText kind="name" value={key} />,
          },
          {
            id: 'value',
            header: 'Value',
            width: '40%',
            cell: ({ value }) => (
              <div style={{ contain: 'inline-size' }}>
                <ValueText kind="text" value={value} />
              </div>
            ),
          },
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
    </div>
  );
}
