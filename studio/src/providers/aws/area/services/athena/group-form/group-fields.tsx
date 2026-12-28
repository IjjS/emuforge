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
import { same } from '../advanced/collections';
import { EngineFields } from '../advanced/engine-fields';
import { MonitoringFields } from '../advanced/monitoring-fields';
import { Section } from '../groups/settings';
import { Pairs } from '../groups/values';
import { FixedField } from '../results/controls';
import { ResultFields } from '../results/result-fields';
import type { WorkGroupDetail } from '../shared/work-groups';
import { DESCRIPTION_RULE, groupDraft, NAME_RULE, STATES, type GroupDraft, type GroupErrors } from './draft';
import { ContentFields, ManagedFields, QueryControlFields, TextField } from './setting-fields';

const TAG_GUIDANCE = 'Use 1 to 128 characters for a key, each key once, and up to 256 for a value.';

interface OptionalSectionProps {
  title: string;
  /** The group holds settings of this section. */
  saved: boolean;
  /** A setting here differs from what the form opened with, as every one with an error does. */
  changed: boolean;
  children: ReactNode;
}

/** Settings most groups go without. The section cannot be closed over a change, so nothing is sent unseen. */
function OptionalSection({ title, saved, changed, children }: OptionalSectionProps) {
  const [open, setOpen] = useState(saved || changed);
  if (changed && !open) setOpen(true);
  return (
    <ExpandableSection
      variant="container"
      headerText={title}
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
  const { advanced: start } = groupDraft(saved);
  const change = (part: Partial<GroupDraft>) => onChange({ ...draft, ...part });
  const changeAdvanced = (part: Partial<AdvancedDraft>) => change({ advanced: { ...advanced, ...part } });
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
        <Subsection title="Result location">
          <ResultFields
            saved={configuration?.ResultConfiguration}
            draft={draft.result}
            errors={errors?.result ?? {}}
            onChange={(result) => change({ result })}
          />
        </Subsection>
        <Subsection title="Managed storage">
          <ManagedFields
            saved={configuration?.ManagedQueryResultsConfiguration}
            draft={settings.managed}
            onChange={(managed) => change({ settings: { ...settings, managed } })}
          />
        </Subsection>
      </Section>
      <Section title="Query controls">
        <QueryControlFields {...own} />
      </Section>
      <Section title="Engine and access">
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
      </Section>
      <OptionalSection
        title="Engine configuration"
        saved={configuration?.EngineConfiguration !== undefined}
        changed={!same(advanced.engine, start.engine)}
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
        saved={configuration?.MonitoringConfiguration !== undefined}
        changed={!same(advanced.monitoring, start.monitoring)}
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
        saved={
          configuration?.IdentityCenterConfiguration !== undefined ||
          configuration?.QueryResultsS3AccessGrantsConfiguration !== undefined
        }
        changed={!same([advanced.identity, advanced.grants], [start.identity, start.grants])}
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
              <Box color="text-body-secondary">Set when the work group was created. It cannot be changed.</Box>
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
