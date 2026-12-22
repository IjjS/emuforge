import FormField from '@cloudscape-design/components/form-field';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { AZMode } from '@aws-sdk/client-elasticache';
import { useState } from 'react';

import { ChoiceSelect, optional } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import type { AvailabilityZone } from '../../../lib/ec2-availability-zones';
import type { SubnetGroupChoice } from '../choice-api';
import { clusterZoneChoices } from '../choice-sources';
import { USE_DEFAULT } from '../form-options';
import { FormOptionField } from './form-option-field';

const AZ_MODES = [
  { value: 'single-az', label: 'Single zone', description: 'Request a single availability zone.' },
  { value: 'cross-az', label: 'Across zones', description: 'Request distribution across availability zones.' },
] as const;

const PLACEMENTS = [
  { value: 'automatic', label: 'Automatic', description: 'Leave zone selection to the emulator.' },
  { value: 'single', label: 'Same zone for all nodes', description: 'Request the same zone for all nodes.' },
  { value: 'per-node', label: 'Per node', description: 'Send the zones in node order.' },
] as const;

export type Placement = (typeof PLACEMENTS)[number]['value'];
export type OrderedZones = Partial<Record<number, AvailabilityZone>>;

export function AzModeField({
  value,
  onChange,
}: {
  value: AZMode | undefined;
  onChange: (value: AZMode | undefined) => void;
}) {
  return (
    <FormOptionField
      label="Availability zone mode - optional"
      fixed={USE_DEFAULT}
      options={AZ_MODES}
      value={value}
      onChange={onChange}
    />
  );
}

export function PlacementField({
  value,
  onChange,
  single,
  perNode,
}: {
  value: Placement;
  onChange: (value: Placement) => void;
  single: boolean;
  perNode: boolean;
}) {
  return (
    <FormOptionField
      label="Placement"
      options={PLACEMENTS.filter(
        ({ value }) => value === 'automatic' || (value === 'single' && single) || (value === 'per-node' && perNode),
      )}
      value={value}
      onChange={(choice) => onChange(choice ?? 'automatic')}
    />
  );
}

type ZoneProps = {
  connection: AreaConnection;
  subnet: SubnetGroupChoice | undefined;
};

export function ZoneField({
  connection,
  subnet,
  label,
  value,
  onChange,
  error,
}: ZoneProps & {
  label: string;
  value: AvailabilityZone | undefined;
  onChange: (value: AvailabilityZone | undefined) => void;
  error?: string | undefined;
}) {
  return (
    <FormField label={label} {...optional({ errorText: error })}>
      <ChoiceSelect
        connection={connection}
        source={clusterZoneChoices(connection.engineOrigin, subnet)}
        things="availability zones"
        none="No availability zones available"
        placeholder="Choose availability zone"
        value={value}
        onChange={onChange}
      />
    </FormField>
  );
}

const ZONES_PER_PAGE = 20;

export function OrderedZoneFields({
  connection,
  subnet,
  count,
  zones,
  invalid,
  onChange,
}: ZoneProps & {
  count: number;
  zones: OrderedZones;
  invalid: boolean;
  onChange: (index: number, zone: AvailabilityZone | undefined) => void;
}) {
  const [page, setPage] = useState(1);
  const pages = Math.ceil(count / ZONES_PER_PAGE);
  const current = Math.min(page, pages);
  if (current > 0 && current !== page) setPage(current);
  if (count === 0) return null;
  const first = (current - 1) * ZONES_PER_PAGE;
  return (
    <SpaceBetween size="m">
      {Array.from({ length: Math.min(ZONES_PER_PAGE, count - first) }, (_, offset) => {
        const index = first + offset;
        return (
          <ZoneField
            key={index}
            connection={connection}
            subnet={subnet}
            label={`Availability zone for node ${String(index + 1)}`}
            value={zones[index]}
            onChange={(zone) => onChange(index, zone)}
            error={invalid && zones[index] === undefined ? 'Choose one zone for each node.' : undefined}
          />
        );
      })}
      {pages > 1 && (
        <Pagination
          currentPageIndex={current}
          pagesCount={pages}
          onChange={({ detail }) => setPage(detail.currentPageIndex)}
          ariaLabels={{
            nextPageLabel: 'Next page of nodes',
            previousPageLabel: 'Previous page of nodes',
            pageLabel: (index) => `Page ${String(index)} of nodes`,
          }}
        />
      )}
    </SpaceBetween>
  );
}
