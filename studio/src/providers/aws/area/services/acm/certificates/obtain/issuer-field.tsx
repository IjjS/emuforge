import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { RequestError, type RequestFailure } from '../../../../../../../lib/aws/request';
import { ChoiceSelect } from '../../../../components/choice-select';
import type { AreaConnection } from '../../../../components/emulator-line';
import type { ChoiceSource } from '../../../../components/use-paged-choices';
import { ValueText } from '../../../../components/value-text';
import { authorityChoices, authorityFacts, LIST_AUTHORITIES, type Authority } from './authorities';
import type { RequestSectionProps } from './names-and-validation';

function guidance(failure: RequestFailure | undefined): string | undefined {
  switch (failure?.kind) {
    case 'engine-did-not-answer':
      return 'Reconnect to the engine, then retry in the list.';
    case 'emulator-did-not-answer':
      return 'Start the local emulator, then retry in the list.';
    case 'not-implemented':
      return `${LIST_AUTHORITIES} is not implemented by the emulator. Choose Public to request without an authority.`;
    default:
      return undefined;
  }
}

/** The held authorities, and what to do about the last read of them while it is a failed one. */
function useAuthorities(endpoint: string | undefined): [ChoiceSource<Authority>, string | undefined] {
  const [failure, setFailure] = useState<RequestFailure>();
  const source = authorityChoices(endpoint);
  return [
    {
      ...source,
      read: async (at, text, token, signal) => {
        try {
          const page = await source.read(at, text, token, signal);
          if (!signal.aborted) setFailure(undefined);
          return page;
        } catch (error) {
          if (!signal.aborted) setFailure(error instanceof RequestError ? error.failure : undefined);
          throw error;
        }
      },
    },
    guidance(failure),
  ];
}

/** The chosen authority in full, which the closed select cuts. */
function ChosenAuthority({ authority }: { authority: Authority }) {
  return (
    <>
      Send <ValueText kind="address" value={authority.arn} />. {authorityFacts(authority)}
    </>
  );
}

export function IssuerField({
  draft,
  connection,
  error,
  onChange,
}: Omit<RequestSectionProps, 'tried'> & { connection: AreaConnection; error: string | undefined }) {
  const [authorities, recovery] = useAuthorities(connection.engineOrigin);
  return (
    <Container header={<Header variant="h2">Certificate type</Header>}>
      <SpaceBetween size="l">
        <RadioGroup
          ariaLabel="Certificate type"
          value={draft.issuer}
          items={[
            {
              value: 'public',
              label: 'Public',
              description: 'Leave the certificate authority out of the request.',
            },
            {
              value: 'private',
              label: 'Private',
              description: 'Send the ARN of a private certificate authority as the issuer.',
            },
          ]}
          onChange={({ detail }) => onChange({ issuer: detail.value === 'private' ? 'private' : 'public' })}
        />
        {draft.issuer === 'private' && (
          <FormField
            label="Certificate authority"
            description="Transparency logging and export options are left out of a private request."
            constraintText={recovery ?? (draft.authority && <ChosenAuthority authority={draft.authority} />)}
            errorText={error}
          >
            <ChoiceSelect
              source={authorities}
              connection={connection}
              things="private certificate authorities"
              placeholder="Choose a private certificate authority"
              none="No private certificate authorities to choose from. Choose Public to request without one."
              value={draft.authority}
              onChange={(authority) => onChange({ authority })}
            />
          </FormField>
        )}
      </SpaceBetween>
    </Container>
  );
}
