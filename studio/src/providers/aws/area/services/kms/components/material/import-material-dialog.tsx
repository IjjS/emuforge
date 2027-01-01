import type { KeyMetadata } from '@aws-sdk/client-kms';
import Box from '@cloudscape-design/components/box';
import Checkbox from '@cloudscape-design/components/checkbox';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';

import { ChoiceSelect, NOT_IN_LIST } from '../../../../components/choice-select';
import type { AreaConnection } from '../../../../components/emulator-line';
import type { ChoiceSource } from '../../../../components/use-paged-choices';
import { ValueText } from '../../../../components/value-text';
import {
  IMPORT_KEY_MATERIAL,
  IMPORT_NOT_IMPLEMENTED,
  importModes,
  MATERIAL_DESCRIPTION_RULE,
  materialDescriptionError,
  updatableMaterials,
  type ImportMode,
  type ImportTarget,
} from '../../import-api';
import {
  hasMaterialRecords,
  MATERIAL_OPERATIONS,
  pendingMaterialIds,
  type IdentifiedMaterial,
} from '../../material-api';
import type { KeyChanges } from '../../reconcile';
import { ChangeDialog } from '../replicas/change-dialog';
import { checkExpiry, expiryDraftOf, NO_EXPIRY, type ExpiryDraft, type ExpiryErrors } from './expiry';
import { ExpiryFields, type ExpiryFieldsRef } from './expiry-fields';
import { ImportFailure } from './import-failure';
import { ImportGuidance, ImportHold, PrimaryMaterialNote } from './import-guidance';
import { importChange, type MaterialPlace } from './material-change';
import { IMPORT_MATERIAL, materialDescription } from './material-text';
import { PackageFields, type PackageFieldsRef } from './package-fields';
import { needsPrimaryMaterial } from './primary-material';
import { useMaterialRead } from './use-material-read';
import { usePreparedPackage } from './use-prepared-package';

const MODES: Readonly<Record<ImportMode, { label: string; description: string }>> = {
  default: {
    label: 'Default import',
    description: 'Send no import type. Use it for a first import or to import the same material again.',
  },
  new: { label: 'New material', description: 'Import the first version or stage another version for rotation.' },
  existing: { label: 'Existing material', description: 'Update a listed version with matching material.' },
};

/** What was entered besides the files. A member that was not touched follows what the key and the version hold. */
interface ImportDraft {
  mode: ImportMode;
  version?: IdentifiedMaterial;
  description?: string;
  expiry?: ExpiryDraft;
  /** The pending versions whose replacement was confirmed. */
  replaced?: string | undefined;
}

/** The draft after another import type: what belongs to one version never moves on to another type. */
function withMode({ mode: previous, expiry }: ImportDraft, mode: ImportMode): ImportDraft {
  const kept = expiry !== undefined && previous !== 'existing' && mode !== 'existing';
  return kept ? { mode, expiry } : { mode };
}

/** Imports a package that was prepared outside Studio for this key in its Region. */
export function ImportMaterialDialog({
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
  /** Why the key takes no import now. */
  blockedReason: string | undefined;
  onDismiss: () => void;
}) {
  const [draft, setDraft] = useState<ImportDraft>({ mode: 'default' });
  const [descriptionError, setDescriptionError] = useState<string>();
  const [expiryErrors, setExpiryErrors] = useState<ExpiryErrors>({});
  const descriptionField = useRef<InputProps.Ref>(null);
  const expiryFields = useRef<ExpiryFieldsRef>(null);
  const packageFields = useRef<PackageFieldsRef>(null);
  const prepared = usePreparedPackage();
  const source = useMaterialRead(connection.engineOrigin, place.source, hasMaterialRecords(metadata));
  const pending = changes.pending !== undefined;
  const materials = source.answer?.materials ?? [];

  const { mode } = draft;
  const modes = importModes(metadata, materials);
  const modeLost = !modes.includes(mode);

  // An update starts on the current material, which the records can disagree with DescribeKey about.
  const listed = updatableMaterials(materials);
  const currentId = metadata.CurrentKeyMaterialId;
  const started = draft.version ?? (currentId ? { KeyMaterialId: currentId } : undefined);
  const fresh = listed.find(({ KeyMaterialId }) => KeyMaterialId === started?.KeyMaterialId);
  const version = fresh ?? started;
  const updates = mode === 'existing' && !modeLost;
  const versionLost = updates && version !== undefined && fresh === undefined;

  const held = updates
    ? { description: version?.KeyMaterialDescription ?? '', expiry: expiryDraftOf(version ?? {}) }
    : {
        description: '',
        // Material imported again keeps the expiration it has until another is chosen.
        expiry: mode === 'default' && metadata.KeyState === 'Enabled' ? expiryDraftOf(metadata) : NO_EXPIRY,
      };
  const description = draft.description ?? held.description;
  const expiry = draft.expiry ?? held.expiry;

  const displaced =
    mode === 'new' && metadata.KeyState === 'Enabled' ? pendingMaterialIds(metadata, materials).join(', ') : '';
  const replaces = displaced !== '' && draft.replaced === displaced;

  const configuration = JSON.stringify([mode, expiry.expires]);
  const unavailable = changes.isUnavailable({ operation: IMPORT_KEY_MATERIAL, configuration });
  const reason =
    blockedReason ??
    (modeLost ? 'Choose an import type the key takes now.' : undefined) ??
    (updates && fresh === undefined ? 'Choose the version to update.' : undefined) ??
    (unavailable ? `${IMPORT_NOT_IMPLEMENTED} for these choices.` : undefined) ??
    (displaced !== '' && !replaces ? `Confirm the replacement of ${displaced}.` : undefined);

  const versions: ChoiceSource<IdentifiedMaterial> = {
    key: ['kms', 'updatable-material', place.source.keyId, place.home],
    endpoint: connection.engineOrigin,
    operation: MATERIAL_OPERATIONS.list,
    filtering: 'local',
    readAgainOnOpen: true,
    read: async () => ({ items: updatableMaterials((await source.readAgain()).materials) }),
    optionOf: (material) => ({
      value: material.KeyMaterialId,
      label: material.KeyMaterialId,
      description:
        versionLost && material.KeyMaterialId === version.KeyMaterialId ? NOT_IN_LIST : materialDescription(material),
    }),
  };

  const handleMode = (chosen: ImportMode) => {
    if (chosen === mode) return;
    setDraft(withMode(draft, chosen));
    setDescriptionError(undefined);
    setExpiryErrors({});
    // What an explicit type starts from or replaces is read as the type is chosen.
    if (chosen !== 'default') source.retry();
  };

  const target = (): ImportTarget => {
    if (mode === 'new') return { mode, description };
    if (mode === 'existing' && version !== undefined) {
      const changed = description !== held.description;
      return { mode, materialId: version.KeyMaterialId, ...(changed ? { description } : {}) };
    }
    return { mode: 'default' };
  };

  const handleSubmit = (isOpen: () => boolean) => {
    if (pending || reason !== undefined || source.reading || source.failure !== undefined) return;
    const checked = checkExpiry(expiry, Date.now());
    const files = prepared.check();
    const wrongDescription = mode === 'default' ? undefined : materialDescriptionError(description, held.description);
    setDescriptionError(wrongDescription);
    setExpiryErrors(checked.errors ?? {});
    if (wrongDescription !== undefined) {
      descriptionField.current?.focus();
      return;
    }
    if (checked.errors !== undefined) {
      expiryFields.current?.focusInvalid(checked.errors);
      return;
    }
    if (files === undefined) {
      packageFields.current?.focusInvalid();
      return;
    }
    const change = importChange(place, metadata, configuration, { target: target(), expiry: checked.expiry }, files);
    prepared.clear();
    void changes.submit(change, { isOpen, close: onDismiss });
  };

  const { failure } = changes;
  const shownFailure = failure?.kind === 'not-implemented' && !unavailable ? undefined : failure;

  return (
    <ChangeDialog
      title={IMPORT_MATERIAL}
      size="large"
      // A refused import is told in words of its own, below the fields.
      changes={{ ...changes, failure: undefined }}
      connection={connection}
      source={source}
      blockedReason={reason}
      onDismiss={onDismiss}
      onSubmit={handleSubmit}
    >
      <SpaceBetween size="l">
        {needsPrimaryMaterial(metadata) && <PrimaryMaterialNote metadata={metadata} />}
        <ImportGuidance keyId={place.source.keyId} region={place.home} keySpec={metadata.KeySpec} />
        {source.answer !== undefined && (
          <SpaceBetween size="l">
            {(modes.length > 1 || modeLost) && (
              <FormField
                label="Import type"
                errorText={
                  modeLost ? `${MODES[mode].label} is no longer available for this key. Choose another.` : undefined
                }
              >
                <RadioGroup
                  value={modeLost ? null : mode}
                  items={modes.map((value) => ({ value, ...MODES[value], disabled: pending }))}
                  onChange={({ detail }) => handleMode(detail.value as ImportMode)}
                />
              </FormField>
            )}
            {updates && (
              <FormField
                label="Version to update"
                errorText={versionLost ? `${NOT_IN_LIST}. Choose another version.` : undefined}
              >
                <ChoiceSelect<IdentifiedMaterial>
                  source={versions}
                  connection={connection}
                  things="versions"
                  none="No versions to update."
                  placeholder="Choose a version"
                  invalid={versionLost}
                  held={pending ? 'The import is being requested.' : undefined}
                  value={version}
                  onChange={(chosen) => {
                    setDraft({ mode, ...(chosen === undefined ? {} : { version: chosen }) });
                    setDescriptionError(undefined);
                    setExpiryErrors({});
                  }}
                />
                {fresh !== undefined && (
                  // The closed field shows the ID alone.
                  <Box variant="small">
                    <ValueText kind="text" value={materialDescription(fresh)} />
                  </Box>
                )}
              </FormField>
            )}
            {!modeLost && mode !== 'default' && (
              <FormField
                label="Material description - optional"
                constraintText={MATERIAL_DESCRIPTION_RULE}
                errorText={descriptionError}
              >
                <Input
                  ref={descriptionField}
                  value={description}
                  disabled={pending}
                  onChange={({ detail }) => {
                    setDraft((current) => ({ ...current, description: detail.value }));
                    setDescriptionError(undefined);
                  }}
                />
              </FormField>
            )}
            <ExpiryFields
              ref={expiryFields}
              value={expiry}
              errors={expiryErrors}
              disabled={pending}
              onChange={(entered) => {
                setDraft((current) => ({ ...current, expiry: entered }));
                setExpiryErrors({});
              }}
            />
            {displaced !== '' && (
              <Checkbox
                checked={replaces}
                disabled={pending}
                description="It waits for rotation now. The new version waits in its place."
                onChange={({ detail }) =>
                  setDraft((current) => ({ ...current, replaced: detail.checked ? displaced : undefined }))
                }
              >
                Replace pending material {displaced}
              </Checkbox>
            )}
            <PackageFields ref={packageFields} prepared={prepared} disabled={pending} />
          </SpaceBetween>
        )}
        {shownFailure !== undefined && <ImportFailure failure={shownFailure} endpoint={connection.engineOrigin} />}
        {unavailable && <ImportHold />}
      </SpaceBetween>
    </ChangeDialog>
  );
}
