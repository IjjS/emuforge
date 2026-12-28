import type { WorkGroupConfiguration } from '@aws-sdk/client-athena';
import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { ReactNode } from 'react';

import type { WorkGroupDetail } from '../shared/work-groups';
import { copyPair, numberPair, switchPair, textPair } from './pairs';
import { Concealed, ConcealedMap, Entries, Items, Pairs, Stated, Structure, TextValue } from './values';

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Container header={<Header variant="h2">{title}</Header>}>
      <SpaceBetween size="l">{children}</SpaceBetween>
    </Container>
  );
}

const literal = (value: string) => <TextValue kind="text" value={value} />;

function QueryResults({ configuration }: { configuration: WorkGroupConfiguration }) {
  return (
    <Section title="Query results">
      <Structure title="Result location" value={configuration.ResultConfiguration}>
        {(result) => (
          <Pairs
            items={[
              copyPair('Output location', result.OutputLocation),
              textPair('Expected bucket owner', result.ExpectedBucketOwner),
              textPair('Object ACL', result.AclConfiguration?.S3AclOption),
              textPair('Requested encryption', result.EncryptionConfiguration?.EncryptionOption),
              copyPair('Result encryption key', result.EncryptionConfiguration?.KmsKey),
            ]}
          />
        )}
      </Structure>
      <Structure title="Managed storage" value={configuration.ManagedQueryResultsConfiguration}>
        {(managed) => (
          <Pairs
            items={[
              switchPair('Managed query results', managed.Enabled),
              copyPair('Managed storage key', managed.EncryptionConfiguration?.KmsKey),
            ]}
          />
        )}
      </Structure>
    </Section>
  );
}

function QueryControls({ configuration }: { configuration: WorkGroupConfiguration }) {
  return (
    <Section title="Query controls">
      <Pairs
        items={[
          switchPair('Enforce work group settings', configuration.EnforceWorkGroupConfiguration),
          numberPair('Scan limit per query', configuration.BytesScannedCutoffPerQuery, 'bytes'),
          switchPair('Publish CloudWatch metrics', configuration.PublishCloudWatchMetricsEnabled),
          switchPair('Requester pays', configuration.RequesterPaysEnabled),
          switchPair('Enforce minimum encryption', configuration.EnableMinimumEncryptionConfiguration),
        ]}
      />
    </Section>
  );
}

function EngineAndAccess({ configuration }: { configuration: WorkGroupConfiguration }) {
  const additional = configuration.AdditionalConfiguration;
  return (
    <Section title="Engine and access">
      <Pairs
        items={[
          textPair('Selected engine version', configuration.EngineVersion?.SelectedEngineVersion),
          textPair('Effective engine version', configuration.EngineVersion?.EffectiveEngineVersion),
          copyPair('Execution role', configuration.ExecutionRole),
          copyPair('Customer content key', configuration.CustomerContentEncryptionConfiguration?.KmsKey),
        ]}
      />
      <Concealed title="Additional configuration" size={Boolean(additional)}>
        <TextValue kind="text" value={additional} />
      </Concealed>
    </Section>
  );
}

function EngineConfiguration({ configuration }: { configuration: WorkGroupConfiguration }) {
  return (
    <Section title="Engine configuration">
      <Stated value={configuration.EngineConfiguration}>
        {(engine) => (
          <SpaceBetween size="m">
            <Pairs
              items={[
                numberPair('Coordinator size', engine.CoordinatorDpuSize, 'DPU'),
                numberPair('Default executor size', engine.DefaultExecutorDpuSize, 'DPU'),
                numberPair('Maximum concurrent DPUs', engine.MaxConcurrentDpus),
              ]}
            />
            <ConcealedMap title="Additional engine settings" value={engine.AdditionalConfigs}>
              {literal}
            </ConcealedMap>
            <ConcealedMap title="Spark properties" value={engine.SparkProperties}>
              {literal}
            </ConcealedMap>
            <Concealed title="Classifications" size={engine.Classifications?.length}>
              <Items value={engine.Classifications}>
                {({ Name: name, Properties: properties }) => (
                  <SpaceBetween size="xs">
                    <TextValue kind="name" value={name} />
                    <Entries title={`Properties of ${name ?? 'a classification'}`} value={properties}>
                      {literal}
                    </Entries>
                  </SpaceBetween>
                )}
              </Items>
            </Concealed>
          </SpaceBetween>
        )}
      </Stated>
    </Section>
  );
}

function Monitoring({ configuration }: { configuration: WorkGroupConfiguration }) {
  return (
    <Section title="Monitoring">
      <Stated value={configuration.MonitoringConfiguration}>
        {(monitoring) => (
          <SpaceBetween size="l">
            <Structure title="CloudWatch logs" value={monitoring.CloudWatchLoggingConfiguration}>
              {(logs) => (
                <SpaceBetween size="m">
                  <Pairs
                    items={[
                      switchPair('Send to CloudWatch Logs', logs.Enabled),
                      copyPair('Log group', logs.LogGroup, 'name'),
                      textPair('Log stream prefix', logs.LogStreamNamePrefix, 'name'),
                    ]}
                  />
                  <ConcealedMap title="Log types" value={logs.LogTypes}>
                    {(types) => <Items value={types}>{literal}</Items>}
                  </ConcealedMap>
                </SpaceBetween>
              )}
            </Structure>
            <Structure title="Managed logs" value={monitoring.ManagedLoggingConfiguration}>
              {(logs) => (
                <Pairs
                  items={[switchPair('Keep managed logs', logs.Enabled), copyPair('Managed logs key', logs.KmsKey)]}
                />
              )}
            </Structure>
            <Structure title="S3 logs" value={monitoring.S3LoggingConfiguration}>
              {(logs) => (
                <Pairs
                  items={[
                    switchPair('Send to S3', logs.Enabled),
                    copyPair('Log location', logs.LogLocation),
                    copyPair('S3 logs key', logs.KmsKey),
                  ]}
                />
              )}
            </Structure>
          </SpaceBetween>
        )}
      </Stated>
    </Section>
  );
}

function Identity({ group, configuration }: { group: WorkGroupDetail; configuration: WorkGroupConfiguration }) {
  return (
    <Section title="Identity and access grants">
      <Structure title="Identity Center" value={configuration.IdentityCenterConfiguration}>
        {(center) => (
          <Pairs
            items={[
              switchPair('Use Identity Center', center.EnableIdentityCenter),
              copyPair('Identity Center instance', center.IdentityCenterInstanceArn),
            ]}
          />
        )}
      </Structure>
      <Pairs items={[copyPair('Identity Center application', group.IdentityCenterApplicationArn)]} />
      <Structure title="S3 access grants" value={configuration.QueryResultsS3AccessGrantsConfiguration}>
        {(grants) => (
          <Pairs
            items={[
              switchPair('Use S3 access grants', grants.EnableS3AccessGrants),
              textPair('Authentication type', grants.AuthenticationType),
              switchPair('Create user-level prefix', grants.CreateUserLevelPrefix),
            ]}
          />
        )}
      </Structure>
    </Section>
  );
}

/** Every setting the emulator returned of a group, in the order the forms ask for them. */
export function WorkGroupSettings({ group }: { group: WorkGroupDetail }) {
  const { Configuration: configuration } = group;
  if (configuration === undefined) {
    return (
      <Section title="Configuration">
        <Box color="text-body-secondary">The emulator returned no configuration.</Box>
        <Pairs items={[copyPair('Identity Center application', group.IdentityCenterApplicationArn)]} />
      </Section>
    );
  }
  return (
    <SpaceBetween size="l">
      <QueryResults configuration={configuration} />
      <QueryControls configuration={configuration} />
      <EngineAndAccess configuration={configuration} />
      <EngineConfiguration configuration={configuration} />
      <Monitoring configuration={configuration} />
      <Identity group={group} configuration={configuration} />
    </SpaceBetween>
  );
}
