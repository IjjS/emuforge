import type { KeyMetadata } from '@aws-sdk/client-kms';
import Checkbox from '@cloudscape-design/components/checkbox';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import {
  IMPORT_KEY_MATERIAL,
  IMPORT_NOT_IMPLEMENTED,
  MATERIAL_DESCRIPTION_RULE,
  materialDescriptionError,
  takesPrimaryMaterial,
  type ReplicaImport,
} from '../../import-api';
import type { KeyChanges } from '../../reconcile';
import { ChangeDialog } from '../replicas/change-dialog';
import { checkExpiry, expiryDraftOf, NO_EXPIRY, type ExpiryDraft, type ExpiryErrors } from './expiry';
import { ExpiryFields, type ExpiryFieldsRef } from './expiry-fields';
import { ImportFailure } from './import-failure';
import { ImportGuidance, ImportHold } from './import-guidance';
import { replicaImportChange, type MaterialPlace } from './material-change';
import { PackageFields, type PackageFieldsRef } from './package-fields';
import { materialDiffers, REPLICA_ACTIONS, type OfferedImport, type ReplicaAction } from './replica-actions';
import { ActionGuidance, TargetValues } from './replica-target';
import { usePreparedPackage } from './use-prepared-package';
import { importOf, type ReplicaMaterialRead } from './use-replica-material';

const CHANGED = 'What this replica takes has changed. Close this dialog and start from the action offered now.';

/** `decision` when it is the import `action` of the same version as `earlier`. */
function sameImport(
  decision: ReplicaImport | undefined,
  action: ReplicaAction,
  earlier?: OfferedImport,
): OfferedImport | undefined {
  if (decision === undefined || decision.action === 'none' || decision.action === 'wait') return undefined;
  if (decision.action !== action) return undefined;
  if (earlier === undefined) return decision;
  const { target } = decision;
  return target.materialId === earlier.target.materialId && target.region === earlier.target.region
    ? decision
    : undefined;
}

const displacedBy = (offered: OfferedImport | undefined) =>
  offered?.action === 'stage' ? offered.displaced.join(', ') : '';

/**
 * Imports the one version its primary selects into an Enabled symmetric replica. What the dialog is for is fixed by the
 * read of its opening: when a later read selects anything else, it submits nothing more. The pair is read once more
 * before the package is sent, because preparing one takes a while.
 */
export function ReplicaImportDialog({
  connection,
  metadata,
  place,
  changes,
  read,
  action,
  blockedReason,
  onDismiss,
}: {
  connection: AreaConnection;
  metadata: KeyMetadata;
  place: MaterialPlace;
  changes: KeyChanges;
  read: ReplicaMaterialRead;
  action: ReplicaAction;
  /** Why the key takes no change at all now. */
  blockedReason: string | undefined;
  onDismiss: () => void;
}) {
  const [offered, setOffered] = useState<OfferedImport>();
  const [withdrawn, setWithdrawn] = useState(false);
  const [description, setDescription] = useState('');
  const [entered, setEntered] = useState<ExpiryDraft>();
  /** The pending versions whose replacement was confirmed. */
  const [replaced, setReplaced] = useState<string>();
  const [descriptionError, setDescriptionError] = useState<string>();
  const [expiryErrors, setExpiryErrors] = useState<ExpiryErrors>({});
  const [checking, setChecking] = useState(false);
  const isChecking = useRef(false);
  const descriptionField = useRef<InputProps.Ref>(null);
  const expiryFields = useRef<ExpiryFieldsRef>(null);
  const packageFields = useRef<PackageFieldsRef>(null);
  const prepared = usePreparedPackage();

  const { decision } = read;
  const latest = sameImport(decision, action, offered);
  if (latest !== undefined && latest !== offered && !withdrawn) setOffered(latest);
  if (!withdrawn && ((decision !== undefined && latest === undefined) || !takesPrimaryMaterial(metadata))) {
    setWithdrawn(true);
    prepared.clear();
  }

  const pending = changes.pending !== undefined || checking;
  const { home } = place;
  const target = offered?.target;
  const displaced = displacedBy(offered);
  const replaces = displaced !== '' && replaced === displaced;
  const pendingHere =
    read.answer?.outcome === 'complete'
      ? read.answer.replica.materials.find(
          ({ KeyMaterialId, KeyMaterialState }) =>
            KeyMaterialId === target?.materialId && KeyMaterialState === 'PENDING_ROTATION',
        )
      : undefined;
  // Material imported again keeps the expiration it has until another is chosen.
  const [held, setHeld] = useState<ExpiryDraft>();
  if (held === undefined && offered !== undefined && read.answer !== undefined) {
    setHeld(action === 'stage' ? NO_EXPIRY : expiryDraftOf(action === 'sync' ? (pendingHere ?? {}) : metadata));
  }
  const expiry = entered ?? held ?? NO_EXPIRY;

  const configuration = JSON.stringify([action, expiry.expires]);
  const unavailable = changes.isUnavailable({ operation: IMPORT_KEY_MATERIAL, configuration });
  const reason =
    (withdrawn ? CHANGED : undefined) ??
    blockedReason ??
    (offered === undefined ? 'The primary has not been read.' : undefined) ??
    (unavailable ? `${IMPORT_NOT_IMPLEMENTED} for these choices.` : undefined) ??
    (displaced !== '' && !replaces ? `Confirm the replacement of ${displaced}.` : undefined);

  const handleSubmit = async (isOpen: () => boolean) => {
    if (pending || isChecking.current || offered === undefined || reason !== undefined) return;
    if (read.reading || read.failure !== undefined) return;
    const checked = checkExpiry(expiry, Date.now());
    const files = prepared.check();
    const wrongDescription = action === 'stage' ? materialDescriptionError(description, '') : undefined;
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

    changes.clearFailure();
    isChecking.current = true;
    setChecking(true);
    const reading = await read.readAgain();
    isChecking.current = false;
    setChecking(false);
    // A failed read, another version or another replacement is shown by the read itself, and nothing is sent.
    const now = sameImport(importOf(reading), action, offered);
    if (!isOpen() || now === undefined || displacedBy(now) !== displaced) return;
    prepared.clear();
    const change = replicaImportChange(
      place,
      metadata,
      configuration,
      { target: action === 'stage' ? { mode: 'new', description } : { mode: 'default' }, expiry: checked.expiry },
      files,
      action === 'reimport' ? undefined : { action, target: now.target },
    );
    await changes.submit(change, { isOpen, close: onDismiss });
  };

  const { failure } = changes;
  const shownFailure = failure?.kind === 'not-implemented' && !unavailable ? undefined : failure;

  return (
    <ChangeDialog
      title={REPLICA_ACTIONS[action]}
      size="large"
      // A refused import is told in words of its own, below the fields.
      changes={{ ...changes, failure: undefined, pending: pending ? IMPORT_KEY_MATERIAL : undefined }}
      connection={connection}
      source={{
        reading: read.reading,
        failure: read.failure,
        retry: read.retry,
        read: async () => {
          const reading = await read.readAgain();
          return reading?.outcome === 'complete' ? reading.replica.metadata : null;
        },
      }}
      blockedReason={reason}
      onDismiss={onDismiss}
      onSubmit={(isOpen) => void handleSubmit(isOpen)}
    >
      <SpaceBetween size="l">
        {offered !== undefined && (
          <SpaceBetween size="m">
            <TargetValues
              target={offered.target}
              current={metadata.CurrentKeyMaterialId}
              differs={!withdrawn && materialDiffers(action, offered.target)}
            />
            <ActionGuidance action={action} target={offered.target} home={home} />
          </SpaceBetween>
        )}
        {offered !== undefined && !withdrawn && (
          <SpaceBetween size="l">
            {action === 'stage' && (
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
                    setDescription(detail.value);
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
              onChange={(chosen) => {
                setEntered(chosen);
                setExpiryErrors({});
              }}
            />
            {displaced !== '' && (
              <Checkbox
                checked={replaces}
                disabled={pending}
                description="It waits for rotation on this replica now. The selected material waits in its place."
                onChange={({ detail }) => setReplaced(detail.checked ? displaced : undefined)}
              >
                Replace pending material {displaced} with {offered.target.materialId}
              </Checkbox>
            )}
            <PackageFields ref={packageFields} prepared={prepared} disabled={pending} />
            {/* The values above already take most of a small screen, so what to prepare follows the fields. */}
            <ImportGuidance keyId={place.source.keyId} region={home} keySpec={metadata.KeySpec} />
          </SpaceBetween>
        )}
        {shownFailure !== undefined && <ImportFailure failure={shownFailure} endpoint={connection.engineOrigin} />}
        {unavailable && <ImportHold />}
      </SpaceBetween>
    </ChangeDialog>
  );
}
