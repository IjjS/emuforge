import FormField from '@cloudscape-design/components/form-field';
import type { MultiselectProps } from '@cloudscape-design/components/multiselect';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useQuery } from '@tanstack/react-query';
import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';

import { requestFailure } from '../../../../../../lib/aws/request';
import { ChoiceMultiselect } from '../../../components/choice-multiselect';
import type { AreaConnection } from '../../../components/emulator-line';
import { ReadFailure, readFailureState } from '../../../components/failure-states';
import {
  DESCRIBE_SECURITY_GROUPS,
  listSecurityGroupChoices,
  securityGroupChoices,
  type SecurityGroupChoice,
} from '../../../components/security-group-choices';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import { listSubnetChoices, NETWORK_CHOICE_OPERATIONS, type SubnetChoice } from '../../../lib/ec2-network-choices';

export interface LambdaNetwork {
  subnets: readonly SubnetChoice[];
  securityGroups: readonly SecurityGroupChoice[];
}

export interface NetworkFieldsRef {
  focusGroups: () => void;
  groupsReady: () => boolean;
}

interface NetworkFieldsProps {
  connection: AreaConnection;
  value: LambdaNetwork;
  onChange: (network: LambdaNetwork) => void;
  groupErrorText?: string | undefined;
  ref?: Ref<NetworkFieldsRef> | undefined;
}

const SUBNETS = 'Subnets';
const GROUPS = 'Security groups';

function subnetChoices(endpoint: string | undefined, vpcId: string | undefined): ChoiceSource<SubnetChoice> {
  return {
    key: ['aws', 'lambda', 'subnet-choices', vpcId ?? null],
    endpoint,
    operation: NETWORK_CHOICE_OPERATIONS.describeSubnets,
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) => {
      const { choices, nextToken } = await listSubnetChoices(at, token, signal, vpcId);
      return nextToken === undefined ? { items: choices } : { items: choices, next: nextToken };
    },
    optionOf: (subnet) => ({
      value: subnet.id,
      label: subnet.name ?? subnet.id,
      description: [subnet.id, subnet.cidr, subnet.zone, subnet.vpcId].filter(Boolean).join(' · '),
    }),
  };
}

async function groupsInVpc(endpoint: string, vpcId: string, ids: string[], signal: AbortSignal) {
  const found = new Map<string, SecurityGroupChoice>();
  let token: string | undefined;
  do {
    const page = await listSecurityGroupChoices(endpoint, { ids, vpcId }, token, signal);
    for (const group of page.choices) found.set(group.id, group);
    token = page.nextToken;
  } while (token !== undefined);
  return found;
}

export function NetworkFields({ connection, value, onChange, groupErrorText, ref }: NetworkFieldsProps) {
  const { subnets, securityGroups } = value;
  const endpoint = connection.engineOrigin;
  const vpcId = subnets[0]?.vpcId;
  const [checkedVpc, setCheckedVpc] = useState(vpcId);
  const groupsRef = useRef<MultiselectProps.Ref>(null);
  const needsCheck = vpcId !== checkedVpc && vpcId !== undefined && securityGroups.length > 0;
  const ids = securityGroups.map(({ id }) => id);
  const check = useQuery({
    queryKey: ['aws', 'lambda', 'groups-in-vpc', endpoint, vpcId, ids],
    enabled: needsCheck && endpoint !== undefined,
    queryFn: ({ signal }) => {
      if (endpoint === undefined || vpcId === undefined) throw new Error('The engine endpoint or VPC is unknown.');
      return groupsInVpc(endpoint, vpcId, ids, signal);
    },
    gcTime: 0,
    retry: false,
  });

  const verifiedGroups = check.data;
  if (vpcId !== checkedVpc && (!needsCheck || verifiedGroups !== undefined)) {
    setCheckedVpc(vpcId);
  }

  useLayoutEffect(() => {
    if (vpcId === undefined && securityGroups.length > 0) {
      onChange({ subnets, securityGroups: [] });
    } else if (verifiedGroups !== undefined) {
      const kept = securityGroups.flatMap(({ id }) => verifiedGroups.get(id) ?? []);
      if (kept.length !== securityGroups.length || kept.some((group, index) => group !== securityGroups[index])) {
        onChange({ subnets, securityGroups: kept });
      }
    }
  }, [onChange, securityGroups, subnets, verifiedGroups, vpcId]);

  useImperativeHandle(
    ref,
    () => ({
      focusGroups: () => groupsRef.current?.focus(),
      groupsReady: () => !needsCheck,
    }),
    [needsCheck],
  );

  const checkFailure = check.error === null ? undefined : requestFailure(DESCRIBE_SECURITY_GROUPS, check.error);
  return (
    <SpaceBetween size="l">
      <FormField
        label={SUBNETS}
        description="The function's role must allow creating network interfaces, or the emulator refuses the function."
      >
        <ChoiceMultiselect
          source={subnetChoices(endpoint, vpcId)}
          connection={connection}
          things="subnets"
          placeholder="Choose subnets"
          value={subnets}
          onChange={(chosen) => {
            onChange({ subnets: chosen, securityGroups: chosen.length === 0 ? [] : securityGroups });
          }}
        />
      </FormField>
      <FormField label={GROUPS} description="Only groups of the chosen subnets' VPC." errorText={groupErrorText}>
        <ChoiceMultiselect
          source={securityGroupChoices(endpoint, vpcId)}
          connection={connection}
          things="security groups"
          placeholder="Choose security groups"
          value={securityGroups}
          onChange={(chosen) => onChange({ subnets, securityGroups: chosen })}
          lockedBy={vpcId === undefined ? SUBNETS : undefined}
          held={needsCheck ? 'Checking security groups for the chosen VPC' : undefined}
          invalid={groupErrorText !== undefined}
          multiselectRef={groupsRef}
        />
      </FormField>
      {needsCheck && checkFailure !== undefined && (
        <ReadFailure
          state={readFailureState(checkFailure, connection, 'security groups')}
          onRetry={() => void check.refetch()}
        />
      )}
    </SpaceBetween>
  );
}
