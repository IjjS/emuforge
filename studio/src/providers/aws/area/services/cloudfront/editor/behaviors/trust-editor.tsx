import type { DefaultCacheBehavior } from '@aws-sdk/client-cloudfront';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import SpaceBetween from '@cloudscape-design/components/space-between';

import type { AreaConnection } from '../../../../components/emulator-line';
import { keyGroupChoices } from '../../choices/sources';
import { TextField } from '../origins/fields';
import { withField } from '../origins/origins-draft';
import { counted, MAX_SIGNERS, type BehaviorDraft, type Row } from './behavior-draft';
import { BooleanField, HeldBehaviorField, ListRows } from './behavior-fields';
import type { BehaviorErrors } from './validation';

export function TrustEditor<T extends DefaultCacheBehavior>({
  draft,
  connection,
  errors,
  onChange,
}: {
  draft: BehaviorDraft<T>;
  connection: AreaConnection;
  errors: BehaviorErrors;
  onChange: (draft: BehaviorDraft<T>) => void;
}) {
  const { behavior, lists } = draft;
  const source = keyGroupChoices(connection.engineOrigin);

  function changeTrust(list: 'signers' | 'keyGroups', enabled: boolean | undefined, rows: Row<string>[]) {
    const field = list === 'signers' ? 'TrustedSigners' : 'TrustedKeyGroups';
    const starting = draft.starting?.[field];
    const retained = enabled === true ? rows : [];
    let configured;
    if (enabled !== undefined) {
      configured =
        enabled === false && starting?.Enabled === false
          ? starting
          : { ...behavior[field], Enabled: enabled, ...counted(retained.map(({ value }) => value)) };
    }
    onChange({
      ...draft,
      behavior: withField(behavior, field, configured),
      lists: { ...lists, [list]: retained },
    });
  }

  return (
    <ColumnLayout columns={2}>
      <SpaceBetween size="s">
        <BooleanField
          label="Trusted signers"
          setting="for trusted signers"
          value={behavior.TrustedSigners?.Enabled}
          error={undefined}
          onChange={(enabled) => changeTrust('signers', enabled, lists.signers)}
        />
        {behavior.TrustedSigners?.Enabled === true && (
          <ListRows
            label="Trusted signer entries"
            item="signer"
            limit={MAX_SIGNERS}
            error={errors.signers}
            rows={lists.signers}
            empty={() => ''}
            onChange={(rows) => changeTrust('signers', true, rows)}
            render={(row, index, change) => (
              <TextField
                label={`Signer ${index + 1}`}
                constraint="Enter self or an account number."
                value={row.value}
                onChange={change}
                error={errors[`signers:${row.key}`]}
              />
            )}
          />
        )}
      </SpaceBetween>
      <SpaceBetween size="s">
        <BooleanField
          label="Trusted key groups"
          setting="for trusted key groups"
          value={behavior.TrustedKeyGroups?.Enabled}
          error={undefined}
          onChange={(enabled) => changeTrust('keyGroups', enabled, lists.keyGroups)}
        />
        {behavior.TrustedKeyGroups?.Enabled === true && (
          <ListRows
            label="Trusted key group entries"
            item="key group"
            error={errors.keyGroups}
            rows={lists.keyGroups}
            empty={() => ''}
            onChange={(rows) => changeTrust('keyGroups', true, rows)}
            render={(row, index, change) => (
              <HeldBehaviorField
                label={`Key group ${index + 1}`}
                connection={connection}
                source={source}
                value={row.value || undefined}
                onChange={(value) => change(value ?? '')}
                error={errors[`keyGroups:${row.key}`]}
              />
            )}
          />
        )}
      </SpaceBetween>
    </ColumnLayout>
  );
}
