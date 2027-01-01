import type { WorkGroupConfiguration, WorkGroupConfigurationUpdates } from '@aws-sdk/client-athena';

import {
  grantsConfiguration,
  grantsDraft,
  grantsErrors,
  grantsUpdates,
  identityConfiguration,
  identityDraft,
  type GrantsDraft,
  type GrantsErrors,
  type IdentityDraft,
} from './access';
import { orNothing } from './collections';
import {
  engineConfiguration,
  engineDraft,
  engineErrors,
  engineUpdates,
  type EngineDraft,
  type EngineErrors,
} from './engine';
import {
  monitoringConfiguration,
  monitoringDraft,
  monitoringErrors,
  monitoringUpdates,
  type MonitoringDraft,
  type MonitoringErrors,
} from './monitoring';

// The advanced settings of a create and an edit of a work group.
//
// saved   The group's `Configuration` as read, on an edit. Leave it out on a create.
// draft   What the fields hold.
// send    `advancedConfiguration(draft)` in `Configuration`, or `advancedUpdates(draft, saved)` in
//         `ConfigurationUpdates`. Both are `undefined` when there is nothing to send. Send only while
//         `hasErrors(advancedErrors(draft, saved))` is false.

export interface AdvancedDraft {
  engineVersion: string | undefined;
  role: string | undefined;
  /** Sent on a create alone. */
  identity: IdentityDraft;
  grants: GrantsDraft;
  monitoring: MonitoringDraft;
  engine: EngineDraft;
}

export const advancedDraft = (saved: WorkGroupConfiguration = {}): AdvancedDraft => ({
  engineVersion: saved.EngineVersion?.SelectedEngineVersion,
  role: saved.ExecutionRole,
  identity: identityDraft(),
  grants: grantsDraft(saved.QueryResultsS3AccessGrantsConfiguration),
  monitoring: monitoringDraft(saved.MonitoringConfiguration),
  engine: engineDraft(saved.EngineConfiguration),
});

export interface AdvancedErrors {
  grants: GrantsErrors;
  monitoring: MonitoringErrors;
  engine: EngineErrors;
}

export const advancedErrors = (draft: AdvancedDraft, saved?: WorkGroupConfiguration): AdvancedErrors => ({
  grants: grantsErrors(draft.grants),
  monitoring: monitoringErrors(draft.monitoring, saved?.MonitoringConfiguration),
  engine: engineErrors(draft.engine, saved?.EngineConfiguration),
});

export function advancedConfiguration(draft: AdvancedDraft): WorkGroupConfiguration | undefined {
  const { engineVersion, role } = draft;
  const identity = identityConfiguration(draft.identity);
  const grants = grantsConfiguration(draft.grants);
  const monitoring = monitoringConfiguration(draft.monitoring);
  const engine = engineConfiguration(draft.engine);
  return orNothing({
    ...(engineVersion !== undefined && { EngineVersion: { SelectedEngineVersion: engineVersion } }),
    ...(role !== undefined && { ExecutionRole: role }),
    ...(identity && { IdentityCenterConfiguration: identity }),
    ...(grants && { QueryResultsS3AccessGrantsConfiguration: grants }),
    ...(monitoring && { MonitoringConfiguration: monitoring }),
    ...(engine && { EngineConfiguration: engine }),
  });
}

/** What differs from the saved settings. The API has no removal of an engine version or a role. */
export function advancedUpdates(
  draft: AdvancedDraft,
  saved: WorkGroupConfiguration = {},
): WorkGroupConfigurationUpdates | undefined {
  const { engineVersion, role } = draft;
  const grants = grantsUpdates(draft.grants, saved.QueryResultsS3AccessGrantsConfiguration);
  const monitoring = monitoringUpdates(draft.monitoring, saved.MonitoringConfiguration);
  const engine = engineUpdates(draft.engine, saved.EngineConfiguration);
  return orNothing({
    ...(engineVersion !== undefined &&
      engineVersion !== saved.EngineVersion?.SelectedEngineVersion && {
        EngineVersion: { SelectedEngineVersion: engineVersion },
      }),
    ...(role !== undefined && role !== saved.ExecutionRole && { ExecutionRole: role }),
    ...(grants && { QueryResultsS3AccessGrantsConfiguration: grants }),
    ...(monitoring && { MonitoringConfiguration: monitoring }),
    ...(engine && { EngineConfiguration: engine }),
  });
}
