import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { NameText } from '../../../components/name-text';

/** The SQL a prepared statement was saved with, to read beside the command that runs it. It is no part of the request. */
export function StatementSql({ sql, workGroup }: { sql: string; workGroup: string }) {
  const [shown, setShown] = useState(false);
  return (
    <SpaceBetween size="s">
      <div>
        <Box variant="h3">Prepared statement SQL</Box>
        <Box color="text-body-secondary">
          Saved in work group <NameText name={workGroup} />. For reference: only the text in the SQL field is submitted
          as the query.
        </Box>
      </div>
      <Button formAction="none" ariaExpanded={shown} onClick={() => setShown(!shown)}>
        {shown ? 'Hide SQL' : 'Show SQL'}
      </Button>
      {shown && (
        <Box
          variant="code"
          display="block"
          nativeAttributes={{ style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }}
        >
          {sql}
        </Box>
      )}
    </SpaceBetween>
  );
}
