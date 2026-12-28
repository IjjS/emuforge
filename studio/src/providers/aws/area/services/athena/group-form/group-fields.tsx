import Box from '@cloudscape-design/components/box';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState, type ReactNode } from 'react';

import { optional } from '../../../components/choice-select';
import { NameText } from '../../../components/name-text';
import { TagsField } from '../../../components/tags-field';
import {
  AccessGrantsFields,
  EngineVersionField,
  ExecutionRoleField,
  IdentityCenterFields,
  SavedIdentityCenter,
} from '../advanced/access-fields';
import type { AdvancedDraft } from '../advanced/advanced';
import { EngineFields } from '../advanced/engine-fields';
import { MonitoringFields } from '../advanced/monitoring-fields';
import { Section } from '../groups/settings';
import { Pairs } from '../groups/values';
import { FixedField } from '../results/controls';
import type { WorkGroupDetail } from '../shared/work-groups';
import { DESCRIPTION_RULE, groupDraft, isChanged, NAME_RULE, STATES, type GroupDraft, type GroupErrors } from './draft';
import { EncryptionFields, OutputFields } from './output-fields';
import { ContentFields, ManagedFields, QueryControlFields, TextField } from './setting-fields';

const TAG_GUIDANCE = 'Use 1 to 128 characters for a key, each key once, and up to 256 for a value.';

interface OptionalSectionProps {
  title: string;
  /** What can be set here, readable while the section is closed. */
  contents: string;
  /** What the group holds of this section, on an edit. */
  saved: readonly unknown[];
  /** A setting here would be sent, or has an entry that cannot be. */
  changed: boolean;
  children: ReactNode;
}

/**
 * Settings a group can go without. It opens with what the group holds, and cannot be closed over a change, so nothing is
 * sent unseen.
 */
function OptionalSection({ title, contents, saved, changed, children }: OptionalSectionProps) {
  const [open, setOpen] = useState(changed || saved.some((setting) => setting !== undefined));
  if (changed && !open) setOpen(true);
  return (
    <ExpandableSection
      variant="container"
      headerText={title}
      headerDescription={changed ? `Has changes and stays open. ${contents}` : contents}
      headingTagOverride="h2"
      expanded={open}
      onChange={({ detail }) => setOpen(changed || detail.expanded)}
    >
      {children}
    </ExpandableSection>
  );
}

function Subsection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title}>
      <SpaceBetween size="s">
        <Box variant="h3">{title}</Box>
        {children}
      </SpaceBetween>
    </div>
  );
}

interface GroupFieldsProps {
  /** The group as read, on an edit. */
  saved?: WorkGroupDetail;
  draft: GroupDraft;
  onChange: (draft: GroupDraft) => void;
  /** What to show beside the fields. */
  errors: GroupErrors | undefined;
}

function DetailFields({ saved, draft, onChange, errors }: GroupFieldsProps) {
  const change = (part: Partial<GroupDraft>) => onChange({ ...draft, ...part });
  return (
    <Section title="Details">
      {saved === undefined ? (
        <FormField label="Name" constraintText={NAME_RULE} {...optional({ errorText: errors?.name })}>
          <Input
            value={draft.name}
            autoComplete={false}
            spellcheck={false}
            onChange={({ detail }) => change({ name: detail.value })}
          />
        </FormField>
      ) : (
        <Pairs items={[{ label: 'Name', value: <NameText name={saved.Name} /> }]} />
      )}
      <TextField
        label="Description - optional"
        constraint={DESCRIPTION_RULE}
        rows={4}
        error={errors?.description}
        start={saved?.Description ?? ''}
        value={draft.description}
        onChange={(description) => change({ description })}
      />
      {saved !== undefined && (
        <FixedField label="State" options={STATES} value={draft.state} onChange={(state) => change({ state })} />
      )}
    </Section>
  );
}

/** Every setting of a group, in the order its detail page shows them. */
export function GroupFields({ saved, draft, onChange, errors }: GroupFieldsProps) {
  const configuration = saved?.Configuration;
  const { settings, advanced } = draft;
  const start = groupDraft(saved);
  /** Whether these settings alone make a change, judged as the whole draft is for "Save changes" and "Cancel". */
  const differs = (part: Partial<GroupDraft>) => isChanged({ ...start, ...part }, saved);
  const change = (part: Partial<GroupDraft>) => onChange({ ...draft, ...part });
  const changeAdvanced = (part: Partial<AdvancedDraft>) => change({ advanced: { ...advanced, ...part } });
  const result = {
    saved: configuration?.ResultConfiguration,
    draft: draft.result,
    errors: errors?.result ?? {},
    onChange: (next: typeof draft.result) => change({ result: next }),
  };
  const own = {
    saved: configuration,
    draft: settings,
    errors: errors?.settings ?? {},
    onChange: (next: typeof settings) => change({ settings: next }),
  };
  return (
    <SpaceBetween size="l">
      <DetailFields {...optional({ saved })} draft={draft} onChange={onChange} errors={errors} />
      {saved === undefined && (
        <TagsField
          numberRemoveButtons
          rows={draft.tags}
          onChange={(tags) => change({ tags })}
          errors={errors?.tags?.errors}
          valueErrors={errors?.tags?.valueErrors}
          guidance={TAG_GUIDANCE}
        />
      )}
      <Section title="Query results">
        <OutputFields {...result} />
      </Section>
      <OptionalSection
        title="Result encryption"
        contents="Encryption mode and KMS key"
        saved={[configuration?.ResultConfiguration?.EncryptionConfiguration]}
        changed={differs({ result: { ...start.result, mode: draft.result.mode, key: draft.result.key } })}
      >
        <EncryptionFields {...result} />
      </OptionalSection>
      <OptionalSection
        title="Managed storage"
        contents="Managed query results and their key"
        saved={[configuration?.ManagedQueryResultsConfiguration]}
        changed={differs({ settings: { ...start.settings, managed: settings.managed } })}
      >
        <ManagedFields
          saved={configuration?.ManagedQueryResultsConfiguration}
          draft={settings.managed}
          onChange={(managed) => change({ settings: { ...settings, managed } })}
        />
      </OptionalSection>
      <OptionalSection
        title="Query controls"
        contents="Scan limit, enforcement, metrics, requester pays and minimum encryption"
        saved={[
          configuration?.BytesScannedCutoffPerQuery,
          configuration?.EnforceWorkGroupConfiguration,
          configuration?.PublishCloudWatchMetricsEnabled,
          configuration?.RequesterPaysEnabled,
          configuration?.EnableMinimumEncryptionConfiguration,
        ]}
        changed={differs({
          settings: { ...start.settings, cutoff: settings.cutoff, switches: settings.switches },
        })}
      >
        <QueryControlFields {...own} />
      </OptionalSection>
      <OptionalSection
        title="Engine and access"
        contents="Engine version, execution role, customer content key and additional configuration"
        saved={[
          configuration?.EngineVersion,
          configuration?.ExecutionRole,
          configuration?.CustomerContentEncryptionConfiguration,
          configuration?.AdditionalConfiguration,
        ]}
        changed={differs({
          settings: { ...start.settings, contentKey: settings.contentKey, additional: settings.additional },
          advanced: { ...start.advanced, engineVersion: advanced.engineVersion, role: advanced.role },
        })}
      >
        <SpaceBetween size="l">
          <EngineVersionField
            saved={configuration?.EngineVersion}
            value={advanced.engineVersion}
            onChange={(engineVersion) => changeAdvanced({ engineVersion })}
          />
          <ExecutionRoleField
            saved={configuration?.ExecutionRole}
            value={advanced.role}
            onChange={(role) => changeAdvanced({ role })}
          />
          <ContentFields {...own} />
        </SpaceBetween>
      </OptionalSection>
      <OptionalSection
        title="Engine configuration"
        contents="DPU sizes, Spark properties and classifications"
        saved={[configuration?.EngineConfiguration]}
        changed={differs({ advanced: { ...start.advanced, engine: advanced.engine } })}
      >
        <EngineFields
          saved={configuration?.EngineConfiguration}
          draft={advanced.engine}
          errors={errors?.advanced.engine ?? {}}
          onChange={(engine) => changeAdvanced({ engine })}
        />
      </OptionalSection>
      <OptionalSection
        title="Monitoring"
        contents="CloudWatch logs, managed logs and S3 logs"
        saved={[configuration?.MonitoringConfiguration]}
        changed={differs({ advanced: { ...start.advanced, monitoring: advanced.monitoring } })}
      >
        <MonitoringFields
          saved={configuration?.MonitoringConfiguration}
          draft={advanced.monitoring}
          errors={errors?.advanced.monitoring ?? {}}
          onChange={(monitoring) => changeAdvanced({ monitoring })}
        />
      </OptionalSection>
      <OptionalSection
        title="Identity and access grants"
        contents="Identity Center and S3 access grants"
        saved={[configuration?.IdentityCenterConfiguration, configuration?.QueryResultsS3AccessGrantsConfiguration]}
        changed={differs({
          advanced: { ...start.advanced, identity: advanced.identity, grants: advanced.grants },
        })}
      >
        <SpaceBetween size="l">
          {saved === undefined ? (
            <Subsection title="Identity Center">
              <Box color="text-body-secondary">These cannot be changed once the work group is created.</Box>
              <IdentityCenterFields draft={advanced.identity} onChange={(identity) => changeAdvanced({ identity })} />
            </Subsection>
          ) : (
            <SpaceBetween size="xs">
              <SavedIdentityCenter saved={configuration?.IdentityCenterConfiguration} />
              <Box color="text-body-secondary">Only a new work group can set Identity Center.</Box>
            </SpaceBetween>
          )}
          <Subsection title="S3 access grants">
            <AccessGrantsFields
              saved={configuration?.QueryResultsS3AccessGrantsConfiguration}
              draft={advanced.grants}
              errors={errors?.advanced.grants ?? {}}
              onChange={(grants) => changeAdvanced({ grants })}
            />
          </Subsection>
        </SpaceBetween>
      </OptionalSection>
    </SpaceBetween>
  );
}
