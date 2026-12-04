import Box from '@cloudscape-design/components/box';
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
import { sameNetworkChoices } from '../configuration-form';
import { useHeldChoices } from '../queries';
import { HeldChoiceFailure } from './held-choice-failure';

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
  startingNetwork?: LambdaNetwork | undefined;
  ref?: Ref<NetworkFieldsRef> | undefined;
}

const SUBNETS = 'Subnets';
const GROUPS = 'Security groups';

function describeHeld<T extends { id: string }>(
  source: ChoiceSource<T>,
  held: ReadonlyMap<string, T> | undefined,
  initial: readonly T[],
) {
  return {
    ...source,
    optionOf: (choice: T) => {
      if (held !== undefined && initial.includes(choice) && !held.has(choice.id)) {
        return { ...source.optionOf(choice), description: "Not in the emulator's list" };
      }
      return source.optionOf(choice);
    },
  };
}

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

export function NetworkFields({
  connection,
  value,
  onChange,
  groupErrorText,
  startingNetwork,
  ref,
}: NetworkFieldsProps) {
  const { subnets, securityGroups } = value;
  const endpoint = connection.engineOrigin;
  const startingVpc = startingNetwork?.subnets[0]?.vpcId;
  const heldSubnets = useHeldChoices(
    subnetChoices(endpoint, startingVpc),
    startingNetwork?.subnets.map(({ id }) => id) ?? [],
  );
  const vpcId =
    subnets[0]?.vpcId ?? (subnets[0] === undefined ? undefined : heldSubnets.items?.get(subnets[0].id)?.vpcId);
  const heldGroups = useHeldChoices(
    securityGroupChoices(endpoint, startingVpc),
    startingNetwork?.securityGroups.map(({ id }) => id) ?? [],
  );
  const [groupNoticeVpc, setGroupNoticeVpc] = useState<string>();
  const groupsBeforeRemovingSubnets = useRef<readonly SecurityGroupChoice[]>([]);
  const [checkedVpc, setCheckedVpc] = useState(vpcId);
  const subnetsRef = useRef<MultiselectProps.Ref>(null);
  const groupsRef = useRef<MultiselectProps.Ref>(null);
  const startingSubnets = startingNetwork !== undefined && sameNetworkChoices(subnets, startingNetwork.subnets);
  const needsCheck = !startingSubnets && vpcId !== checkedVpc && vpcId !== undefined && securityGroups.length > 0;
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
    if (startingNetwork !== undefined && verifiedGroups !== undefined && ids.some((id) => !verifiedGroups.has(id))) {
      setGroupNoticeVpc(vpcId);
    }
  }

  useLayoutEffect(() => {
    if (startingNetwork === undefined && vpcId === undefined && securityGroups.length > 0) {
      onChange({ subnets, securityGroups: [] });
    } else if (verifiedGroups !== undefined) {
      const kept = securityGroups.flatMap(({ id }) => verifiedGroups.get(id) ?? []);
      if (kept.length !== securityGroups.length || kept.some((group, index) => group !== securityGroups[index])) {
        onChange({ subnets, securityGroups: kept });
      }
    }
  }, [onChange, securityGroups, startingNetwork, subnets, verifiedGroups, vpcId]);

  useImperativeHandle(
    ref,
    () => ({
      focusGroups: () => groupsRef.current?.focus(),
      groupsReady: () => !needsCheck,
    }),
    [needsCheck],
  );

  const handleSubnets = (chosen: SubnetChoice[]) => {
    setGroupNoticeVpc(undefined);
    if (chosen.length === 0) {
      groupsBeforeRemovingSubnets.current = securityGroups;
      onChange({ subnets: [], securityGroups: [] });
    } else if (startingNetwork !== undefined && sameNetworkChoices(chosen, startingNetwork.subnets)) {
      setCheckedVpc(startingVpc ?? chosen[0]?.vpcId);
      onChange(startingNetwork);
    } else {
      const retained =
        startingNetwork !== undefined && subnets.length === 0 ? groupsBeforeRemovingSubnets.current : securityGroups;
      onChange({ subnets: chosen, securityGroups: retained });
    }
  };

  const subnetSource = describeHeld(subnetChoices(endpoint, vpcId), heldSubnets.items, startingNetwork?.subnets ?? []);
  const groupSource = describeHeld(
    securityGroupChoices(endpoint, vpcId),
    heldGroups.items,
    startingNetwork?.securityGroups ?? [],
  );
  const checkFailure = check.error === null ? undefined : requestFailure(DESCRIBE_SECURITY_GROUPS, check.error);
  return (
    <SpaceBetween size="l">
      <FormField
        label={SUBNETS}
        description="The function's role must allow creating network interfaces, or the emulator refuses the function."
      >
        <ChoiceMultiselect
          source={subnetSource}
          connection={connection}
          things="subnets"
          placeholder="Choose subnets"
          value={subnets}
          onChange={handleSubnets}
          multiselectRef={subnetsRef}
        />
        {startingNetwork?.subnets.some((subnet) => subnets.includes(subnet)) && (
          <HeldChoiceFailure
            state={
              heldSubnets.failure === undefined
                ? undefined
                : readFailureState(heldSubnets.failure, connection, 'subnets')
            }
            loading={heldSubnets.loading}
            recovered={heldSubnets.items !== undefined}
            onRetry={heldSubnets.refresh}
            pickerRef={subnetsRef}
          />
        )}
      </FormField>
      <FormField label={GROUPS} description="Only groups of the chosen subnets' VPC." errorText={groupErrorText}>
        <ChoiceMultiselect
          source={groupSource}
          connection={connection}
          things="security groups"
          placeholder="Choose security groups"
          value={securityGroups}
          onChange={(chosen) => {
            setGroupNoticeVpc(undefined);
            onChange({ subnets, securityGroups: chosen });
          }}
          lockedBy={vpcId === undefined ? SUBNETS : undefined}
          held={needsCheck ? 'Checking security groups for the chosen VPC' : undefined}
          invalid={groupErrorText !== undefined}
          multiselectRef={groupsRef}
        />
        {startingNetwork?.securityGroups.some((group) => securityGroups.includes(group)) && (
          <HeldChoiceFailure
            state={
              heldGroups.failure === undefined
                ? undefined
                : readFailureState(heldGroups.failure, connection, 'security groups')
            }
            loading={heldGroups.loading}
            recovered={heldGroups.items !== undefined}
            onRetry={heldGroups.refresh}
            pickerRef={groupsRef}
          />
        )}
      </FormField>
      {groupNoticeVpc !== undefined && groupNoticeVpc === vpcId && (
        <Box color="text-status-info" nativeAttributes={{ role: 'status' }}>
          Choose security groups for {groupNoticeVpc}
        </Box>
      )}
      {needsCheck && checkFailure !== undefined && (
        <ReadFailure
          state={readFailureState(checkFailure, connection, 'security groups')}
          onRetry={() => void check.refetch()}
        />
      )}
    </SpaceBetween>
  );
}
