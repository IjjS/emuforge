import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Table from '@cloudscape-design/components/table';

import { nameIdentity } from '../../../components/name-identity';
import { ValueText } from '../../../components/value-text';

interface ImageTagsSectionProps {
  tags: readonly string[];
  unavailableOperation?: string | undefined;
  onRemove: (tag: string) => void;
}

export function ImageTagsSection({ tags, unavailableOperation, onRemove }: ImageTagsSectionProps) {
  return (
    <Table
      ariaLabels={{ tableLabel: 'Tags' }}
      header={<Header variant="h2">Tags</Header>}
      items={tags}
      empty={<Box textAlign="center">No tags</Box>}
      columnDefinitions={[
        { id: 'tag', header: 'Tag', isRowHeader: true, cell: (tag) => <ValueText kind="name" value={tag} /> },
        {
          id: 'actions',
          header: 'Actions',
          cell: (tag) => (
            <Button
              ariaLabel={`Remove tag ${nameIdentity(tag)}`}
              disabled={unavailableOperation !== undefined}
              disabledReason={unavailableOperation && `${unavailableOperation} is not implemented by the emulator.`}
              onClick={() => onRemove(tag)}
            >
              Remove tag
            </Button>
          ),
        },
      ]}
    />
  );
}
