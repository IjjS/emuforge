import SpaceBetween from '@cloudscape-design/components/space-between';

import { partOf, type GroupProps } from '../common/contract';
import { FixedField, TextField } from '../common/controls';
import { useFields } from '../common/fields-context';
import { OptionalSection } from '../common/form-fields';
import { SecretsFields } from '../common/group-fields';
import { HeldField, RoleField } from '../common/held-field';
import { S3Fields } from '../common/s3-fields';
import { clusterChoices } from './cluster-choices';
import { textGuidance } from './delivery';
import { DeliveryOptionFields, FieldSection } from './delivery-fields';
import { REDSHIFT_BACKUP_MODES } from './options';
import { COPY_TEXT_LIMITS, TABLE_LIMITS, USERNAME_LIMITS, type CopyCommandDraft, type RedshiftDraft } from './redshift';

function CopyCommandFields({ path, draft, onChange }: GroupProps<CopyCommandDraft>) {
  return (
    <>
      <TextField
        path={`${path}.DataTableName`}
        label="Table"
        constraint={textGuidance(TABLE_LIMITS)}
        value={draft.DataTableName}
        onChange={(DataTableName) => onChange((latest) => ({ ...latest, DataTableName }))}
      />
      <TextField
        path={`${path}.DataTableColumns`}
        label="Columns - optional"
        description="The table's columns in the order of the data, separated by commas."
        constraint={textGuidance(COPY_TEXT_LIMITS)}
        value={draft.DataTableColumns}
        onChange={(DataTableColumns) => onChange((latest) => ({ ...latest, DataTableColumns }))}
      />
      <TextField
        path={`${path}.CopyOptions`}
        label="COPY options - optional"
        description="Added to the COPY command as entered, as in json 'auto'."
        constraint={textGuidance(COPY_TEXT_LIMITS)}
        value={draft.CopyOptions}
        onChange={(CopyOptions) => onChange((latest) => ({ ...latest, CopyOptions }))}
      />
    </>
  );
}

function BackupFields({ path, start, draft, onChange }: GroupProps<RedshiftDraft>) {
  const enabled = start.S3BackupMode === 'Enabled';
  return (
    <FieldSection header="S3 backup" description="A copy of the source records, apart from the staging location.">
      <FixedField
        path={`${path}.S3BackupMode`}
        label="S3 backup"
        constraint="Once enabled, S3 backup cannot be turned off here."
        options={enabled ? REDSHIFT_BACKUP_MODES.filter(({ value }) => value === 'Enabled') : REDSHIFT_BACKUP_MODES}
        start={start.S3BackupMode}
        value={draft.S3BackupMode}
        onChange={(S3BackupMode) => onChange((latest) => ({ ...latest, S3BackupMode }))}
      />
      {draft.S3BackupMode === 'Enabled' && (
        <S3Fields
          path={`${path}.S3BackupConfiguration`}
          title="S3 backup location"
          start={start.S3BackupConfiguration}
          draft={draft.S3BackupConfiguration}
          onChange={partOf(onChange, 'S3BackupConfiguration')}
        />
      )}
    </FieldSection>
  );
}

/** A Redshift destination, for a create and an edit alike. */
export function RedshiftFields({ path, start, draft, onChange }: GroupProps<RedshiftDraft>) {
  const { connection } = useFields();
  const secrets = `${path}.SecretsManagerConfiguration`;
  return (
    <SpaceBetween size="l">
      <SpaceBetween size="m">
        <HeldField
          path={`${path}.ClusterJDBCURL`}
          label="Cluster"
          things="clusters"
          description="Sends the cluster's JDBC URL, made of the address, port and database the emulator returned."
          source={clusterChoices(connection.engineOrigin, start.ClusterJDBCURL)}
          start={start.cluster}
          value={draft.cluster}
          onChange={(cluster, item) => onChange((latest) => ({ ...latest, cluster, ClusterJDBCURL: item?.jdbcUrl }))}
        />
        <RoleField
          path={`${path}.RoleARN`}
          start={start.RoleARN}
          value={draft.RoleARN}
          onChange={(RoleARN) => onChange((latest) => ({ ...latest, RoleARN }))}
        />
        <TextField
          path={`${path}.Username`}
          label="Username - optional"
          description="No password is asked for, since a stream never returns one. Name a secret to use one."
          constraint={textGuidance(USERNAME_LIMITS)}
          value={draft.Username}
          onChange={(Username) => onChange((latest) => ({ ...latest, Username }))}
        />
        <OptionalSection
          header="Secrets Manager - optional"
          paths={[secrets]}
          defaultExpanded={start.SecretsManagerConfiguration.Enabled !== undefined}
        >
          <SecretsFields
            path={secrets}
            start={start.SecretsManagerConfiguration}
            draft={draft.SecretsManagerConfiguration}
            onChange={partOf(onChange, 'SecretsManagerConfiguration')}
          />
        </OptionalSection>
      </SpaceBetween>
      <FieldSection header="COPY command" description="How the records are loaded into the table.">
        <CopyCommandFields
          path={`${path}.CopyCommand`}
          start={start.CopyCommand}
          draft={draft.CopyCommand}
          onChange={partOf(onChange, 'CopyCommand')}
        />
      </FieldSection>
      <FieldSection
        header="Staging S3 location"
        description="Records are written here first, and the COPY command loads them from here."
      >
        <S3Fields
          path={`${path}.S3Configuration`}
          title="Staging S3 location"
          start={start.S3Configuration}
          draft={draft.S3Configuration}
          onChange={partOf(onChange, 'S3Configuration')}
        />
      </FieldSection>
      <BackupFields path={path} start={start} draft={draft} onChange={onChange} />
      <DeliveryOptionFields
        path={path}
        start={start}
        draft={draft}
        onChange={(update) => onChange((latest) => ({ ...latest, ...update(latest) }))}
      />
    </SpaceBetween>
  );
}
