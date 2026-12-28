import type { CacheBehavior, DefaultCacheBehavior } from '@aws-sdk/client-cloudfront';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState, type ReactNode } from 'react';

import { NOT_IN_LIST } from '../../../../components/choice-select';
import type { AreaConnection } from '../../../../components/emulator-line';
import { identityOption } from '../../../../components/name-identity';
import {
  cachePolicyChoices,
  encryptionChoices,
  originRequestPolicyChoices,
  realtimeLogChoices,
  responseHeadersPolicyChoices,
} from '../../choices/sources';
import { FixedField, TextField } from '../origins/fields';
import { withField } from '../origins/origins-draft';
import { preserveStartingEmpty } from '../settings/settings-draft';
import { AssociationsEditor } from './associations-editor';
import {
  addPathBehavior,
  MAX_PATH_BEHAVIORS,
  movePathBehavior,
  REPLACE_TARGET,
  TARGET_PARENT,
  targetStatus,
  type BehaviorDraft,
  type BehaviorTargets,
  type PathBehaviorsDraft,
} from './behavior-draft';
import { BooleanField, HeldBehaviorField } from './behavior-fields';
import { settings } from './fixed-options';
import { ForwardingEditor, MethodsEditor } from './forwarding-editor';
import { useStoredChoice } from './stored-choice';
import { TrustEditor } from './trust-editor';
import type { BehaviorErrors, PathBehaviorsErrors } from './validation';

const PROTOCOLS = settings(['allow-all', 'https-only', 'redirect-to-https'] as const, 'as the viewer protocol policy');

const RESOURCE_FIELDS = [
  { field: 'OriginRequestPolicyId', label: 'Origin request policy', source: originRequestPolicyChoices },
  { field: 'ResponseHeadersPolicyId', label: 'Response headers policy', source: responseHeadersPolicyChoices },
  { field: 'FieldLevelEncryptionId', label: 'Field-level encryption config', source: encryptionChoices },
  { field: 'RealtimeLogConfigArn', label: 'Realtime log config', source: realtimeLogChoices },
] as const;

interface BehaviorEditorProps<T extends DefaultCacheBehavior> {
  draft: BehaviorDraft<T>;
  targets: BehaviorTargets;
  connection: AreaConnection;
  errors?: BehaviorErrors | undefined;
  onChange: (draft: BehaviorDraft<T>) => void;
}

function BehaviorFields<T extends DefaultCacheBehavior>({
  draft,
  targets,
  connection,
  errors = {},
  onChange,
  children,
}: BehaviorEditorProps<T> & { children?: ReactNode }) {
  const { behavior } = draft;
  const id = behavior.TargetOriginId;
  const status = targetStatus(draft, targets);
  const locked = targets.options.length === 0;
  const targetError = status === 'renamed' || status === 'removed' ? REPLACE_TARGET : errors.TargetOriginId;
  const description = status === 'removed' ? 'No longer a target of this distribution' : NOT_IN_LIST;
  // Keep the draft ID so a cleared selection can return with its original option.
  const target =
    id === undefined || status === 'renamed'
      ? undefined
      : (targets.options.find(({ value }) => value === id) ?? { value: id, label: id, description });

  const cachePolicies = cachePolicyChoices(connection.engineOrigin);
  const storedPolicyId = draft.starting?.CachePolicyId;
  const storedPolicy = useStoredChoice(
    cachePolicies,
    storedPolicyId && storedPolicyId === behavior.CachePolicyId ? storedPolicyId : undefined,
  );

  function change<K extends keyof DefaultCacheBehavior>(field: K, value: DefaultCacheBehavior[K]) {
    onChange({ ...draft, behavior: withField<DefaultCacheBehavior, K>(behavior, field, value) as T });
  }

  return (
    <SpaceBetween size="l">
      {children}
      <ColumnLayout columns={2}>
        <FormField
          label="Target origin or origin group"
          errorText={targetError}
          constraintText={locked ? `Choose ${TARGET_PARENT} first.` : undefined}
        >
          <Select
            options={targets.options.map(identityOption)}
            selectedOption={target === undefined ? null : identityOption(target)}
            placeholder={locked ? `Choose ${TARGET_PARENT} first` : 'Choose a target'}
            triggerVariant="option"
            disabled={locked}
            invalid={Boolean(targetError)}
            onChange={({ detail }) => change('TargetOriginId', detail.selectedOption.value)}
          />
        </FormField>
        <FixedField
          label="Viewer protocol policy"
          options={PROTOCOLS}
          value={behavior.ViewerProtocolPolicy}
          error={errors.ViewerProtocolPolicy}
          onChange={(value) => change('ViewerProtocolPolicy', value)}
        />
      </ColumnLayout>

      <MethodsEditor methods={behavior.AllowedMethods} onChange={(value) => change('AllowedMethods', value)} />
      <ColumnLayout columns={3}>
        <BooleanField
          label="Compress"
          setting="for compression"
          value={behavior.Compress}
          error={errors.Compress}
          onChange={(value) => change('Compress', value)}
        />
        <BooleanField
          label="Smooth streaming"
          setting="for smooth streaming"
          value={behavior.SmoothStreaming}
          error={errors.SmoothStreaming}
          onChange={(value) => change('SmoothStreaming', value)}
        />
        <BooleanField
          label="gRPC"
          setting="for gRPC"
          value={behavior.GrpcConfig?.Enabled}
          error={undefined}
          onChange={(value) =>
            change('GrpcConfig', value === undefined ? undefined : { ...behavior.GrpcConfig, Enabled: value })
          }
        />
      </ColumnLayout>

      <ColumnLayout columns={2}>
        {RESOURCE_FIELDS.map(({ field, label, source }) => (
          <HeldBehaviorField
            key={field}
            label={label}
            connection={connection}
            source={source(connection.engineOrigin)}
            value={field === 'FieldLevelEncryptionId' && behavior[field] === '' ? undefined : behavior[field]}
            error={errors[field]}
            optional
            onChange={(value) =>
              change(
                field,
                field === 'FieldLevelEncryptionId' ? preserveStartingEmpty(value, draft.starting?.[field]) : value,
              )
            }
          />
        ))}
      </ColumnLayout>
      {/* A cache policy excludes forwarded values and TTLs, so its error stands beside them. */}
      <ColumnLayout columns={2}>
        <HeldBehaviorField
          label="Cache policy"
          connection={connection}
          source={cachePolicies}
          value={behavior.CachePolicyId}
          stored={storedPolicy}
          error={errors.CachePolicyId}
          optional
          onChange={(value) => change('CachePolicyId', value)}
        />
      </ColumnLayout>
      <ForwardingEditor draft={draft} errors={errors} onChange={onChange} />
      <TrustEditor draft={draft} connection={connection} errors={errors} onChange={onChange} />
      <AssociationsEditor draft={draft} connection={connection} errors={errors} onChange={onChange} />
    </SpaceBetween>
  );
}

export function DefaultBehaviorEditor(props: BehaviorEditorProps<DefaultCacheBehavior>) {
  return (
    <Container header={<Header variant="h2">Default behavior</Header>}>
      <BehaviorFields {...props} />
    </Container>
  );
}

function PathBehaviorRow({
  draft,
  index,
  actions,
  ...props
}: BehaviorEditorProps<CacheBehavior> & { index: number; actions: ReactNode }) {
  const [expanded, setExpanded] = useState(draft.starting === undefined);
  const { behavior } = draft;
  const status = targetStatus(draft, props.targets);
  const invalid = status === 'renamed' || status === 'removed' || props.errors !== undefined;
  // Keep a validation reveal open after the error clears so the focused field stays available.
  if (invalid && !expanded) setExpanded(true);

  return (
    <ExpandableSection
      headerText={`Path behavior ${index + 1}`}
      {...(behavior.PathPattern ? { headerDescription: behavior.PathPattern } : {})}
      variant="container"
      expanded={expanded}
      onChange={({ detail }) => {
        if (!invalid) setExpanded(detail.expanded);
      }}
    >
      <SpaceBetween size="m">
        {actions}
        <BehaviorFields {...props} draft={draft}>
          <TextField
            label="Path pattern"
            value={behavior.PathPattern}
            error={props.errors?.PathPattern}
            onChange={(value) => props.onChange({ ...draft, behavior: withField(behavior, 'PathPattern', value) })}
          />
        </BehaviorFields>
      </SpaceBetween>
    </ExpandableSection>
  );
}

export function PathBehaviorsEditor({
  draft,
  targets,
  connection,
  errors,
  onChange,
}: {
  draft: PathBehaviorsDraft;
  targets: BehaviorTargets;
  connection: AreaConnection;
  errors?: PathBehaviorsErrors | undefined;
  onChange: (draft: PathBehaviorsDraft) => void;
}) {
  const { rows } = draft;
  return (
    <Container header={<Header variant="h2">Path behaviors</Header>}>
      <SpaceBetween size="m">
        {rows.map((row, index) => (
          <PathBehaviorRow
            key={row.key}
            draft={row}
            index={index}
            targets={targets}
            connection={connection}
            errors={errors?.rows[row.key]}
            onChange={(value) =>
              onChange({ ...draft, rows: rows.map((each) => (each.key === row.key ? value : each)) })
            }
            actions={
              <SpaceBetween size="xs" direction="horizontal">
                <Button
                  formAction="none"
                  ariaLabel={`Move behavior ${index + 1} up`}
                  disabled={index === 0}
                  onClick={() => onChange(movePathBehavior(draft, index, -1))}
                >
                  Move up
                </Button>
                <Button
                  formAction="none"
                  ariaLabel={`Move behavior ${index + 1} down`}
                  disabled={index === rows.length - 1}
                  onClick={() => onChange(movePathBehavior(draft, index, 1))}
                >
                  Move down
                </Button>
                <Button
                  formAction="none"
                  ariaLabel={`Remove behavior ${index + 1}`}
                  onClick={() => onChange({ ...draft, rows: rows.filter(({ key }) => key !== row.key) })}
                >
                  Remove
                </Button>
              </SpaceBetween>
            }
          />
        ))}
        <FormField constraintText="Up to 74 path behaviors." errorText={errors?.list}>
          <Button
            formAction="none"
            disabled={rows.length >= MAX_PATH_BEHAVIORS}
            onClick={() => onChange(addPathBehavior(draft))}
          >
            Add path behavior
          </Button>
        </FormField>
      </SpaceBetween>
    </Container>
  );
}
