import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { optional } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { nameIdentity } from '../../../components/name-identity';
import type { TagsFieldRef } from '../../../components/tags-field';
import { TagsField } from '../../../components/tags-field';
import { checkTagRows } from '../../../lib/tag-rows';
import type { Ref } from 'react';
import { isMemcached } from '../choice-api';
import { clusterPort, positiveInteger } from '../create-api';
import { changeCount, changeSubnet, reconcileNetwork, setOrderedZone } from '../create-form-state';
import type { useStandaloneFields } from '../create-validation';
import { EngineField, ParameterGroupField, VersionField } from './choice-engine-fields';
import { DiscoveryField, NetworkTypeField, SecurityGroupsField, SubnetGroupField } from './form-network-fields';
import { CREATE_USE_DEFAULT, NONE, USE_DEFAULT } from '../form-options';
import { FormOptionField } from './form-option-field';
import { AzModeField, OrderedZoneFields, PlacementField, ZoneField } from './form-placement-fields';
import { SecretField } from './form-secret-field';
import { ClusterReadFailure } from './read-failure';

const COUNT_RULE = 'Enter a whole number of at least 1.';
const PORT_RULE = 'Enter a whole number from 1 to 65535.';
const ENCRYPTION = [
  { value: 'enabled', label: 'Enabled', description: 'Request encryption in transit.' },
  { value: 'disabled', label: 'Disabled', description: 'Request a cluster without encryption in transit.' },
] as const;

export function CreateStandaloneFields({
  connection,
  fields,
  tried,
  tagsRef,
  token,
  reveal,
  pending,
  onToken,
  onReveal,
}: {
  connection: AreaConnection;
  fields: ReturnType<typeof useStandaloneFields>;
  tried: boolean;
  tagsRef: Ref<TagsFieldRef>;
  token: string;
  reveal: boolean;
  pending: boolean;
  onToken: (value: string) => void;
  onReveal: (value: boolean) => void;
}) {
  const {
    form,
    change,
    selectEngine,
    selectVersion,
    selectParameter,
    versionCheck,
    parameterCheck,
    checkingOldVersion,
  } = fields;
  const memcached = isMemcached(form.engine?.Engine);
  const count = positiveInteger(form.count);
  const zonesInvalid =
    tried && form.placement === 'per-node' && count !== undefined && Object.keys(form.zones).length !== count;
  const versionPending = checkingOldVersion && versionCheck.checking;
  const deniedMode = parameterCheck.data === false;
  const tags = checkTagRows(form.tags, undefined, { blankRows: true });

  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Engine and nodes</Header>}>
        <SpaceBetween size="m">
          <EngineField
            connection={connection}
            value={form.engine}
            onChange={selectEngine}
            error={tried && form.engine === undefined ? 'Choose engine.' : undefined}
          />
          <VersionField
            connection={connection}
            engine={form.engine?.Engine}
            value={form.version}
            onChange={selectVersion}
            checking={versionPending}
            error={tried && form.version === undefined ? 'Choose engine version.' : undefined}
          />
          {versionCheck.failure !== undefined && (
            <ClusterReadFailure
              failure={versionCheck.failure}
              connection={connection}
              resource="engine versions"
              title="Could not load engine versions."
              onRetry={versionCheck.retry}
            />
          )}
          <ParameterGroupField
            connection={connection}
            family={form.version?.CacheParameterGroupFamily}
            value={form.parameter}
            onChange={selectParameter}
            creating
            lockedBy={checkingOldVersion ? 'engine version' : undefined}
            error={deniedMode ? 'Choose a parameter group with cluster mode off.' : undefined}
          />
          {parameterCheck.checking && <StatusIndicator type="loading">Checking parameter group</StatusIndicator>}
          {parameterCheck.failure !== undefined && form.parameter !== undefined && (
            <ClusterReadFailure
              failure={parameterCheck.failure}
              connection={connection}
              resource="parameter groups"
              title={`Could not check parameter group ${nameIdentity(form.parameter.CacheParameterGroupName)}.`}
              onRetry={parameterCheck.retry}
            />
          )}
          <FormField
            label="Node type"
            {...optional({ errorText: tried && form.type.trim() === '' ? 'Enter node type.' : undefined })}
          >
            <Input
              value={form.type}
              placeholder="cache.t3.micro"
              onChange={({ detail }) => change({ type: detail.value })}
            />
          </FormField>
          {memcached ? (
            <FormField
              label="Node count"
              constraintText={COUNT_RULE}
              {...optional({ errorText: tried && count === undefined ? COUNT_RULE : undefined })}
            >
              <Input
                inputMode="numeric"
                value={form.count}
                onChange={({ detail }) => change(changeCount(form, detail.value))}
              />
            </FormField>
          ) : (
            form.engine !== undefined && (
              <FormField label="Node count">
                <Box>1 node</Box>
              </FormField>
            )
          )}
        </SpaceBetween>
      </Container>
      <Container
        header={
          <Header
            variant="h2"
            description={
              <>
                <strong>{USE_DEFAULT.label}.</strong> {USE_DEFAULT.description} <strong>{NONE.label}.</strong>{' '}
                {NONE.description}
              </>
            }
          >
            Network and placement
          </Header>
        }
      >
        <SpaceBetween size="m">
          <SubnetGroupField
            connection={connection}
            value={form.subnet}
            onChange={(subnet) => change(changeSubnet(form, subnet))}
          />
          <SecurityGroupsField
            connection={connection}
            vpcId={form.subnet?.VpcId}
            value={form.securityGroups}
            onChange={(securityGroups) => change({ securityGroups })}
            creating
          />
          <NetworkTypeField
            subnet={form.subnet}
            value={form.network}
            onChange={(network) => change(reconcileNetwork(form, form.subnet, network))}
          />
          <DiscoveryField
            network={form.network}
            subnet={form.subnet}
            value={form.discovery}
            onChange={(discovery) => change({ discovery })}
            creating
          />
          <PlacementField
            value={form.placement}
            single
            perNode={memcached}
            onChange={(placement) => change({ placement, zone: undefined, zones: {} })}
          />
          {memcached && <AzModeField creating value={form.azMode} onChange={(azMode) => change({ azMode })} />}
          {form.placement === 'single' && (
            <ZoneField
              connection={connection}
              subnet={form.subnet}
              label="Availability zone"
              value={form.zone}
              onChange={(zone) => change({ zone })}
              error={tried && form.zone === undefined ? 'Choose availability zone.' : undefined}
            />
          )}
          {form.placement === 'per-node' && (
            <FormField
              label="Node placement"
              constraintText="Choose one zone for each node."
              {...optional({
                errorText: zonesInvalid && (count ?? 0) > 20 ? 'Choose one zone for each node.' : undefined,
              })}
            >
              <OrderedZoneFields
                connection={connection}
                subnet={form.subnet}
                count={count ?? 0}
                zones={form.zones}
                invalid={zonesInvalid}
                onChange={(index, zone) => change({ zones: setOrderedZone(form.zones, index, zone) })}
              />
            </FormField>
          )}
          <FormField
            label="Port - optional"
            constraintText={PORT_RULE}
            {...optional({
              errorText: tried && form.port !== '' && clusterPort(form.port) === undefined ? PORT_RULE : undefined,
            })}
          >
            <Input inputMode="numeric" value={form.port} onChange={({ detail }) => change({ port: detail.value })} />
          </FormField>
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2">Security</Header>}>
        <SpaceBetween size="m">
          <FormOptionField
            label="Transit encryption - optional"
            options={ENCRYPTION}
            fixed={CREATE_USE_DEFAULT}
            value={form.encryption}
            onChange={(encryption) => change({ encryption })}
          />
          <SecretField
            value={token}
            revealed={reveal}
            onChange={onToken}
            onReveal={onReveal}
            optional
            disabled={pending}
          />
        </SpaceBetween>
      </Container>
      <TagsField
        ref={tagsRef}
        rows={form.tags}
        errors={tried ? tags.errors : undefined}
        valueErrors={tried ? tags.valueErrors : undefined}
        onChange={(rows) => change({ tags: rows })}
      />
    </SpaceBetween>
  );
}
