import FormField from '@cloudscape-design/components/form-field';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, type Ref } from 'react';

import { ChoiceSelect } from '../../components/choice-select';
import type { AreaConnection } from '../../components/emulator-line';
import { ReadFailure } from '../../components/failure-states';
import type { RoutingRegion } from '../../lib/ec2-regions';
import { readFailureState } from './queries';
import { regionSource } from './region';
import type { RegionScope } from './region-scope';

interface RegionFieldProps {
  connection: AreaConnection;
  scope: RegionScope;
  /** Why the Region cannot be changed now. */
  held?: string | undefined;
  selectRef?: Ref<SelectProps.Ref> | undefined;
}

/** The signing Region of a KMS screen, chosen from the Regions the emulator returns. */
export function RegionField({ connection, scope, held, selectRef }: RegionFieldProps) {
  const invalid = scope.status === 'invalid';
  return (
    <FormField label="Region" errorText={invalid ? 'Choose a Region from the emulator’s list.' : undefined}>
      <ChoiceSelect<RoutingRegion>
        source={regionSource(connection.engineOrigin)}
        connection={connection}
        things="Regions"
        none="No Regions available"
        placeholder="Choose a Region"
        triggerVariant="option"
        invalid={invalid}
        held={held}
        selectRef={selectRef}
        value={scope.choice}
        onChange={(choice) => {
          if (choice !== undefined) scope.choose(choice.name);
        }}
      />
    </FormField>
  );
}

/** The field with the state of the address's Region under it, for a page that has no other place for that state. */
export function RegionSection({ connection, scope, held }: Omit<RegionFieldProps, 'selectRef'>) {
  const select = useRef<SelectProps.Ref>(null);
  const recovery =
    scope.status === 'failed'
      ? readFailureState(scope.failure, connection, `Regions (${scope.failure.operation})`)
      : undefined;
  return (
    <div>
      <div className="aws-area-announcer" role="status" aria-atomic="true">
        {recovery?.firstText}
      </div>
      <SpaceBetween size="m">
        <RegionField connection={connection} scope={scope} held={held} selectRef={select} />
        {scope.status === 'checking' && <StatusIndicator type="loading">Checking the Region…</StatusIndicator>}
        {recovery !== undefined && (
          <ReadFailure
            state={recovery}
            onRetry={() => {
              // Retry goes away as soon as the Region is looked up again.
              select.current?.focus();
              scope.retry();
            }}
          />
        )}
      </SpaceBetween>
    </div>
  );
}
