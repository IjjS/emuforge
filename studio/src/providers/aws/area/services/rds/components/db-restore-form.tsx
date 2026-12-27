import Alert, { type AlertProps } from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import Header from '@cloudscape-design/components/header';
import type { InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import { DiscardDialog, type DiscardAnswer } from '../../../components/discard-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import type { FlashItem } from '../../../components/page-flash';
import { securityGroupChoices } from '../../../components/security-group-choices';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { checkTagRows } from '../../../lib/tag-rows';
import { useDefaultVpc, type ChoiceRead } from '../choices-queries';
import {
  RESTORE_OPERATIONS,
  restoreNetworkTypes,
  restoreZones,
  supportsMultiAz,
  type RestoreSettings,
} from '../db-restore-api';
import {
  fittingForm,
  RESTORE_ID_LABEL,
  RESTORE_START,
  restoreDiffers,
  restoreIdentifierError,
  restoreSettings,
  type RestoreForm,
} from '../db-restore-form';
import {
  restoreCertificateChoices,
  restoreKeyChoices,
  restoreOptionGroupChoices,
  restoreParameterGroupChoices,
  restoreSubnetGroupChoices,
  restoreZoneChoices,
  useRestoreOptions,
  useRestoreVersion,
} from '../db-restore-queries';
import type { DbSnapshot } from '../db-snapshot-api';
import { DB_SNAPSHOTS_PATH, engineText, RESTORE_DB_SNAPSHOT_TITLE } from '../format';
import { IdentifierField } from './create-fields';
import {
  RestoreChoiceField,
  RestoreChoicesField,
  RestoreFlagField,
  RestoreNetworkField,
  type FieldGate,
} from './db-restore-fields';

const PENDING = 'Requesting restore';
const MANAGE_PASSWORD = 'Manage master user password';

const noneFor = (things: string, parent: string) => `No ${things} returned for ${parent}.`;

/** What holds a field back while `read` has not given what it needs; `lacking` is the reason when it gave nothing. */
function gateOf(read: ChoiceRead<unknown>, thing: string, lacking: string | undefined): FieldGate | undefined {
  if (read.failure !== undefined) return { thing, failure: read.failure, retry: read.retry };
  if (read.loading) return { thing };
  return lacking === undefined ? undefined : { reason: lacking };
}

export interface DbRestoreFormProps {
  connection: AreaConnection;
  /** The DB snapshot as it was read. */
  snapshot: DbSnapshot;
  pending: boolean;
  failure: FlashItem | undefined;
  /** The emulator answered 501 for the restore. */
  unavailable: boolean;
  /** Runs on each press that sends nothing or something, so an earlier refusal goes. */
  onTry: () => void;
  onRestore: (identifier: string, settings: RestoreSettings) => void;
}

/** The new DB instance's identifier and every optional setting of the restore, sent once by "Restore DB snapshot". */
export function DbRestoreForm({
  connection,
  snapshot,
  pending,
  failure,
  unavailable,
  onTry,
  onRestore,
}: DbRestoreFormProps) {
  const navigate = useNavigate();
  const { engineOrigin } = connection;
  const [stored, setForm] = useState<RestoreForm>(RESTORE_START);
  const [tried, setTried] = useState(false);
  const idRef = useRef<InputProps.Ref>(null);
  const tagsRef = useRef<TagsFieldRef>(null);
  const failureRef = useRef<AlertProps.Ref>(null);

  // A failure takes the focus when it is shown, so a screen reader reads it at once.
  useEffect(() => {
    if (failure !== undefined) failureRef.current?.focus();
  }, [failure]);

  const version = useRestoreVersion(engineOrigin, snapshot);
  const options = useRestoreOptions(engineOrigin, snapshot);
  const defaultVpc = useDefaultVpc(engineOrigin, true);

  // What the snapshot's engine and version are called, or the snapshot itself when it names no exact version.
  const { engine, engineVersion } = snapshot;
  const exact = engine !== undefined && engineVersion !== undefined;
  const parent = exact ? (engineText(engine, engineVersion) ?? '') : `DB snapshot ${snapshot.id}`;

  const group = stored.subnetGroup;
  const placed = group === undefined ? parent : `${parent} in ${group.name}`;
  const rows = options.data;
  const settled = !options.loading;
  const zones = rows === undefined ? [] : restoreZones(rows, group);
  const networkTypes = rows === undefined ? [] : restoreNetworkTypes(rows, group);
  const multiAz = rows !== undefined && supportsMultiAz(rows, snapshot);
  const vpcId =
    group !== undefined ? (group.vpcId ?? null) : defaultVpc.loading ? undefined : (defaultVpc.data ?? null);
  const form = fittingForm(stored, {
    vpcId,
    zones: settled ? zones : undefined,
    networkTypes: settled ? networkTypes : undefined,
    multiAz: settled ? multiAz : undefined,
  });
  if (form !== stored) setForm(form);

  const change = useCallback((update: Partial<RestoreForm>) => {
    setForm((current) => ({ ...current, ...update }));
  }, []);

  const optionsGate = (lacking: string | undefined) => gateOf(options, 'DB instance options', lacking);
  const versionGate = (things: string, known: boolean) =>
    gateOf(version, 'engine version details', known ? undefined : noneFor(things, parent));
  const groupsLacking = vpcId === null ? noneFor('security groups', group?.name ?? 'the default VPC') : undefined;
  const securityGate =
    group === undefined
      ? gateOf(defaultVpc, 'default VPC', groupsLacking)
      : groupsLacking === undefined
        ? undefined
        : { reason: groupsLacking };
  const zoneGate =
    form.multiAz === true
      ? { reason: 'Leave the Availability Zone unset for Multi-AZ.' }
      : optionsGate(zones.length > 0 ? undefined : noneFor('Availability Zones', placed));
  let multiAzLacking: string | undefined;
  if (!exact) {
    multiAzLacking = noneFor('Multi-AZ options', parent);
  } else if (!multiAz) {
    multiAzLacking = 'No matching option lists Multi-AZ support for this snapshot.';
  }

  const { family, major, certificateIds = [] } = version.data ?? {};
  const idError = restoreIdentifierError(form.identifier);
  const tags = checkTagRows(form.tags);

  let restoreReason: string | undefined;
  if (unavailable) {
    restoreReason = `The emulator does not implement ${RESTORE_OPERATIONS.restore}.`;
  } else if (vpcId === undefined && form.securityGroups.length > 0) {
    restoreReason = 'Wait while the chosen security groups are checked against the default VPC.';
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (pending || restoreReason !== undefined) return;
    setTried(true);
    onTry();
    if (idError !== undefined) {
      idRef.current?.focus();
    } else if (tags.firstInvalid !== undefined) {
      tagsRef.current?.focusKey(tags.firstInvalid);
    } else {
      onRestore(form.identifier, restoreSettings(form, tags.tags));
    }
  };

  // "Cancel" leaves at once while nothing differs from the opening state; otherwise it asks (`aws-area.md`, entry 5).
  const [asking, setAsking] = useState(false);
  const cancelRef = useRef<ButtonProps.Ref>(null);
  const [kept, setKept] = useState(0);
  useEffect(() => {
    if (kept > 0) cancelRef.current?.focus();
  }, [kept]);
  const handleCancel = () => {
    if (restoreDiffers(form)) {
      setAsking(true);
    } else {
      void navigate(DB_SNAPSHOTS_PATH);
    }
  };
  const handleDiscardAnswer = (answer: DiscardAnswer) => {
    setAsking(false);
    if (answer === 'discard') {
      void navigate(DB_SNAPSHOTS_PATH);
    } else {
      setKept((count) => count + 1);
    }
  };

  return (
    <>
      <form onSubmit={handleSubmit} noValidate>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button ref={cancelRef} variant="link" formAction="none" onClick={handleCancel}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={pending}
                loadingText={PENDING}
                disabled={restoreReason !== undefined}
                {...(restoreReason === undefined ? {} : { disabledReason: restoreReason })}
              >
                {pending ? PENDING : RESTORE_DB_SNAPSHOT_TITLE}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">New DB instance</Header>}>
              <IdentifierField
                label={RESTORE_ID_LABEL}
                inputRef={idRef}
                value={form.identifier}
                error={tried ? idError : undefined}
                onChange={(identifier) => change({ identifier })}
              />
            </Container>
            <Container header={<Header variant="h2">Placement</Header>}>
              <SpaceBetween size="l">
                <RestoreChoiceField
                  connection={connection}
                  label="DB subnet group"
                  things="DB subnet groups"
                  source={restoreSubnetGroupChoices(engineOrigin)}
                  value={form.subnetGroup}
                  onChange={(subnetGroup) => change({ subnetGroup })}
                />
                <RestoreChoicesField
                  connection={connection}
                  label="Security groups"
                  things="security groups"
                  none={`No security groups in ${vpcId ?? ''}`}
                  gate={securityGate}
                  source={securityGroupChoices(engineOrigin, vpcId ?? undefined)}
                  value={form.securityGroups}
                  onChange={(securityGroups) => change({ securityGroups })}
                />
                <RestoreFlagField
                  connection={connection}
                  label="Multi-AZ"
                  gate={optionsGate(multiAzLacking)}
                  value={form.multiAz}
                  onChange={(flag) => change({ multiAz: flag })}
                />
                <RestoreChoiceField
                  connection={connection}
                  label="Availability Zone"
                  things="Availability Zones"
                  none={noneFor('Availability Zones', placed)}
                  gate={zoneGate}
                  source={restoreZoneChoices(engineOrigin, zones)}
                  value={form.zone}
                  onChange={(zone) => change({ zone })}
                />
                <RestoreNetworkField
                  connection={connection}
                  label="Network type"
                  gate={optionsGate(networkTypes.length > 0 ? undefined : noneFor('network types', placed))}
                  types={networkTypes}
                  from={parent}
                  value={form.networkType}
                  onChange={(networkType) => change({ networkType })}
                />
                <RestoreFlagField
                  connection={connection}
                  label="Publicly accessible"
                  value={form.publiclyAccessible}
                  onChange={(publiclyAccessible) => change({ publiclyAccessible })}
                />
                <RestoreFlagField
                  connection={connection}
                  label="Customer-owned IP"
                  value={form.customerOwnedIp}
                  onChange={(customerOwnedIp) => change({ customerOwnedIp })}
                />
              </SpaceBetween>
            </Container>
            <Container header={<Header variant="h2">Configuration</Header>}>
              <SpaceBetween size="l">
                <RestoreChoiceField
                  connection={connection}
                  label="DB parameter group"
                  things="DB parameter groups"
                  gate={versionGate('DB parameter groups', family !== undefined)}
                  source={restoreParameterGroupChoices(engineOrigin, family ?? '')}
                  value={form.parameterGroup}
                  onChange={(parameterGroup) => change({ parameterGroup })}
                />
                <RestoreChoiceField
                  connection={connection}
                  label="Option group"
                  things="option groups"
                  gate={versionGate('option groups', major !== undefined)}
                  source={restoreOptionGroupChoices(engineOrigin, engine ?? '', major ?? '')}
                  value={form.optionGroup}
                  onChange={(optionGroup) => change({ optionGroup })}
                />
                <RestoreChoiceField
                  connection={connection}
                  label="CA certificate"
                  things="CA certificates"
                  gate={versionGate('CA certificates', certificateIds.length > 0)}
                  source={restoreCertificateChoices(engineOrigin, { certificateIds })}
                  value={form.certificate}
                  onChange={(certificate) => change({ certificate })}
                />
              </SpaceBetween>
            </Container>
            <Container header={<Header variant="h2">Access and protection</Header>}>
              <SpaceBetween size="l">
                <RestoreFlagField
                  connection={connection}
                  label="IAM database authentication"
                  value={form.iamAuthentication}
                  onChange={(iamAuthentication) => change({ iamAuthentication })}
                />
                <RestoreFlagField
                  connection={connection}
                  label="Deletion protection"
                  description="Deletion protection can prevent deletion of the restored instance."
                  value={form.deletionProtection}
                  onChange={(deletionProtection) => change({ deletionProtection })}
                />
                <RestoreFlagField
                  connection={connection}
                  label="Copy tags to snapshot"
                  value={form.copyTagsToSnapshot}
                  onChange={(copyTagsToSnapshot) => change({ copyTagsToSnapshot })}
                />
                <RestoreFlagField
                  connection={connection}
                  label={MANAGE_PASSWORD}
                  value={form.managePassword}
                  onChange={(managePassword) => change({ managePassword })}
                />
                <RestoreChoiceField
                  connection={connection}
                  label="Master user secret KMS key"
                  description={`A key can be chosen only while ${MANAGE_PASSWORD} is On. Leave the key unset to let the emulator choose it.`}
                  things="KMS keys"
                  lockedBy={form.managePassword === true ? undefined : `On for ${MANAGE_PASSWORD}`}
                  source={restoreKeyChoices(engineOrigin)}
                  value={form.secretKey}
                  onChange={(secretKey) => change({ secretKey })}
                />
              </SpaceBetween>
            </Container>
            <SpaceBetween size="xs">
              <Box variant="p">Leave tags empty to keep the snapshot&apos;s tags. Adding tags replaces that set.</Box>
              <TagsField
                ref={tagsRef}
                numberRemoveButtons
                rows={form.tags}
                errors={tried ? tags.errors : undefined}
                onChange={(rows) => change({ tags: rows })}
              />
            </SpaceBetween>
            {failure !== undefined && (
              <Alert ref={failureRef} type={failure.type} header={failure.header}>
                {failure.content}
              </Alert>
            )}
          </SpaceBetween>
        </Form>
      </form>
      {/* Mounted only while it asks, so nothing of it is in the page before "Cancel" is pressed. */}
      {asking && <DiscardDialog visible onAnswer={handleDiscardAnswer} />}
    </>
  );
}
