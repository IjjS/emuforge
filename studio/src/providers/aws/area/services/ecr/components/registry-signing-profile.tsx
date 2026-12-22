import FormField from '@cloudscape-design/components/form-field';
import { useState } from 'react';

import { ChoiceSelect, NOT_IN_LIST } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { useHeldChoice } from '../../../components/held-choice';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import { failureOf } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { LIST_SIGNING_PROFILES, listSigningProfiles, type SigningProfileChoice } from '../registry-signing-api';

export function RegistrySigningProfile({
  connection,
  start,
  value,
  index,
  onChange,
}: {
  connection: AreaConnection;
  start: SigningProfileChoice | undefined;
  value: SigningProfileChoice | undefined;
  index: number;
  onChange: (profile: SigningProfileChoice | undefined) => void;
}) {
  const [unavailable, setUnavailable] = useState(false);
  const source: ChoiceSource<SigningProfileChoice> = {
    key: ['ecr', LIST_SIGNING_PROFILES],
    endpoint: connection.engineOrigin,
    operation: LIST_SIGNING_PROFILES,
    readAgainOnOpen: true,
    read: async (endpoint, _text, token, signal) => {
      try {
        return await listSigningProfiles(endpoint, token, signal);
      } catch (error) {
        if (!signal.aborted && failureOf(error, LIST_SIGNING_PROFILES).kind === 'not-implemented') {
          setUnavailable(true);
        }
        throw error;
      }
    },
    optionOf: ({ arn, name, platformId, platformDisplayName, status }) => ({
      label: name ?? arn,
      value: arn,
      ...(name === undefined ? {} : { description: arn }),
      tags: [platformDisplayName, platformId, status].filter((tag) => tag !== undefined),
    }),
  };
  const choices = useHeldChoice(source, start, value, (a, b) => a.arn === b.arn);
  const absent = value !== undefined && choices.optionOf(value).description === NOT_IN_LIST;

  return (
    <FormField
      label="Signing profile"
      constraintText={
        <>
          {value && <ValueText kind="address" value={value.arn} />}
          {absent && <div>{NOT_IN_LIST}</div>}
        </>
      }
    >
      <fieldset disabled={unavailable} style={{ border: 0, margin: 0, padding: 0, minInlineSize: 0 }}>
        <ChoiceSelect
          key={String(unavailable)}
          connection={connection}
          source={choices}
          things="signing profiles"
          placeholder="Choose a signing profile"
          ariaLabel={`Signing profile for rule ${index + 1}`}
          none="No signing profiles available"
          value={value}
          onChange={onChange}
        />
      </fieldset>
      {unavailable && <div role="status">Not implemented by the emulator. ListSigningProfiles is unavailable.</div>}
    </FormField>
  );
}
