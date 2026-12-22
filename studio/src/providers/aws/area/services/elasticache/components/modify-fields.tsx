import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useId, useRef, type ReactNode } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ChoiceMultiselect } from '../../../components/choice-multiselect';
import { ChoiceSelect, optional } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { useHeldChoice } from '../../../components/held-choice';
import { nameIdentity } from '../../../components/name-identity';
import { useFollow } from '../../../components/use-follow';
import { OPERATIONS, type CacheCluster } from '../api';
import { isMemcached } from '../choice-api';
import { clusterChoiceSource } from '../choice-sources';
import { LIST_NODE_TYPES, listNodeTypes } from '../modify-api';
import { COUNT_RULE, ZONE_RULE, type useModifyFields } from '../modify-fields';
import type { CacheNodeChoice } from '../modify-queries';
import { EngineField, ParameterGroupField, VersionField } from './choice-engine-fields';
import { DiscoveryField, SecurityGroupsField } from './form-network-fields';
import { FormOptionField } from './form-option-field';
import { AzModeField, OrderedZoneFields, PlacementField } from './form-placement-fields';
import { SecretField } from './form-secret-field';
import { ClusterReadFailure } from './read-failure';
import { ReadValue } from './read-value';

type Fields = ReturnType<typeof useModifyFields>;
type SectionProps = { connection: AreaConnection; cluster: CacheCluster; fields: Fields };
type ComparableValue = string | boolean | number | undefined;

const NODE_COUNT_NOT_REPORTED = 'The emulator did not report the current node count. Refresh to check it.';
const RESIZE_SCOPE = 'This screen changes the node count of Memcached clusters only.';

function engineHoldReason(count: number | undefined, fields: Fields): string | undefined {
  if (count === undefined) return NODE_COUNT_NOT_REPORTED;
  if (count !== 1) {
    return fields.resize
      ? 'Engine changes need a one-node cluster. Save a node count of 1 first, then change the engine.'
      : `Engine changes need a one-node cluster. ${RESIZE_SCOPE}`;
  }
  if (fields.added > 0 || fields.removed > 0) {
    return 'Set the node count back to 1 before changing the engine.';
  }
}

function nodeCountHint(cluster: CacheCluster, fields: Fields): string {
  if (fields.engine.engineChanged) return 'Changing the engine keeps the current node count.';
  if (!isMemcached(cluster.Engine)) return RESIZE_SCOPE;
  return fields.resize ? COUNT_RULE : NODE_COUNT_NOT_REPORTED;
}

function ComparedField({
  current,
  pending,
  children,
}: {
  current?: ComparableValue;
  pending?: ComparableValue;
  children: ReactNode;
}) {
  return (
    <SpaceBetween size="xxs">
      {children}
      <Box fontSize="body-s" color="text-body-secondary">
        Current: <ReadValue value={current} />
        {pending !== undefined && (
          <>
            {' · Pending: '}
            <ReadValue value={pending} />
          </>
        )}
      </Box>
    </SpaceBetween>
  );
}

function ChoiceFailure({
  connection,
  failure,
  resource,
  onRetry,
}: {
  connection: AreaConnection;
  failure: RequestFailure | undefined;
  resource: string;
  onRetry: () => void;
}) {
  if (failure === undefined) return null;
  return (
    <ClusterReadFailure
      connection={connection}
      failure={failure}
      resource={resource}
      title={`Could not load ${resource}.`}
      onRetry={onRetry}
    />
  );
}

export function ModifyConfiguration({ connection, cluster, fields }: SectionProps) {
  const { engine, startType, nodeType, setNodeType } = fields;
  const endpoint = connection.engineOrigin;
  const typeSource = useHeldChoice(
    clusterChoiceSource(
      endpoint,
      LIST_NODE_TYPES,
      ['allowed-node-types', cluster.CacheClusterId],
      async (at, _marker, signal) => ({ items: await listNodeTypes(at, cluster.CacheClusterId, signal) }),
      ({ type, directions }) => ({
        value: type,
        label: type,
        ...optional({ description: directions.join(' · ') || undefined }),
      }),
    ),
    startType,
    nodeType,
    (a, b) => a.type === b.type,
  );
  const pending = cluster.PendingModifiedValues;
  return (
    <Container header={<Header variant="h2">Cluster configuration</Header>}>
      <SpaceBetween size="m">
        <ComparedField current={cluster.Engine}>
          <EngineField
            connection={connection}
            start={engine.start.engine}
            value={engine.engine}
            held={engineHoldReason(cluster.NumCacheNodes, fields)}
            onChange={engine.selectEngine}
          />
        </ComparedField>
        <ComparedField current={cluster.EngineVersion} pending={pending?.EngineVersion}>
          <VersionField
            connection={connection}
            engine={engine.engine?.Engine}
            start={engine.engineChanged ? undefined : engine.startVersion}
            value={engine.version}
            checking={engine.versionCheck.checking || (engine.current.checking && !engine.engineChanged)}
            error={engine.versionError}
            onChange={engine.selectVersion}
          />
        </ComparedField>
        <ChoiceFailure
          connection={connection}
          failure={engine.versionCheck.failure ?? engine.current.failure}
          resource="engine versions"
          onRetry={engine.versionCheck.failure !== undefined ? engine.versionCheck.retry : engine.current.retry}
        />
        <ComparedField current={cluster.CacheParameterGroup?.CacheParameterGroupName}>
          <ParameterGroupField
            connection={connection}
            creating={false}
            family={engine.family}
            start={engine.group === engine.start.group ? engine.start.group : undefined}
            value={engine.group}
            checking={engine.groupCheck.checking}
            error={engine.groupError}
            onChange={engine.selectGroup}
          />
          <Box fontSize="body-s">Check the nodes marked for reboot after changing the parameter group.</Box>
        </ComparedField>
        <ChoiceFailure
          connection={connection}
          failure={engine.groupCheck.failure}
          resource="parameter groups"
          onRetry={engine.groupCheck.retry}
        />
        <ComparedField current={cluster.CacheNodeType} pending={pending?.CacheNodeType}>
          <FormField label="Node type">
            <ChoiceSelect
              connection={connection}
              source={typeSource}
              things="node types"
              value={nodeType}
              placeholder="Choose node type"
              triggerVariant="option"
              onChange={setNodeType}
            />
          </FormField>
        </ComparedField>
      </SpaceBetween>
    </Container>
  );
}

export function ModifyNodes({
  connection,
  cluster,
  fields,
  readingNodes,
  onReadNodes,
}: SectionProps & { readingNodes: boolean; onReadNodes: () => void }) {
  const { nodeOptions, nodeIds, nodeError, setChosenNodes, zoneCheck } = fields;
  const nodes = clusterChoiceSource(
    connection.engineOrigin,
    OPERATIONS.describeCacheClusters,
    ['nodes-to-remove', cluster.CacheClusterId, nodeOptions],
    () => Promise.resolve({ items: nodeOptions }),
    (node: CacheNodeChoice) => ({
      value: node.CacheNodeId,
      label: node.CacheNodeId,
      ...optional({
        description: [node.CustomerAvailabilityZone, node.CacheNodeStatus].filter(Boolean).join(' · ') || undefined,
      }),
    }),
  );
  const zones = clusterChoiceSource(
    connection.engineOrigin,
    'DescribeAvailabilityZones',
    ['zones-for-growth', fields.subnet?.CacheSubnetGroupName, zoneCheck.data],
    () => Promise.resolve({ items: zoneCheck.data ?? [] }),
    (row) => ({
      value: row.name,
      label: row.name,
      tags: [row.id, row.state].filter((part): part is string => part !== undefined),
    }),
  );
  const pending = cluster.PendingModifiedValues;
  const removalRule = `Select ${String(fields.removed)} nodes to remove.`;
  return (
    <Container header={<Header variant="h2">Cache nodes</Header>}>
      <SpaceBetween size="m">
        <ComparedField current={cluster.NumCacheNodes} pending={pending?.NumCacheNodes}>
          <FormField label="Node count" constraintText={nodeCountHint(cluster, fields)} errorText={fields.countError}>
            <Input
              value={fields.countText}
              onChange={({ detail }) => fields.changeCount(detail.value)}
              readOnly={!fields.resize}
            />
          </FormField>
        </ComparedField>
        {fields.added > 0 && (
          <SpaceBetween size="m">
            <AzModeField value={fields.mode} onChange={fields.setMode} />
            <PlacementField single={false} perNode newNodes value={fields.placement} onChange={fields.setPlacement} />
            {fields.explicit && (
              <>
                <Box>{ZONE_RULE}</Box>
                {fields.subnetBlocked ? (
                  <Box color="text-body-secondary">
                    Check the subnet status under Security groups to choose availability zones.
                  </Box>
                ) : (
                  <>
                    <OrderedZoneFields
                      connection={connection}
                      subnet={fields.subnet}
                      source={{ ...zones, ready: !zoneCheck.checking && zoneCheck.failure === undefined }}
                      onOpen={zoneCheck.refresh}
                      added
                      count={fields.added}
                      zones={fields.chosenZones}
                      invalid={fields.zoneError}
                      onChange={fields.changeZone}
                    />
                    <ChoiceFailure
                      connection={connection}
                      failure={zoneCheck.failure}
                      resource="availability zones"
                      onRetry={zoneCheck.retry}
                    />
                  </>
                )}
              </>
            )}
          </SpaceBetween>
        )}
        {(fields.removed > 0 || (pending?.CacheNodeIdsToRemove?.length ?? 0) > 0) && (
          <ComparedField pending={pending?.CacheNodeIdsToRemove?.join(', ')}>
            {fields.removed > 0 && (
              <FormField label="Nodes to remove" constraintText={removalRule} errorText={nodeError}>
                <ChoiceMultiselect
                  connection={connection}
                  source={{ ...nodes, ready: !readingNodes }}
                  things="cache nodes"
                  none="No cache nodes available"
                  placeholder="Select cache nodes"
                  held={readingNodes ? 'Loading cache nodes' : undefined}
                  value={nodeIds.map(
                    (id) => nodeOptions.find(({ CacheNodeId }) => CacheNodeId === id) ?? { CacheNodeId: id },
                  )}
                  onOpen={onReadNodes}
                  onChange={(next) => setChosenNodes(next.map(({ CacheNodeId }) => CacheNodeId))}
                />
              </FormField>
            )}
          </ComparedField>
        )}
      </SpaceBetween>
    </Container>
  );
}

function HeldSubnetFailure({
  connection,
  name,
  failure,
  onRetry,
}: {
  connection: AreaConnection;
  name: string;
  failure: RequestFailure;
  onRetry: () => void;
}) {
  const follow = useFollow();
  const titleId = useId();
  const state = readFailureState(failure, connection, 'subnet group');
  const unavailable = failure.kind === 'not-implemented';
  const plainFailure = failure.kind === 'other' && !state.recovery;
  const title = `Could not read subnet group ${name}.`;
  return (
    <SpaceBetween size="xs" alignItems="start">
      <div role={unavailable ? 'status' : 'alert'}>
        <SpaceBetween size="xxs">
          <StatusIndicator type={state.type}>
            <span id={titleId}>{title}</span>
          </StatusIndicator>
          {!plainFailure && <Box>{state.first}</Box>}
          {state.detail !== undefined && <Box variant="p">{state.detail}</Box>}
        </SpaceBetween>
      </div>
      {state.recovery && (
        <Link href="/" onFollow={follow}>
          Connection status
        </Link>
      )}
      {!unavailable && (
        <Button formAction="none" ariaDescribedby={titleId} onClick={onRetry}>
          Retry
        </Button>
      )}
    </SpaceBetween>
  );
}

function HeldSecurityGroups({
  connection,
  subnetName,
  current,
  subnetCheck,
  onRetry,
}: {
  connection: AreaConnection;
  subnetName: string;
  current: string | undefined;
  subnetCheck: Fields['subnetCheck'];
  onRetry: () => void;
}) {
  const name = nameIdentity(subnetName);
  return (
    <FormField label="Security groups">
      <SpaceBetween size="xs">
        <Box fontSize="body-s" color="text-body-secondary">
          Current: <ReadValue value={current} />
        </Box>
        {subnetCheck.failure !== undefined ? (
          <HeldSubnetFailure connection={connection} name={name} failure={subnetCheck.failure} onRetry={onRetry} />
        ) : subnetCheck.checking ? (
          <StatusIndicator type="loading" nativeAttributes={{ role: 'status' }}>
            Reading subnet group {name}. Security groups can be changed once it loads.
          </StatusIndicator>
        ) : (
          <StatusIndicator type="info">Subnet group {name} is absent from the emulator's list.</StatusIndicator>
        )}
      </SpaceBetween>
    </FormField>
  );
}

export function ModifyNetwork({ connection, cluster, fields }: SectionProps) {
  const { subnet, subnetCheck, subnetBlocked, discoveryBlocked, groupCheck } = fields;
  const subnetName = cluster.CacheSubnetGroupName;
  const securitySection = useRef<HTMLDivElement>(null);

  function handleSubnetRetry() {
    // The field's contents swap during the read. Its enclosing group is a stable focus target.
    securitySection.current?.focus({ preventScroll: true });
    subnetCheck.retry();
  }
  const securityIds = cluster.SecurityGroups?.map(({ SecurityGroupId }) => SecurityGroupId)
    .filter(Boolean)
    .join(', ');
  return (
    <Container header={<Header variant="h2">Network and security</Header>}>
      <SpaceBetween size="m">
        <Box>
          Subnet group: <ReadValue value={cluster.CacheSubnetGroupName} />
          {' · Network type: '}
          <ReadValue value={cluster.NetworkType} />
        </Box>
        <div ref={securitySection} role="group" aria-label="Security groups" tabIndex={-1}>
          {subnetBlocked && subnetName !== undefined ? (
            <HeldSecurityGroups
              connection={connection}
              subnetName={subnetName}
              current={securityIds}
              subnetCheck={subnetCheck}
              onRetry={handleSubnetRetry}
            />
          ) : (
            <ComparedField current={securityIds}>
              <SecurityGroupsField
                connection={connection}
                creating={false}
                vpcId={subnet?.VpcId}
                value={fields.groups}
                error={fields.groupError}
                onChange={fields.setGroups}
              />
            </ComparedField>
          )}
        </div>
        <ChoiceFailure
          connection={connection}
          failure={groupCheck.failure}
          resource="security groups"
          onRetry={groupCheck.retry}
        />
        <ComparedField current={cluster.IpDiscovery}>
          <DiscoveryField
            creating={false}
            network={cluster.NetworkType}
            subnet={subnet}
            value={fields.discovery}
            blockedReason={
              discoveryBlocked ? 'Check the subnet status under Security groups to change IP discovery.' : undefined
            }
            onChange={fields.setDiscovery}
          />
        </ComparedField>
      </SpaceBetween>
    </Container>
  );
}

const TOKEN_ACTIONS = [
  { value: 'SET', label: 'SET', description: 'Send a new token with SET.' },
  { value: 'ROTATE', label: 'ROTATE', description: 'Send a new token with ROTATE.' },
  { value: 'DELETE', label: 'DELETE', description: 'Request removal of the token with DELETE.' },
] as const;

export function ModifyToken({
  cluster,
  fields,
  token,
  revealed,
  pending,
  error,
  onToken,
  onReveal,
  onClear,
}: Omit<SectionProps, 'connection'> & {
  token: string;
  revealed: boolean;
  pending: boolean;
  error: string | undefined;
  onToken: (token: string) => void;
  onReveal: (revealed: boolean) => void;
  onClear: () => void;
}) {
  return (
    <Container header={<Header variant="h2">Authentication token</Header>}>
      <SpaceBetween size="m">
        <Box>
          Auth token enabled: <ReadValue value={cluster.AuthTokenEnabled} />
          {' · Last changed: '}
          <ReadValue value={creationDateText(cluster.AuthTokenLastModifiedDate)} />
          {cluster.PendingModifiedValues?.AuthTokenStatus !== undefined && (
            <>
              {' '}
              {' · Pending: '}
              <ReadValue value={cluster.PendingModifiedValues.AuthTokenStatus} />
            </>
          )}
        </Box>
        <FormOptionField
          label="Auth token action"
          options={TOKEN_ACTIONS}
          fixed={{ value: '', label: 'Keep current', description: 'Keep the current token setting.' }}
          value={fields.strategy}
          disabled={pending}
          onChange={(strategy) => {
            if (strategy !== fields.strategy) onClear();
            fields.setStrategy(strategy);
          }}
        />
        {(fields.strategy === 'SET' || fields.strategy === 'ROTATE') && (
          <SecretField
            value={token}
            revealed={revealed}
            onChange={onToken}
            onReveal={onReveal}
            error={error}
            disabled={pending}
          />
        )}
      </SpaceBetween>
    </Container>
  );
}
