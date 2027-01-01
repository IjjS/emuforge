import FormField from '@cloudscape-design/components/form-field';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { ChoiceSelect } from '../../../components/choice-select';
import { nameIdentity } from '../../../components/name-identity';
import { workGroupChoices } from './choices';
import { AthenaReadFailure } from './read-failure';
import type { WorkGroupScope } from './scope';
import { useAthenaPage } from './visit';
import { isScopeGroup } from './work-groups';

function scopeError({ state, requested }: WorkGroupScope): string | undefined {
  if (state === 'unchosen') return 'Choose a work group.';
  if (state !== 'missing') return undefined;
  return requested ? `Work group ${nameIdentity(requested)} not found. Choose a work group.` : 'Choose a work group.';
}

/**
 * The work group of a list, with what is known of it. Put it above what the list shows, outside anything keyed by the
 * visit, so it keeps the focus when the group changes. Show the list itself only while the scope is `listed`.
 */
export function ScopeField({ scope }: { scope: WorkGroupScope }) {
  const { connection, visit } = useAthenaPage();
  const error = scopeError(scope);
  return (
    <SpaceBetween size="s">
      <FormField label="Work group" errorText={error}>
        <ChoiceSelect
          source={workGroupChoices(visit.endpoint)}
          connection={connection}
          things="work groups"
          none="No work groups found."
          placeholder="Choose a work group"
          triggerVariant="option"
          invalid={error !== undefined}
          value={scope.group}
          onChange={(group) => {
            if (group === undefined) return;
            // The list is newer than what the scope was read from: the group this address asks for is there now.
            if (scope.state !== 'listed' && isScopeGroup(group, scope.requested)) scope.refresh();
            else if (group.Name !== scope.requested) scope.choose(group.Name);
          }}
        />
      </FormField>
      {scope.state === 'resolving' && <StatusIndicator type="loading">Loading work groups…</StatusIndicator>}
      {scope.failure !== undefined && (
        <AthenaReadFailure failure={scope.failure} things="work groups" onRetry={scope.refresh} />
      )}
    </SpaceBetween>
  );
}
