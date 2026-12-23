import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Toggle from '@cloudscape-design/components/toggle';

import type { AreaConnection } from '../../../components/emulator-line';
import { appSyncRoleChoices } from './choices';
import { FixedField, TextField, type FieldState } from './controls';
import { optionalText, type AppSyncDraft } from './draft';
import { HeldChoice } from './held-choice';
import {
  DATA_SOURCE_METRICS,
  EXCLUDE_VERBOSE,
  INTROSPECTION,
  LOG_LEVELS,
  notSetOption,
  OMIT_EMPTY_SETTINGS,
  OPERATION_METRICS,
  RESOLVER_METRICS,
  XRAY,
} from './options';
import { DEPTH, RESOLVERS } from './validation';

interface SettingsProps {
  create: boolean;
  state: FieldState;
  connection: AreaConnection;
  value: AppSyncDraft;
  initial: AppSyncDraft;
  onChange: (changes: Partial<AppSyncDraft>) => void;
}

const booleanOption = (value: boolean | undefined) => (value === undefined ? undefined : value ? 'true' : 'false');
const booleanValue = (option: 'true' | 'false' | undefined) => (option === undefined ? undefined : option === 'true');

export function SettingsFields({ create, state, connection, value, initial, onChange }: SettingsProps) {
  const { logConfig, enhancedMetricsConfig } = value;
  const roles = appSyncRoleChoices(connection.engineOrigin);
  return (
    <>
      <Container
        header={
          <Header
            variant="h2"
            description={
              create
                ? OMIT_EMPTY_SETTINGS
                : 'The update omits cleared settings, removing the execution role or restoring the defaults for tracing, introspection, and limits.'
            }
          >
            Execution and query settings
          </Header>
        }
      >
        <SpaceBetween size="m">
          <HeldChoice
            label="Merged API execution role"
            things="roles"
            connection={connection}
            source={roles}
            selectRef={state.bind('mergedApiExecutionRoleArn')}
            disabled={state.disabled}
            pending={state.pending}
            value={value.mergedApiExecutionRoleArn}
            starting={initial.mergedApiExecutionRoleArn}
            onChange={(mergedApiExecutionRoleArn) => onChange({ mergedApiExecutionRoleArn })}
            description="Choose the role ARN to store on the API."
            optionalValue
          />
          <ColumnLayout columns={2}>
            <FixedField
              path="xrayEnabled"
              label="X-Ray tracing"
              state={state}
              value={booleanOption(value.xrayEnabled)}
              onChange={(option) => onChange({ xrayEnabled: booleanValue(option) })}
              options={XRAY}
              defaultValue="false"
              optionalValue
            />
            <FixedField
              path="introspectionConfig"
              label="Introspection"
              state={state}
              value={value.introspectionConfig}
              onChange={(introspectionConfig) => onChange({ introspectionConfig })}
              options={INTROSPECTION}
              defaultValue="ENABLED"
              optionalValue
            />
            <TextField
              path="queryDepthLimit"
              label="Query depth limit"
              state={state}
              value={value.queryDepthLimit}
              onChange={(text) => onChange({ queryDepthLimit: optionalText(text, undefined) })}
              placeholder={notSetOption('0').label}
              constraint={DEPTH}
              numeric
            />
            <TextField
              path="resolverCountLimit"
              label="Resolver count limit"
              state={state}
              value={value.resolverCountLimit}
              onChange={(text) => onChange({ resolverCountLimit: optionalText(text, undefined) })}
              placeholder={notSetOption('0').label}
              constraint={RESOLVERS}
              numeric
            />
          </ColumnLayout>
        </SpaceBetween>
      </Container>

      <Container
        header={
          <Header
            variant="h2"
            description={
              create
                ? OMIT_EMPTY_SETTINGS
                : 'The update omits cleared logging settings. Turning off logging removes its configuration, and clearing verbose content restores its default.'
            }
          >
            Logging
          </Header>
        }
      >
        <SpaceBetween size="m">
          <Toggle
            checked={logConfig !== undefined}
            disabled={state.disabled}
            readOnly={state.pending}
            onChange={({ detail }) => onChange({ logConfig: detail.checked ? {} : undefined })}
          >
            Configure logging
          </Toggle>
          {logConfig !== undefined && (
            <>
              <FixedField
                path="fieldLogLevel"
                label="Field log level"
                state={state}
                value={logConfig.fieldLogLevel}
                onChange={(fieldLogLevel) => onChange({ logConfig: { ...logConfig, fieldLogLevel } })}
                options={LOG_LEVELS}
              />
              <HeldChoice
                label="CloudWatch Logs role"
                things="roles"
                connection={connection}
                source={roles}
                selectRef={state.bind('cloudWatchLogsRoleArn')}
                disabled={state.disabled}
                pending={state.pending}
                error={state.errors.cloudWatchLogsRoleArn}
                value={logConfig.cloudWatchLogsRoleArn}
                starting={initial.logConfig?.cloudWatchLogsRoleArn}
                onChange={(cloudWatchLogsRoleArn) => onChange({ logConfig: { ...logConfig, cloudWatchLogsRoleArn } })}
              />
              <FixedField
                path="excludeVerboseContent"
                label="Exclude verbose content"
                state={state}
                value={booleanOption(logConfig.excludeVerboseContent)}
                onChange={(option) =>
                  onChange({ logConfig: { ...logConfig, excludeVerboseContent: booleanValue(option) } })
                }
                options={EXCLUDE_VERBOSE}
                defaultValue="false"
                optionalValue
              />
            </>
          )}
        </SpaceBetween>
      </Container>

      <Container header={<Header variant="h2">Enhanced metrics</Header>}>
        <SpaceBetween size="m">
          <Toggle
            checked={enhancedMetricsConfig !== undefined}
            disabled={state.disabled}
            readOnly={state.pending}
            onChange={({ detail }) => onChange({ enhancedMetricsConfig: detail.checked ? {} : undefined })}
          >
            Configure enhanced metrics
          </Toggle>
          {enhancedMetricsConfig !== undefined && (
            <ColumnLayout columns={2}>
              <FixedField
                path="resolverLevelMetricsBehavior"
                label="Resolver metrics"
                state={state}
                value={enhancedMetricsConfig.resolverLevelMetricsBehavior}
                onChange={(resolverLevelMetricsBehavior) =>
                  onChange({ enhancedMetricsConfig: { ...enhancedMetricsConfig, resolverLevelMetricsBehavior } })
                }
                options={RESOLVER_METRICS}
              />
              <FixedField
                path="dataSourceLevelMetricsBehavior"
                label="Data source metrics"
                state={state}
                value={enhancedMetricsConfig.dataSourceLevelMetricsBehavior}
                onChange={(dataSourceLevelMetricsBehavior) =>
                  onChange({ enhancedMetricsConfig: { ...enhancedMetricsConfig, dataSourceLevelMetricsBehavior } })
                }
                options={DATA_SOURCE_METRICS}
              />
              <FixedField
                path="operationLevelMetricsConfig"
                label="Operation metrics"
                state={state}
                value={enhancedMetricsConfig.operationLevelMetricsConfig}
                onChange={(operationLevelMetricsConfig) =>
                  onChange({ enhancedMetricsConfig: { ...enhancedMetricsConfig, operationLevelMetricsConfig } })
                }
                options={OPERATION_METRICS}
              />
            </ColumnLayout>
          )}
        </SpaceBetween>
      </Container>
    </>
  );
}
