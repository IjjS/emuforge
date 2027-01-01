import type {
  EngineVersion,
  IdentityCenterConfiguration,
  QueryResultsS3AccessGrantsConfiguration,
} from '@aws-sdk/client-athena';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { copyPair, switchPair, textPair } from '../groups/pairs';
import { Pairs, Structure } from '../groups/values';
import { FixedField } from '../results/controls';
import { HeldField } from '../results/held-field';
import { NOT_SET, unsetFor } from '../results/settings';
import { useAthenaPage } from '../shared/visit';
import { AUTHENTICATION_TYPES, type GrantsDraft, type GrantsErrors, type IdentityDraft } from './access';
import { engineChoices, executionRoleChoices, instanceChoices } from './choices';
import { SwitchField } from './controls';
import { isEngineVersion, isInstance, isRole } from './requests';
import { unsetWithout } from './unset';

interface ReferenceProps<Saved> {
  /** The setting as read, on an edit. A saved one can be replaced and not cleared. */
  saved?: Saved | undefined;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}

/** The engine to select. The effective version is the emulator's answer to it, shown and never sent. */
export function EngineVersionField({ saved, value, onChange }: ReferenceProps<EngineVersion>) {
  const { visit } = useAthenaPage();
  const selected = saved?.SelectedEngineVersion;
  return (
    <SpaceBetween size="s">
      <HeldField
        label="Engine version"
        things="engine versions"
        source={engineChoices(visit.endpoint)}
        saved={selected}
        value={value}
        matches={isEngineVersion}
        unset={unsetWithout(selected)}
        onChange={onChange}
      />
      {saved !== undefined && (
        <Pairs items={[textPair('Saved effective engine version', saved.EffectiveEngineVersion)]} />
      )}
    </SpaceBetween>
  );
}

export function ExecutionRoleField({ saved, value, onChange }: ReferenceProps<string>) {
  const { visit } = useAthenaPage();
  return (
    <HeldField
      label="Execution role"
      things="roles"
      source={executionRoleChoices(visit.endpoint)}
      saved={saved}
      value={value}
      matches={isRole}
      unset={unsetWithout(saved)}
      onChange={onChange}
    />
  );
}

/** Identity Center on a create. An edit cannot change it and shows `SavedIdentityCenter`. */
export function IdentityCenterFields({
  draft,
  onChange,
}: {
  draft: IdentityDraft;
  onChange: (draft: IdentityDraft) => void;
}) {
  const { visit } = useAthenaPage();
  return (
    <SpaceBetween size="l">
      <SwitchField
        label="Use Identity Center"
        setting="Identity Center"
        value={draft.enabled}
        unset={NOT_SET}
        onChange={(enabled) => onChange({ ...draft, enabled })}
      />
      <HeldField
        label="Identity Center instance"
        things="Identity Center instances"
        source={instanceChoices(visit.endpoint)}
        saved={undefined}
        value={draft.instance}
        matches={isInstance}
        unset={NOT_SET}
        onChange={(instance) => onChange({ ...draft, instance })}
      />
    </SpaceBetween>
  );
}

export function SavedIdentityCenter({ saved }: { saved: IdentityCenterConfiguration | undefined }) {
  return (
    <Structure title="Identity Center" value={saved}>
      {(center) => (
        <Pairs
          items={[
            switchPair('Use Identity Center', center.EnableIdentityCenter),
            copyPair('Identity Center instance', center.IdentityCenterInstanceArn),
          ]}
        />
      )}
    </Structure>
  );
}

interface AccessGrantsFieldsProps {
  saved?: QueryResultsS3AccessGrantsConfiguration | undefined;
  draft: GrantsDraft;
  onChange: (draft: GrantsDraft) => void;
  /** What to show beside the fields, from `grantsErrors`. */
  errors?: GrantsErrors;
}

export function AccessGrantsFields({ saved, draft, onChange, errors = {} }: AccessGrantsFieldsProps) {
  const change = (part: Partial<GrantsDraft>) => onChange({ ...draft, ...part });
  return (
    <SpaceBetween size="l">
      <SwitchField
        label="Use S3 access grants"
        setting="S3 access grants"
        value={draft.enabled}
        unset={unsetWithout(saved)}
        onChange={(enabled) => change({ enabled })}
      />
      {draft.enabled !== undefined && (
        <SpaceBetween size="l">
          <FixedField
            label="Authentication type"
            description="Required with S3 access grants, on or off."
            error={errors.authentication}
            options={AUTHENTICATION_TYPES}
            value={draft.authentication}
            onChange={(authentication) => change({ authentication })}
          />
          <SwitchField
            label="Create user-level prefix"
            setting="a user-level prefix"
            value={draft.userPrefix}
            // The block is sent whole, so leaving out a saved prefix, on or off, clears it.
            unset={unsetFor(saved?.CreateUserLevelPrefix, 'user-level prefix')}
            onChange={(userPrefix) => change({ userPrefix })}
          />
        </SpaceBetween>
      )}
    </SpaceBetween>
  );
}
