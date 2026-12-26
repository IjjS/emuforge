import Box from '@cloudscape-design/components/box';

import { FixedChoiceDescription } from '../../components/choice-select';

/** An instance choice drawn alike in the list and in the closed field, where it wraps instead of being cut. */
export function InstanceSourceOption({ id, details }: { id: string; details: string }) {
  return (
    <Box variant="span" display="block" color="inherit">
      {id}
      {details !== '' && <FixedChoiceDescription>{details}</FixedChoiceDescription>}
    </Box>
  );
}
