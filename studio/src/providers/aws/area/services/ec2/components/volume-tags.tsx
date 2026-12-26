import Box from '@cloudscape-design/components/box';
import Header from '@cloudscape-design/components/header';
import Table from '@cloudscape-design/components/table';

import { holdsHiddenWhiteSpace } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { ValueText } from '../../../components/value-text';
import type { Tag } from '../../../lib/ec2-client';

/** A tag's value: free text, but one with white space a browser would collapse is drawn with its exact identity. */
function TagValue({ value }: { value: string }) {
  if (value === '') return <Box color="text-body-secondary">Empty value</Box>;
  return holdsHiddenWhiteSpace(value) ? <NameText name={value} /> : <ValueText kind="text" value={value} />;
}

/** The tags the volume's own read returned, to be read only. */
export function VolumeTags({ tags }: { tags: readonly Tag[] }) {
  return (
    <Table<Tag>
      variant="container"
      header={<Header variant="h2">Tags</Header>}
      ariaLabels={{ tableLabel: 'Tags' }}
      items={tags}
      trackBy="key"
      wrapLines
      empty={
        <Box textAlign="center" variant="strong" color="inherit">
          No tags
        </Box>
      }
      columnDefinitions={[
        // 24 characters and the cell's own padding.
        {
          id: 'key',
          header: 'Key',
          isRowHeader: true,
          minWidth: 'calc(24ch + 40px)',
          cell: ({ key }) => <NameText name={key} />,
        },
        { id: 'value', header: 'Value', cell: ({ value }) => <TagValue value={value} /> },
      ]}
    />
  );
}
