import Alert from '@cloudscape-design/components/alert';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Checkbox from '@cloudscape-design/components/checkbox';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import { DiscardDialog, type DiscardAnswer } from '../../../components/discard-dialog';
import { actionFailureItem, readFailureState, useAnnouncer } from '../../../components/failure-states';
import { kmsKeyChoices } from '../../../components/kms-key-choices';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { useAvailabilityZones } from '../../../components/use-availability-zones';
import { failureOf } from '../../../components/use-token-listing';
import { withValues } from '../../../lib/ec2-client';
import { checkTagRows, type TagRow } from '../../../lib/tag-rows';
import type { ScreenPageProps } from '../../../screens';
import { useVolumeChoice } from '../components/volume-choice-check';
import { VolumeOptionalField } from '../components/volume-optional-choice';
import { volumeOutage } from '../components/volume-outage';
import {
  PreviousChoiceCheck,
  previousChoiceMissing,
  VolumeClearedChoices,
  VolumeCreateOutage,
  VolumeFieldFailure,
  VolumeFieldReason,
} from '../components/volume-read-failure';
import { VOLUME_OPERATIONS, type NewVolume } from '../volume-api';
import { VOLUMES_PATH, VOLUMES_WORD, volumeHref } from '../volume-format';
import {
  changeVolumeType,
  checkVolumeSettings,
  DEFAULT_VOLUME_SETTINGS,
  rangeText,
  sizeConstraint,
  VOLUME_TYPE_OPTIONS,
  volumeRules,
  type VolumeType,
} from '../volume-form';
import { useCreateVolume, useRefreshVolumeData, volumeSnapshotChoices } from '../volume-queries';

const ZONE = 'Availability Zone';
const ZONES = 'Availability Zones';
const CONNECT = 'Connect to the emulator to create a volume.';
const UNCHECKED = 'The previous choices must be checked before a volume is created.';

export function CreateVolumePage({ connection }: ScreenPageProps) {
  useShowsResources(VOLUMES_WORD);
  const zoneOutage = volumeOutage(connection, ZONES);
  const endpoint = zoneOutage === undefined ? connection.engineOrigin : undefined;
  // Each connection lost or regained begins a visit, even at the same engine origin. What is typed outlives it; the
  // reads, a pending creation and its result do not, and a choice from the emulator is checked again.
  const [visit, setVisit] = useState({ endpoint, count: 0 });
  const navigate = useNavigate();
  const flash = usePageFlash();
  const refresh = useRefreshVolumeData();
  const create = useCreateVolume(endpoint);
  const zones = useAvailabilityZones(endpoint);
  const zoneFailure = zones.failure && readFailureState(zones.failure, connection, ZONES);
  const zoneNotImplemented = zones.failure?.kind === 'not-implemented' ? zoneFailure : undefined;
  const zoneReason = zoneOutage ?? zoneNotImplemented;
  let zoneStatus: NonNullable<SelectProps['statusType']> = 'finished';
  if (zoneFailure !== undefined) zoneStatus = 'error';
  else if (zones.loading && endpoint !== undefined) zoneStatus = 'loading';
  const [zone, setZone] = useState<string>();
  const [zoneMissing, setZoneMissing] = useState(false);
  const [settings, setSettings] = useState(DEFAULT_VOLUME_SETTINGS);
  const snapshotSource = volumeSnapshotChoices(endpoint);
  const snapshotChoice = useVolumeChoice(snapshotSource, visit.count);
  const [encrypted, setEncrypted] = useState(false);
  const kmsKeySource = kmsKeyChoices(endpoint);
  const kmsKeyChoice = useVolumeChoice(kmsKeySource, visit.count);
  const [tags, setTags] = useState<TagRow[]>([]);
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [failure, setFailure] = useState<FlashItem>();
  const [asking, setAsking] = useState(false);
  const [kept, setKept] = useState(0);
  const [seenMissing, setSeenMissing] = useState('');
  const [announcement, announce] = useAnnouncer();
  const sending = useRef<AbortController>(undefined);
  const cancelRef = useRef<ButtonProps.Ref>(null);
  const zoneRef = useRef<SelectProps.Ref>(null);
  const typeRef = useRef<SelectProps.Ref>(null);
  const iopsRef = useRef<InputProps.Ref>(null);
  const throughputRef = useRef<InputProps.Ref>(null);
  const tagsRef = useRef<TagsFieldRef>(null);
  const sizeRef = useRef<InputProps.Ref>(null);

  if (visit.endpoint !== endpoint) {
    setVisit({ endpoint, count: visit.count + 1 });
    zones.retry();
    setTried(false);
    setPending(false);
    setUnavailable(false);
    setFailure(undefined);
  } else if (zone !== undefined && zones.zones !== undefined && !zones.zones.includes(zone)) {
    setZone(undefined);
    setZoneMissing(true);
  }

  useLayoutEffect(
    () => () => {
      sending.current?.abort();
      sending.current = undefined;
    },
    [visit.count],
  );

  useEffect(() => {
    if (kept > 0) cancelRef.current?.focus();
  }, [kept]);

  const options = (zones.zones ?? []).map((name) =>
    withValues<SelectProps.Option>(
      { value: name, label: name },
      {
        description: zones.zoneDetails?.find((zone) => zone.name === name)?.id,
      },
    ),
  );
  const selected = options.find(({ value }) => value === zone);
  const zoneUnchecked = zone !== undefined && selected === undefined;
  const unchecked = zoneUnchecked || !snapshotChoice.ready || !kmsKeyChoice.ready;
  // The details of a snapshot not checked yet may be out of date.
  const snapshot = snapshotChoice.ready ? snapshotChoice.value : undefined;
  const selectedType = VOLUME_TYPE_OPTIONS.find(({ value }) => value === settings.type) ?? null;
  const { errors, values } = checkVolumeSettings(settings, snapshot?.size);
  const checkedTags = checkTagRows(tags);
  const rules = volumeRules(settings.type);
  const mayInheritSize =
    snapshot?.size !== undefined && snapshot.size >= rules.size[0] && snapshot.size <= rules.size[1];
  // Said again by the actions: on a narrow screen the fields are far above them, and "Create volume" stays enabled.
  const cleared: string[] = [];
  if (zoneMissing) cleared.push(`${previousChoiceMissing(ZONE)} Choose another one.`);
  if (snapshotChoice.missing) {
    const next =
      settings.size.trim() === ''
        ? 'Enter a size to create an empty volume, or choose another snapshot.'
        : 'Unless you choose another one, the new volume will be empty.';
    cleared.push(`${previousChoiceMissing('snapshot')} ${next}`);
  }
  if (kmsKeyChoice.missing) {
    cleared.push(`${previousChoiceMissing('KMS key')} Unless you choose another one, no key is sent.`);
  }
  // Announced when a choice is cleared, not each time an entry in the size changes what follows from it.
  const missing = [zoneMissing && 'zone', snapshotChoice.missing && 'snapshot', kmsKeyChoice.missing && 'key']
    .filter(Boolean)
    .join(' ');
  if (missing !== seenMissing) {
    setSeenMissing(missing);
    if (missing !== '') announce(cleared.join(' '));
  }
  let submitReason: string | undefined;
  if (zoneOutage !== undefined) submitReason = CONNECT;
  else if (unchecked && !unavailable && zoneNotImplemented === undefined) submitReason = UNCHECKED;
  const dirty =
    zone !== undefined ||
    settings.type !== DEFAULT_VOLUME_SETTINGS.type ||
    settings.size !== '' ||
    settings.iops !== '' ||
    settings.throughput !== '' ||
    snapshotChoice.value !== undefined ||
    encrypted ||
    tags.length !== 0;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending.current !== undefined || asking || unavailable || unchecked) return;
    if (zoneNotImplemented !== undefined || endpoint === undefined) return;

    setTried(true);
    if (selected === undefined || zone === undefined) {
      zoneRef.current?.focus();
      return;
    }
    const fields = [
      { error: errors.type, ref: typeRef },
      { error: errors.size, ref: sizeRef },
      { error: errors.iops, ref: iopsRef },
      { error: errors.throughput, ref: throughputRef },
    ];
    const invalidField = fields.find(({ error }) => error !== undefined)?.ref;
    if (invalidField !== undefined) {
      invalidField.current?.focus();
      return;
    }
    if (checkedTags.firstInvalid !== undefined) {
      tagsRef.current?.focusKey(checkedTags.firstInvalid);
      return;
    }

    setFailure(undefined);
    const controller = new AbortController();
    const { signal } = controller;
    sending.current = controller;
    setPending(true);
    try {
      const id = await create(
        withValues<NewVolume>(
          { zone, type: values.type },
          {
            size: values.size,
            iops: values.iops,
            throughput: values.throughput,
            snapshotId: snapshot?.id,
            encrypted: encrypted ? true : undefined,
            kmsKeyId: kmsKeyChoice.value?.arn,
            tags: checkedTags.tags.length > 0 ? checkedTags.tags : undefined,
          },
        ),
        signal,
      );
      if (signal.aborted) return;
      flash.handOver(volumeHref(id), [{ type: 'success', content: `Volume ${id} created.` }]);
      refresh(id);
    } catch (error) {
      if (signal.aborted) return;
      sending.current = undefined;
      setPending(false);
      const reason = failureOf(error, VOLUME_OPERATIONS.createVolume);
      setFailure(actionFailureItem(reason, 'Creating volume', endpoint));
      setUnavailable(reason.kind === 'not-implemented');
    }
  };

  const handleCancel = () => {
    if (sending.current !== undefined) return;
    if (dirty) {
      setAsking(true);
    } else {
      void navigate(VOLUMES_PATH);
    }
  };

  const handleDiscardAnswer = (answer: DiscardAnswer) => {
    setAsking(false);
    if (answer === 'discard') {
      void navigate(VOLUMES_PATH);
    } else {
      setKept((count) => count + 1);
    }
  };

  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="Choose the zone where you will attach this volume.">
        Create volume
      </Header>
      {zoneOutage !== undefined && <VolumeCreateOutage state={zoneOutage} reason={CONNECT} />}
      {failure !== undefined && (
        <Alert type={failure.type} header={failure.header}>
          {failure.content}
        </Alert>
      )}
      <form noValidate onSubmit={(event) => void handleSubmit(event)}>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button ref={cancelRef} variant="link" formAction="none" disabled={pending} onClick={handleCancel}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={pending}
                loadingText="Creating volume"
                disabled={unavailable || unchecked || zoneNotImplemented !== undefined || endpoint === undefined}
                {...(submitReason !== undefined && { disabledReason: submitReason })}
              >
                Create volume
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Volume settings</Header>}>
              <SpaceBetween size="l">
                <SpaceBetween size="xs">
                  <FormField
                    label={ZONE}
                    errorText={tried && selected === undefined ? 'Choose an Availability Zone.' : undefined}
                    constraintText={zoneReason && <VolumeFieldReason state={zoneReason} />}
                    warningText={zoneOutage === undefined && zoneMissing ? previousChoiceMissing(ZONE) : undefined}
                  >
                    <Select
                      ref={zoneRef}
                      selectedOption={selected ?? (zone === undefined ? null : { value: zone, label: zone })}
                      options={options}
                      placeholder="Choose an Availability Zone"
                      loadingText="Loading Availability Zones"
                      empty="No Availability Zones"
                      errorText={`The ${ZONES} could not be read.`}
                      statusType={zoneStatus}
                      onChange={({ detail }) => {
                        setZone(detail.selectedOption.value);
                        setZoneMissing(false);
                      }}
                      disabled={pending || zoneNotImplemented !== undefined || endpoint === undefined}
                    />
                  </FormField>
                  <PreviousChoiceCheck thing={ZONE} checking={zoneUnchecked && zoneStatus === 'loading'} />
                  {zoneFailure !== undefined && zoneNotImplemented === undefined && (
                    <VolumeFieldFailure state={zoneFailure} thing={ZONES} onRetry={zones.retry} />
                  )}
                </SpaceBetween>
                <FormField label="Volume type" errorText={errors.type}>
                  <Select
                    ref={typeRef}
                    selectedOption={selectedType}
                    options={VOLUME_TYPE_OPTIONS}
                    disabled={pending}
                    invalid={errors.type !== undefined}
                    onChange={({ detail }) => {
                      const type = detail.selectedOption.value as VolumeType;
                      setSettings((current) => changeVolumeType(current, type));
                    }}
                  />
                </FormField>
                <VolumeOptionalField
                  key={`snapshot ${visit.count}`}
                  label="Snapshot - optional"
                  ariaLabel="Snapshot"
                  thing="snapshot"
                  things="snapshots"
                  fixed="No snapshot"
                  fixedDescription="The volume starts empty."
                  source={snapshotSource}
                  connection={connection}
                  choice={snapshotChoice}
                  held={pending ? 'Creating volume' : undefined}
                />
                <FormField
                  label={mayInheritSize ? 'Size (GiB) - optional' : 'Size (GiB)'}
                  constraintText={sizeConstraint(settings.type, snapshot?.size)}
                  errorText={tried ? errors.size : undefined}
                >
                  <Input
                    ref={sizeRef}
                    value={settings.size}
                    inputMode="numeric"
                    disabled={pending}
                    onChange={({ detail }) => setSettings((current) => ({ ...current, size: detail.value }))}
                  />
                </FormField>
                {rules.iops !== undefined && (
                  <FormField
                    label={rules.iops.required ? 'IOPS' : 'IOPS - optional'}
                    constraintText={`Enter a whole number from ${rangeText(rules.iops.range)}.`}
                    errorText={tried ? errors.iops : undefined}
                  >
                    <Input
                      ref={iopsRef}
                      value={settings.iops}
                      inputMode="numeric"
                      disabled={pending}
                      onChange={({ detail }) => setSettings((current) => ({ ...current, iops: detail.value }))}
                    />
                  </FormField>
                )}
                {rules.throughput !== undefined && (
                  <FormField
                    label="Throughput (MiB/s) - optional"
                    constraintText={`Enter a whole number from ${rangeText(rules.throughput)}.`}
                    errorText={tried ? errors.throughput : undefined}
                  >
                    <Input
                      ref={throughputRef}
                      value={settings.throughput}
                      inputMode="numeric"
                      disabled={pending}
                      onChange={({ detail }) => setSettings((current) => ({ ...current, throughput: detail.value }))}
                    />
                  </FormField>
                )}
              </SpaceBetween>
            </Container>
            <Container header={<Header variant="h2">Encryption</Header>}>
              <SpaceBetween size="l">
                <Checkbox
                  checked={encrypted}
                  description="The emulator reports the volume as encrypted."
                  disabled={pending}
                  onChange={({ detail }) => {
                    setEncrypted(detail.checked);
                    if (!detail.checked) kmsKeyChoice.choose(undefined);
                  }}
                >
                  Encrypt the volume
                </Checkbox>
                {encrypted && (
                  <VolumeOptionalField
                    key={`kms-key ${visit.count}`}
                    label="KMS key"
                    ariaLabel="KMS key"
                    thing="KMS key"
                    things="KMS keys"
                    fixed="Chosen by the emulator"
                    fixedDescription="No key is sent. The emulator reports the volume as encrypted, with no key."
                    source={kmsKeySource}
                    connection={connection}
                    choice={kmsKeyChoice}
                    held={pending ? 'Creating volume' : undefined}
                  />
                )}
              </SpaceBetween>
            </Container>
            <TagsField
              ref={tagsRef}
              rows={tags}
              onChange={setTags}
              errors={tried ? checkedTags.errors : undefined}
              disabled={pending}
            />
            {zoneOutage === undefined && cleared.length > 0 && <VolumeClearedChoices lines={cleared} />}
          </SpaceBetween>
        </Form>
      </form>
      {announcement}
      {asking && <DiscardDialog visible onAnswer={handleDiscardAnswer} />}
    </SpaceBetween>
  );
}
