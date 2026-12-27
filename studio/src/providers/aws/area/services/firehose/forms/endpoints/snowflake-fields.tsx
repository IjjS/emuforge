import SpaceBetween from '@cloudscape-design/components/space-between';

import { endpointServiceChoices } from '../../choices/common/sources';
import { partOf, type GroupProps } from '../common/contract';
import { BooleanField, FixedField, TextField } from '../common/controls';
import { useFields } from '../common/fields-context';
import { HeldField, RoleField } from '../common/held-field';
import { DeliveryFields } from './delivery-fields';
import { FieldGroup } from './parts';
import {
  ACCOUNT_URL_GUIDANCE,
  DATA_LOADING_OPTIONS,
  SNOWFLAKE_BACKUP,
  SNOWFLAKE_BUFFERING,
  SNOWFLAKE_NAME_GUIDANCE,
  type SnowflakeDraft,
} from './snowflake';
import { setterOf } from './texts';

export function SnowflakeFields({ path, start, draft, onChange }: GroupProps<SnowflakeDraft>) {
  const { connection } = useFields();
  const handleRole = partOf(onChange, 'SnowflakeRoleConfiguration');
  const textProps = (
    member: 'AccountUrl' | 'User' | 'Database' | 'Schema' | 'Table' | 'MetaDataColumnName' | 'ContentColumnName',
  ) => ({
    path: `${path}.${member}`,
    constraint: SNOWFLAKE_NAME_GUIDANCE,
    value: draft[member],
    onChange: setterOf(onChange, member),
  });
  return (
    <SpaceBetween size="l">
      <FieldGroup title="Snowflake account">
        <TextField {...textProps('AccountUrl')} label="Account URL" constraint={ACCOUNT_URL_GUIDANCE} />
        <TextField
          {...textProps('User')}
          label="User - optional"
          description="Studio sends no private key or passphrase. Name a secret under Secrets Manager instead."
        />
        <BooleanField
          path={`${path}.SnowflakeRoleConfiguration.Enabled`}
          label="Custom Snowflake role"
          on="Sends the Snowflake role entered here as in use."
          off="Sends the Snowflake role entered here as not in use."
          start={start.SnowflakeRoleConfiguration.Enabled}
          value={draft.SnowflakeRoleConfiguration.Enabled}
          onChange={setterOf(handleRole, 'Enabled')}
        />
        <TextField
          path={`${path}.SnowflakeRoleConfiguration.SnowflakeRole`}
          label="Snowflake role"
          constraint={`${SNOWFLAKE_NAME_GUIDANCE} Needed while the custom role is on.`}
          value={draft.SnowflakeRoleConfiguration.SnowflakeRole}
          onChange={setterOf(handleRole, 'SnowflakeRole')}
        />
        <RoleField
          path={`${path}.RoleARN`}
          label="Destination IAM role"
          start={start.RoleARN}
          value={draft.RoleARN}
          onChange={setterOf(onChange, 'RoleARN')}
        />
        {!start.stored && (
          <HeldField
            path={`${path}.SnowflakeVpcConfiguration.PrivateLinkVpceId`}
            label="Private link endpoint service"
            things="endpoint services"
            constraint="Set when the stream is created and not changed afterwards."
            source={endpointServiceChoices(connection.engineOrigin)}
            start={start.PrivateLinkVpceId}
            value={draft.PrivateLinkVpceId}
            optional
            onChange={setterOf(onChange, 'PrivateLinkVpceId')}
          />
        )}
      </FieldGroup>
      <FieldGroup title="Snowflake table">
        <TextField {...textProps('Database')} label="Database" />
        <TextField {...textProps('Schema')} label="Schema" />
        <TextField {...textProps('Table')} label="Table" />
        <FixedField
          path={`${path}.DataLoadingOption`}
          label="Data loading"
          options={DATA_LOADING_OPTIONS}
          start={start.DataLoadingOption}
          value={draft.DataLoadingOption}
          onChange={setterOf(onChange, 'DataLoadingOption')}
        />
        <TextField {...textProps('ContentColumnName')} label="Content column - optional" />
        <TextField {...textProps('MetaDataColumnName')} label="Metadata column - optional" />
      </FieldGroup>
      <DeliveryFields
        path={path}
        destination="Snowflake"
        start={start.delivery}
        draft={draft.delivery}
        onChange={partOf(onChange, 'delivery')}
        modes={SNOWFLAKE_BACKUP}
        buffering={SNOWFLAKE_BUFFERING}
      />
    </SpaceBetween>
  );
}
