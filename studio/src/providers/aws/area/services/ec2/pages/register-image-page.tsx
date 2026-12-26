import Box from '@cloudscape-design/components/box';
import Checkbox from '@cloudscape-design/components/checkbox';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import type { ScreenPageProps } from '../../../screens';
import { Ec2ReadSelect } from '../components/ec2-read-choice';
import { ImageForm } from '../components/image-form';
import { ImageOptionSelect } from '../components/image-option-select';
import { IMAGE_OPERATIONS, registerImage } from '../image-api';
import { IMAGES_WORD, MY_IMAGES_PATH, REGISTER_IMAGE_TITLE } from '../image-format';
import { invalidateImages } from '../image-queries';
import {
  ARCHITECTURE_OPTIONS,
  BOOT_MODE_OPTIONS,
  checkRegistration,
  DELETION_OPTIONS,
  IMAGE_DESCRIPTION_RULE,
  IMAGE_NAME_RULE,
  NEW_REGISTRATION,
  registrationChanged,
  ROOT_VOLUME_TYPE_OPTIONS,
  VIRTUALIZATION_OPTIONS,
  type RegistrationSettings,
  type RootType,
} from '../image-settings';
import { imageSnapshotChoices } from '../image-snapshot-choices';
import { useImageWrite } from '../image-write';

const REGISTERING = 'Registering image';

const ROOT_TYPES: { value: RootType; label: string; description: string }[] = [
  { value: 'instance-store', label: 'Instance store', description: 'Send no block device mapping.' },
  { value: 'ebs', label: 'EBS', description: 'Send one EBS mapping for the root device name.' },
];

/** The settings that hold one value or none. */
const SUPPORT = [
  { setting: 'ena', label: 'ENA support', description: 'Send true for elastic network adapter support.' },
  { setting: 'sriov', label: 'Simple SR-IOV support', description: 'Set SR-IOV network support to simple.' },
  { setting: 'imds', label: 'IMDSv2 support', description: 'Set instance metadata service support to v2.0.' },
  { setting: 'tpm', label: 'TPM support', description: 'Set Trusted Platform Module support to v2.0.' },
] as const;

export function RegisterImagePage({ connection }: ScreenPageProps) {
  useShowsResources(IMAGES_WORD);
  const { engineOrigin } = connection;
  const flash = usePageFlash();
  const client = useQueryClient();
  const write = useImageWrite(engineOrigin, IMAGE_OPERATIONS.registerImage, REGISTER_IMAGE_TITLE);
  const [settings, setSettings] = useState<RegistrationSettings>(NEW_REGISTRATION);
  const [tried, setTried] = useState(false);
  const nameRef = useRef<InputProps.Ref>(null);
  const descriptionRef = useRef<InputProps.Ref>(null);
  const rootRef = useRef<InputProps.Ref>(null);
  const sizeRef = useRef<InputProps.Ref>(null);
  const tagsRef = useRef<TagsFieldRef>(null);

  const { pending } = write;
  const { errors, tags, image } = checkRegistration(settings);
  const shown = tried ? errors : {};
  const change = (changes: Partial<RegistrationSettings>) => setSettings((current) => ({ ...current, ...changes }));

  const handleSubmit = () => {
    setTried(true);
    const invalid = [
      { error: errors.name, ref: nameRef },
      { error: errors.description, ref: descriptionRef },
      { error: errors.rootDeviceName, ref: rootRef },
      { error: errors.size, ref: sizeRef },
    ].find(({ error }) => error !== undefined);
    if (invalid !== undefined) {
      invalid.ref.current?.focus();
      return;
    }
    if (tags.firstInvalid !== undefined) {
      tagsRef.current?.focusKey(tags.firstInvalid);
      return;
    }
    write.send(
      (endpoint, signal) => registerImage(endpoint, image, signal),
      (id) => {
        flash.handOver(MY_IMAGES_PATH, [{ type: 'success', content: `Registered image ${id}.` }]);
        invalidateImages(client);
      },
    );
  };

  return (
    <ImageForm
      title={REGISTER_IMAGE_TITLE}
      description="Define an image by its root device. To copy an instance’s disks, create an image from the instance."
      action={REGISTER_IMAGE_TITLE}
      pendingText={REGISTERING}
      write={write}
      changed={registrationChanged(settings)}
      onSubmit={handleSubmit}
    >
      <Container header={<Header variant="h2">Image settings</Header>}>
        <SpaceBetween size="l">
          <FormField label="Name" constraintText={IMAGE_NAME_RULE} errorText={shown.name}>
            <Input
              ref={nameRef}
              value={settings.name}
              disabled={pending}
              onChange={({ detail }) => change({ name: detail.value })}
            />
          </FormField>
          <FormField
            label="Description - optional"
            constraintText={IMAGE_DESCRIPTION_RULE}
            errorText={shown.description}
          >
            <Input
              ref={descriptionRef}
              value={settings.description}
              disabled={pending}
              onChange={({ detail }) => change({ description: detail.value })}
            />
          </FormField>
          <FormField label="Architecture - optional">
            <ImageOptionSelect
              options={ARCHITECTURE_OPTIONS}
              value={settings.architecture}
              disabled={pending}
              onChange={(architecture) => change({ architecture })}
            />
          </FormField>
        </SpaceBetween>
      </Container>
      <Container
        header={
          <Header
            variant="h2"
            description="Enter a root device name. For an EBS root volume, choose a snapshot or enter a size."
          >
            Root device
          </Header>
        }
      >
        <SpaceBetween size="l">
          <FormField label="Root device name" errorText={shown.rootDeviceName}>
            <Input
              ref={rootRef}
              value={settings.rootDeviceName}
              placeholder="/dev/xvda"
              disabled={pending}
              onChange={({ detail }) => change({ rootDeviceName: detail.value })}
            />
          </FormField>
          <div>
            <FormField label="Root device type">
              <RadioGroup
                value={settings.rootType}
                items={ROOT_TYPES.map((item) => ({ ...item, disabled: pending }))}
                onChange={({ detail }) => change({ rootType: detail.value as RootType })}
              />
            </FormField>
            {/* Hidden, not removed: snapshots answered with 501 stay unavailable when EBS is chosen again. */}
            <div hidden={settings.rootType !== 'ebs'}>
              <Box padding={{ top: 'l' }}>
                <SpaceBetween size="l">
                  <FormField label="Snapshot">
                    <Ec2ReadSelect
                      source={imageSnapshotChoices(engineOrigin)}
                      connection={connection}
                      things="snapshots"
                      none="No snapshots found."
                      ariaLabel="Snapshot"
                      fixed="No snapshot"
                      fixedDescription="Leave the snapshot out of the request and enter a size."
                      triggerVariant="option"
                      held={pending ? REGISTERING : undefined}
                      value={settings.snapshot}
                      onChange={(snapshot) => change({ snapshot })}
                    />
                  </FormField>
                  <FormField
                    label={settings.snapshot === undefined ? 'Size (GiB)' : 'Size (GiB) - optional'}
                    constraintText={
                      settings.snapshot === undefined
                        ? 'Enter a whole number.'
                        : 'Enter a whole number. Leave size empty to use the snapshot size.'
                    }
                    errorText={shown.size}
                  >
                    <Input
                      ref={sizeRef}
                      value={settings.size}
                      inputMode="numeric"
                      disabled={pending}
                      onChange={({ detail }) => change({ size: detail.value })}
                    />
                  </FormField>
                  <FormField label="Volume type - optional">
                    <ImageOptionSelect
                      options={ROOT_VOLUME_TYPE_OPTIONS}
                      value={settings.volumeType}
                      disabled={pending}
                      onChange={(volumeType) => change({ volumeType })}
                    />
                  </FormField>
                  <FormField label="When a launched instance terminates - optional">
                    <ImageOptionSelect
                      options={DELETION_OPTIONS}
                      value={settings.deletion}
                      disabled={pending}
                      onChange={(deletion) => change({ deletion })}
                    />
                  </FormField>
                </SpaceBetween>
              </Box>
            </div>
          </div>
        </SpaceBetween>
      </Container>
      <Container
        header={
          <Header variant="h2" description="Anything you leave unset or clear is not sent.">
            Launch support - optional
          </Header>
        }
      >
        <SpaceBetween size="l">
          <FormField label="Virtualization type">
            <ImageOptionSelect
              options={VIRTUALIZATION_OPTIONS}
              value={settings.virtualization}
              disabled={pending}
              onChange={(virtualization) => change({ virtualization })}
            />
          </FormField>
          <FormField label="Boot mode">
            <ImageOptionSelect
              options={BOOT_MODE_OPTIONS}
              value={settings.bootMode}
              disabled={pending}
              onChange={(bootMode) => change({ bootMode })}
            />
          </FormField>
          {SUPPORT.map(({ setting, label, description }) => (
            <Checkbox
              key={setting}
              checked={settings[setting]}
              description={description}
              disabled={pending}
              onChange={({ detail }) => change({ [setting]: detail.checked })}
            >
              {label}
            </Checkbox>
          ))}
        </SpaceBetween>
      </Container>
      <TagsField
        ref={tagsRef}
        header="Image tags - optional"
        rows={settings.tags}
        onChange={(rows) => change({ tags: rows })}
        errors={tried ? tags.errors : undefined}
        disabled={pending}
      />
    </ImageForm>
  );
}
