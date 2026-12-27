import type { DomainScopeOption } from '@aws-sdk/client-acm';
import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { ChoiceSelect } from '../../../../components/choice-select';
import type { AreaConnection } from '../../../../components/emulator-line';
import { useHeldChoice } from '../../../../components/held-choice';
import { LIST_HOSTED_ZONES, listHostedZones } from '../../../../components/hosted-zone-list';
import type { ChoiceSource } from '../../../../components/use-paged-choices';
import { ValueText } from '../../../../components/value-text';
import { FixedChoice } from '../../certificates/obtain/fixed-choice';
import { ACM_KEY } from '../../shared/queries';
import { useGuidedSource } from '../shared/guided-source';
import { SCOPE_MEMBERS, type DnsDraft, type ScopeMember, type ZoneChoice } from './dns-settings';

const SCOPE_OPTIONS: readonly DomainScopeOption[] = ['ENABLED', 'DISABLED'];
const SCOPE_TEXTS: Record<ScopeMember, { label: string; member: string }> = {
  ExactDomain: { label: 'Exact domain', member: 'the exact domain scope' },
  Subdomains: { label: 'Subdomains', member: 'the subdomains scope' },
  Wildcards: { label: 'Wildcards', member: 'the wildcards scope' },
};

function zoneChoices(engineOrigin: string | undefined): ChoiceSource<ZoneChoice> {
  return {
    key: [...ACM_KEY, LIST_HOSTED_ZONES, 'choices'],
    endpoint: engineOrigin,
    operation: LIST_HOSTED_ZONES,
    readAgainOnOpen: true,
    read: (at, _text, marker, signal) => listHostedZones(at, marker, signal),
    optionOf: ({ id, name, private: isPrivate, comment }) => ({
      value: id,
      label: id,
      description: [
        name,
        isPrivate === undefined ? undefined : isPrivate ? 'Private hosted zone' : 'Public hosted zone',
        comment,
      ]
        .filter(Boolean)
        .join(' · '),
    }),
  };
}

interface DnsFieldsProps {
  value: DnsDraft;
  /** The zone the validation holds, which stays chosen when the emulator no longer lists it. */
  heldZone?: ZoneChoice | undefined;
  connection: AreaConnection;
  onChange: (changes: Partial<DnsDraft>) => void;
}

function ZoneField({ value: { zone }, heldZone, connection, onChange }: DnsFieldsProps) {
  const [guided, guidance] = useGuidedSource(zoneChoices(connection.engineOrigin));
  const source = useHeldChoice(guided, heldZone, zone, (one, other) => one.id === other.id);
  const facts = zone && source.optionOf(zone).description;
  return (
    <FormField
      label="Hosted zone - optional"
      constraintText={
        guidance ??
        (zone && (
          <>
            Send {zone.id} as the hosted zone. {facts && <ValueText kind="text" value={facts} />}
          </>
        ))
      }
    >
      <ChoiceSelect
        source={source}
        connection={connection}
        things="hosted zones"
        none="No hosted zones to choose from."
        fixed="Omit"
        fixedDescription="Leave the hosted zone out of the request."
        value={zone}
        onChange={(chosen) => onChange({ zone: chosen })}
      />
    </FormField>
  );
}

/** The DNS settings of a domain validation, each choice shown with what it sends. */
export function DnsFields(props: DnsFieldsProps) {
  const { value, onChange } = props;
  return (
    <SpaceBetween size="l">
      <FormField label="Prevalidation">
        <Box>Use DNS prevalidation. The settings below are optional.</Box>
      </FormField>
      {SCOPE_MEMBERS.map((member) => (
        <FixedChoice
          key={member}
          {...SCOPE_TEXTS[member]}
          values={SCOPE_OPTIONS}
          value={value.scope[member]}
          onChange={(option) => onChange({ scope: { ...value.scope, [member]: option } })}
        />
      ))}
      <ZoneField {...props} />
    </SpaceBetween>
  );
}
