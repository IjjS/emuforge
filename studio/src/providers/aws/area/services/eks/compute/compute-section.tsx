import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { ChoiceSelect } from '../../../components/choice-select';
import { useHeldChoice } from '../../../components/held-choice';
import { identityOption } from '../../../components/name-identity';
import { switchOptions } from '../choices/fixed';
import { clusterRoleChoices } from '../choices/sources';
import type { SectionProps } from '../contracts';
import {
  computeModel,
  isNodeRoleLocked,
  PAIR_RULE,
  type AutoModeChoice,
  type ComputeDraft,
  type ComputeField,
} from './compute-model';
import { FixedField } from './fixed-field';
import { RowsField } from './rows-field';
import { UNSET, unsetOption, type SwitchChoice } from './values';

const AUTO_MODE_OPTIONS = [
  { value: 'on', label: 'On', description: 'Sends true for compute, load balancing and block storage.' },
  { value: 'off', label: 'Off', description: 'Sends false for compute, load balancing and block storage.' },
];

const ROLE_LOCKED = 'Turn off Auto Mode before changing an existing node role. Save that change first.';

/** Auto Mode, its node pools and node role, and the Gateway API definitions, which do not depend on it. */
export function ComputeSection({
  connection,
  subject,
  draft,
  onChange,
  errors,
  disabled,
}: SectionProps<ComputeDraft, ComputeField>) {
  const start = computeModel.initial(subject);
  const optional = subject.mode === 'create' ? ' - optional' : '';
  const change = (changes: Partial<ComputeDraft>) => onChange((current) => ({ ...current, ...changes }));
  const roles = useHeldChoice(
    { ...clusterRoleChoices(connection.engineOrigin), filtering: 'local' as const },
    start.nodeRole,
    draft.nodeRole,
    (a, b) => a.arn === b.arn,
  );
  const locked = isNodeRoleLocked(subject);

  return (
    <Container header={<Header variant="h2">Compute</Header>}>
      <SpaceBetween size="l">
        <FixedField<AutoModeChoice>
          label="Auto Mode"
          description="Sets compute, load balancing and block storage together."
          options={[
            ...(start.autoMode === UNSET
              ? [unsetOption(subject, 'Keep current settings', 'Sends no Auto Mode switches.')]
              : []),
            ...AUTO_MODE_OPTIONS,
          ]}
          value={draft.autoMode}
          onChange={(autoMode) => change({ autoMode })}
          disabled={disabled}
        />
        <RowsField
          label={`Node pools${optional}`}
          description={PAIR_RULE}
          constraintText={start.nodePools.length > 0 ? 'Keep at least one node pool.' : undefined}
          errorText={errors.nodePools}
          item="node pool"
          columns={[{ key: 'name', label: 'Node pool name' }]}
          rows={draft.nodePools.map((name) => ({ name }))}
          onChange={(update) =>
            onChange((current) => ({
              ...current,
              nodePools: update(current.nodePools.map((name) => ({ name }))).map(({ name }) => name),
            }))
          }
          rowError={(index) => errors[`nodePools.${index}`]}
          empty="No node pools"
          keepLast={start.nodePools.length > 0}
          disabled={disabled}
        />
        <FormField
          label={`Node role${optional}`}
          {...(locked && { constraintText: ROLE_LOCKED })}
          {...(errors.nodeRole !== undefined && { errorText: errors.nodeRole })}
        >
          {locked && start.nodeRole !== undefined ? (
            <Select
              disabled
              selectedOption={identityOption(roles.optionOf(start.nodeRole))}
              options={[]}
              triggerVariant="option"
            />
          ) : (
            <fieldset disabled={disabled} style={{ border: 0, margin: 0, padding: 0, minInlineSize: 0 }}>
              <ChoiceSelect
                source={roles}
                connection={connection}
                things="roles"
                placeholder="Choose a node role"
                {...(start.nodeRole === undefined && {
                  fixed: 'No node role',
                  fixedDescription: 'Leave this setting out of the request.',
                })}
                value={draft.nodeRole}
                onChange={(nodeRole) => change({ nodeRole })}
                triggerVariant="option"
              />
            </fieldset>
          )}
        </FormField>
        <FixedField<SwitchChoice>
          label="Managed Gateway API definitions"
          description="Independent of Auto Mode."
          options={[
            ...(start.managedCrds === UNSET ? [unsetOption(subject, 'Keep current setting')] : []),
            ...switchOptions('managed Gateway API definitions'),
          ]}
          value={draft.managedCrds}
          onChange={(managedCrds) => change({ managedCrds })}
          disabled={disabled}
        />
      </SpaceBetween>
    </Container>
  );
}
