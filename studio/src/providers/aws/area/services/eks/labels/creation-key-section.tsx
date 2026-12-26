import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';

import type { SectionProps } from '../contracts';
import { KeyField } from './key-field';
import type { EncryptionDraft } from './models';

/** The key a new cluster records for its secrets. */
export function CreationKeySection({ connection, draft, onChange, disabled }: SectionProps<EncryptionDraft, never>) {
  return (
    <Container header={<Header variant="h2">Secrets encryption</Header>}>
      <div inert={disabled}>
        <KeyField optional connection={connection} value={draft.key} onChange={(key) => onChange(() => ({ key }))} />
      </div>
    </Container>
  );
}
