import Box from '@cloudscape-design/components/box';
import Checkbox from '@cloudscape-design/components/checkbox';
import FormField from '@cloudscape-design/components/form-field';
import type { MultiselectProps } from '@cloudscape-design/components/multiselect';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useCallback, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref, type RefObject } from 'react';

import { ChoiceMultiselect } from '../../../components/choice-multiselect';
import { NOT_IN_LIST } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { ReadFailure, readFailureState } from '../../../components/failure-states';
import {
  readSecurityGroupsById,
  securityGroupChoices,
  type SecurityGroupChoice,
} from '../../../components/security-group-choices';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import { failureOf, noEndpoint } from '../../../components/use-token-listing';
import type { SubnetChoice } from '../../../lib/ec2-network-choices';
import { runSubnetChoices } from '../run-queries';
import type { ServiceNetworkDraft } from '../update-form';

const PUBLIC_IP_DESCRIPTION =
  "Without a public IP the emulator ends the task before it starts, as a task that cannot reach its image's registry.";

async function findSubnets(endpoint: string, ids: string[], signal: AbortSignal) {
  const source = runSubnetChoices(endpoint, undefined);
  const found: SubnetChoice[] = [];
  const pending = new Set(ids);
  let token: string | undefined;
  do {
    const page = await source.read(endpoint, '', token, signal);
    for (const subnet of page.items) {
      if (pending.delete(subnet.id)) found.push(subnet);
    }
    token = page.next;
  } while (pending.size > 0 && token !== undefined);
  return found;
}

function selectedChoices<T extends { id: string }>(
  choices: readonly T[],
  starting: readonly T[] | undefined,
  listed: readonly T[] | undefined,
) {
  const missing = new Set<string>();
  const selected = choices.map((choice) => {
    if (!starting?.some(({ id }) => id === choice.id) || listed === undefined) return choice;
    const found = listed.find(({ id }) => id === choice.id);
    if (found === undefined) missing.add(choice.id);
    return found ?? choice;
  });
  return { selected, missing };
}

function markMissing<T extends { id: string }>(source: ChoiceSource<T>, missing: ReadonlySet<string>): ChoiceSource<T> {
  return {
    ...source,
    optionOf: (choice) => {
      const option = source.optionOf(choice);
      return missing.has(choice.id) ? { ...option, description: NOT_IN_LIST } : option;
    },
  };
}

function MissingChoices({ ids }: { ids: ReadonlySet<string> }) {
  return [...ids].map((id) => (
    <Box key={id} color="text-status-inactive">
      {id} · {NOT_IN_LIST}
    </Box>
  ));
}

function subnetVpc(subnets: readonly SubnetChoice[]) {
  return subnets.find(({ vpcId }) => vpcId !== undefined)?.vpcId;
}

function useLookupRetryFocus(
  succeeded: boolean,
  pickerRef: RefObject<MultiselectProps.Ref | null>,
  externalRef: Ref<MultiselectProps.Ref> | undefined,
) {
  const removedFocusedRetry = useRef(false);
  const failureRef = useCallback((element: HTMLDivElement | null) => {
    const retry = element?.querySelector('button');
    if (!retry) return;
    // ReadFailure uses Cloudscape's default submit button. This action only retries the lookup.
    retry.type = 'button';
    return () => {
      // Check before removal, while the browser still knows whether Retry has focus.
      removedFocusedRetry.current = document.activeElement === retry;
    };
  }, []);

  useImperativeHandle(externalRef, () => ({ focus: () => pickerRef.current?.focus() }), [pickerRef]);
  useLayoutEffect(() => {
    if (succeeded && removedFocusedRetry.current && document.activeElement === document.body) {
      pickerRef.current?.focus();
    }
    removedFocusedRetry.current = false;
  });

  return failureRef;
}

function useLookupRetry(query: Pick<UseQueryResult, 'error' | 'refetch'>) {
  const [retryError, setRetryError] = useState<Error | null>(null);
  const handleRetry = () => {
    if (retryError !== null || query.error === null) return;
    // The query clears its error during a retry with no cached data. Keep Retry in the tab order until it settles.
    setRetryError(query.error);
    void query.refetch().finally(() => setRetryError(null));
  };

  return { error: query.error ?? retryError, handleRetry };
}

interface ServiceNetworkFieldsProps {
  connection: AreaConnection;
  value: ServiceNetworkDraft;
  onChange: (value: ServiceNetworkDraft) => void;
  starting?: ServiceNetworkDraft;
  subnetError?: string | undefined;
  subnetsRef?: Ref<MultiselectProps.Ref>;
  groupsRef?: Ref<MultiselectProps.Ref>;
}

export function ServiceNetworkFields({
  connection,
  value,
  onChange,
  starting,
  subnetError,
  subnetsRef,
  groupsRef,
}: ServiceNetworkFieldsProps) {
  const endpoint = connection.engineOrigin;
  const subnetIds = starting?.subnets.map(({ id }) => id) ?? [];
  const groupIds = starting?.groups.map(({ id }) => id) ?? [];
  const allSubnets = runSubnetChoices(endpoint, undefined);
  const allGroups = securityGroupChoices(endpoint);
  const initialSubnets = useQuery({
    queryKey: [...allSubnets.key, 'selected', endpoint, subnetIds],
    queryFn: ({ signal }) => (endpoint === undefined ? noEndpoint() : findSubnets(endpoint, subnetIds, signal)),
    enabled: endpoint !== undefined && subnetIds.length > 0,
    retry: false,
    gcTime: 0,
  });
  const initialGroups = useQuery({
    queryKey: [...allGroups.key, 'selected', endpoint, groupIds],
    queryFn: ({ signal }) =>
      endpoint === undefined ? noEndpoint() : readSecurityGroupsById(endpoint, groupIds, signal),
    enabled: endpoint !== undefined && groupIds.length > 0,
    retry: false,
    gcTime: 0,
  });
  const [restore, setRestore] = useState<SecurityGroupChoice[]>([]);
  const [pendingGroups, setPendingGroups] = useState<SecurityGroupChoice[]>([]);
  const subnetPicker = useRef<MultiselectProps.Ref>(null);
  const groupPicker = useRef<MultiselectProps.Ref>(null);
  const subnetFailureRef = useLookupRetryFocus(initialSubnets.isSuccess, subnetPicker, subnetsRef);
  const groupFailureRef = useLookupRetryFocus(initialGroups.isSuccess, groupPicker, groupsRef);
  const subnetLookup = useLookupRetry(initialSubnets);
  const groupLookup = useLookupRetry(initialGroups);

  const subnets = selectedChoices(value.subnets, starting?.subnets, initialSubnets.data);
  const groups = selectedChoices(value.groups, starting?.groups, initialGroups.data);
  const vpc = subnetVpc(subnets.selected);
  const startingVpc = subnetIds
    .map((id) => initialSubnets.data?.find((subnet) => subnet.id === id)?.vpcId)
    .find((id) => id !== undefined);
  const checkingSubnet = initialSubnets.isFetching && value.subnets[0]?.id === subnetIds[0];
  const checkingGroups = initialGroups.isFetching && value.groups.some(({ id }) => groupIds.includes(id));

  const handleSubnets = (chosen: SubnetChoice[]) => {
    if (chosen.length === 0) {
      setPendingGroups(starting === undefined ? [] : groups.selected);
      onChange({ subnets: [], groups: [], publicIp: value.publicIp });
      return;
    }
    const nextVpc = subnetVpc(chosen);
    if (nextVpc !== undefined && nextVpc === vpc) {
      onChange({ ...value, subnets: chosen });
      return;
    }
    const returning =
      startingVpc === undefined ? nextVpc === undefined && chosen[0]?.id === subnetIds[0] : nextVpc === startingVpc;
    const candidates = [...groups.selected, ...pendingGroups];
    setPendingGroups([]);
    const kept = nextVpc === undefined ? candidates : candidates.filter((group) => group.vpcId === nextVpc);
    const cleared = candidates.filter((group) => !kept.includes(group));
    if (returning) {
      const available = new Map(
        [...kept, ...restore, ...cleared.filter(({ id }) => groupIds.includes(id))].map((group) => [group.id, group]),
      );
      const restored = groupIds.flatMap((id) => {
        const group = available.get(id);
        available.delete(id);
        return group === undefined ? [] : [group];
      });
      onChange({ subnets: chosen, groups: [...restored, ...available.values()], publicIp: value.publicIp });
      setRestore([]);
      return;
    }
    if (starting !== undefined && cleared.some(({ id }) => groupIds.includes(id))) {
      setRestore([
        ...new Map(
          [...restore, ...cleared.filter(({ id }) => groupIds.includes(id))].map((group) => [group.id, group]),
        ).values(),
      ]);
    }
    const groupError =
      starting !== undefined &&
      nextVpc !== undefined &&
      (cleared.length > 0 || restore.length > 0 || value.groupError !== undefined)
        ? `Choose security groups for ${nextVpc}`
        : undefined;
    onChange({
      subnets: chosen,
      groups: kept,
      publicIp: value.publicIp,
      ...(groupError === undefined ? {} : { groupError }),
    });
  };

  return (
    <SpaceBetween size="l">
      <FormField
        label="Subnets"
        description="After the first, only the subnets of its VPC are offered."
        errorText={subnetError}
      >
        <ChoiceMultiselect
          multiselectRef={subnetPicker}
          source={markMissing({ ...runSubnetChoices(endpoint, vpc), readAgainOnOpen: true }, subnets.missing)}
          connection={connection}
          things="subnets"
          placeholder="Choose subnets"
          none={vpc === undefined ? 'No subnets in the local emulator.' : 'No subnets in this VPC.'}
          invalid={subnetError !== undefined}
          held={checkingSubnet || checkingGroups ? 'Reading the service’s network choices' : undefined}
          value={subnets.selected}
          onChange={handleSubnets}
        />
        <MissingChoices ids={subnets.missing} />
        {subnetLookup.error !== null && (
          <div ref={subnetFailureRef}>
            <ReadFailure
              state={readFailureState(failureOf(subnetLookup.error, allSubnets.operation), connection, 'subnets')}
              onRetry={subnetLookup.handleRetry}
            />
          </div>
        )}
      </FormField>
      <FormField
        label="Security groups"
        description={
          subnets.selected.length > 0 && vpc === undefined
            ? 'The VPC is unknown. Choose a listed subnet to narrow the security groups to its VPC.'
            : "Only groups of the chosen subnets' VPC."
        }
        errorText={value.groupError}
      >
        <ChoiceMultiselect
          multiselectRef={groupPicker}
          source={markMissing({ ...securityGroupChoices(endpoint, vpc), ready: !checkingSubnet }, groups.missing)}
          connection={connection}
          things="security groups"
          placeholder="Choose security groups"
          none={vpc === undefined ? 'No security groups in the local emulator.' : 'No security groups in this VPC.'}
          lockedBy={subnets.selected.length === 0 ? 'Subnets' : undefined}
          value={groups.selected}
          onChange={(chosen) =>
            onChange({
              subnets: value.subnets,
              groups: chosen.map((group) =>
                group.vpcId === undefined && !groupIds.includes(group.id) && vpc !== undefined
                  ? { ...group, vpcId: vpc }
                  : group,
              ),
              publicIp: value.publicIp,
            })
          }
        />
        <MissingChoices ids={groups.missing} />
        {groupLookup.error !== null && (
          <div ref={groupFailureRef}>
            <ReadFailure
              state={readFailureState(failureOf(groupLookup.error, allGroups.operation), connection, 'security groups')}
              onRetry={groupLookup.handleRetry}
            />
          </div>
        )}
      </FormField>
      <Checkbox
        checked={value.publicIp}
        description={PUBLIC_IP_DESCRIPTION}
        onChange={({ detail }) => onChange({ ...value, publicIp: detail.checked })}
      >
        Assign public IP
      </Checkbox>
    </SpaceBetween>
  );
}
