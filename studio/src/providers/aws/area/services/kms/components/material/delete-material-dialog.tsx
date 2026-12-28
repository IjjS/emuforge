import type { KeyMetadata } from '@aws-sdk/client-kms';
import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { ChoiceSelect } from '../../../../components/choice-select';
import { CopyValue } from '../../../../components/copy-value';
import type { AreaConnection } from '../../../../components/emulator-line';
import type { ChoiceSource } from '../../../../components/use-paged-choices';
import { ValueText } from '../../../../components/value-text';
import {
  deletableMaterials,
  hasMaterialRecords,
  hasMaterialToDelete,
  MATERIAL_OPERATIONS,
  type IdentifiedMaterial,
} from '../../material-api';
import type { KeyChanges } from '../../reconcile';
import { ChangeDialog } from '../replicas/change-dialog';
import { deletionChange, type MaterialPlace } from './material-change';
import { materialDescription } from './material-text';
import { useMaterialRead } from './use-material-read';

export const DELETE_MATERIAL = 'Delete imported key material';
export const NO_MATERIAL = 'KMS returns no imported material for this key.';

/** The 501 of a deletion is about the kind of version chosen, or about the key alone. */
export const KEY_ALONE = 'key';

/** Deletes one imported version of the key's material in its Region, after the key ID is typed. */
export function DeleteMaterialDialog({
  connection,
  metadata,
  place,
  changes,
  blockedReason,
  onDismiss,
}: {
  connection: AreaConnection;
  /** The key as the page shows it, which follows every read of the dialog. */
  metadata: KeyMetadata;
  place: MaterialPlace;
  changes: KeyChanges;
  /** Why the key gives up no material now, whatever the dialog reads of it. */
  blockedReason: string | undefined;
  onDismiss: () => void;
}) {
  const { keyId } = place.source;
  const [chosen, setChosen] = useState<IdentifiedMaterial>();
  const [typed, setTyped] = useState('');
  const source = useMaterialRead(connection.engineOrigin, place.source, hasMaterialRecords(metadata));
  const pending = changes.pending !== undefined;
  const { answer } = source;
  const targets = answer?.metadata ? deletableMaterials(answer.metadata, answer.materials) : [];

  // The only version there is starts chosen. It stays the choice, so a later read never puts another in its place.
  const [only] = targets;
  if (chosen === undefined && only !== undefined && targets.length === 1) setChosen(only);
  const current = targets.find(({ KeyMaterialId }) => KeyMaterialId === chosen?.KeyMaterialId);
  const target = current ?? chosen;
  const lost = target !== undefined && current === undefined;
  const byId = target !== undefined || targets.length > 0;

  const versions: ChoiceSource<IdentifiedMaterial> = {
    key: ['kms', 'deletable-material', keyId, place.home],
    endpoint: connection.engineOrigin,
    operation: MATERIAL_OPERATIONS.list,
    filtering: 'local',
    readAgainOnOpen: true,
    read: async () => {
      const latest = await source.readAgain();
      return { items: latest.metadata === null ? [] : deletableMaterials(latest.metadata, latest.materials) };
    },
    optionOf: (material) => ({
      value: material.KeyMaterialId,
      label: material.KeyMaterialId,
      description: materialDescription(material),
    }),
  };

  const configuration = byId ? (target?.KeyMaterialState ?? '') : KEY_ALONE;
  const unavailable = changes.isUnavailable({ operation: MATERIAL_OPERATIONS.delete, configuration });
  const reason =
    blockedReason ??
    (answer === undefined || hasMaterialToDelete(metadata, answer.materials) ? undefined : NO_MATERIAL) ??
    (byId && (target === undefined || lost) ? 'Choose the version to delete.' : undefined) ??
    (unavailable
      ? `Not implemented by the emulator (${MATERIAL_OPERATIONS.delete})${byId ? ` for ${configuration} material` : ''}.`
      : undefined) ??
    (typed === keyId ? undefined : 'Type the key ID to confirm.');
  const what = byId ? 'the selected material' : 'the imported key material';

  return (
    <ChangeDialog
      title={DELETE_MATERIAL}
      changes={changes}
      connection={connection}
      source={source}
      blockedReason={reason}
      onDismiss={onDismiss}
      onSubmit={(isOpen) => {
        if (reason !== undefined || source.reading || source.failure !== undefined) return;
        void changes.submit(deletionChange(place, metadata, configuration, byId ? target?.KeyMaterialId : undefined), {
          isOpen,
          close: onDismiss,
        });
      }}
    >
      {answer !== undefined && (
        <SpaceBetween size="m">
          {byId && (
            <>
              <FormField
                label="Key material"
                errorText={
                  lost ? 'This version is no longer listed as current or non-current. Choose another.' : undefined
                }
              >
                <ChoiceSelect<IdentifiedMaterial>
                  source={versions}
                  connection={connection}
                  things="versions"
                  none="No current or non-current versions."
                  placeholder="Choose a version"
                  invalid={lost}
                  held={pending ? 'The deletion is being requested.' : undefined}
                  value={target}
                  onChange={setChosen}
                />
              </FormField>
              {target !== undefined && (
                // The closed field shows the ID alone, and cuts it where it is narrow.
                <div role="group" aria-label="Selected version">
                  <Box variant="small" display="block">
                    <ValueText kind="name" value={target.KeyMaterialId} />
                  </Box>
                  {!lost && (
                    <Box variant="small" display="block">
                      <ValueText kind="text" value={materialDescription(target)} />
                    </Box>
                  )}
                </div>
              )}
            </>
          )}
          <Box variant="p">
            This removes {what} from <ValueText kind="name" value={keyId} /> in {place.home}. You may need the same
            material to use this key again.
          </Box>
          <CopyValue label="Key ID" kind="name" value={keyId} />
          <FormField label={`Type ${keyId} to confirm.`}>
            <Input
              value={typed}
              readOnly={pending}
              autoComplete={false}
              spellcheck={false}
              onChange={({ detail }) => setTyped(detail.value)}
            />
          </FormField>
        </SpaceBetween>
      )}
    </ChangeDialog>
  );
}
