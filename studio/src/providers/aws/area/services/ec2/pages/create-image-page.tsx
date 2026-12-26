import Box from '@cloudscape-design/components/box';
import Checkbox from '@cloudscape-design/components/checkbox';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import { ChoiceSelect } from '../../../components/choice-select';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { withValues } from '../../../lib/ec2-client';
import { checkTagRows, type TagRow } from '../../../lib/tag-rows';
import type { ScreenPageProps } from '../../../screens';
import { ImageForm } from '../components/image-form';
import { ImageSourceDevices } from '../components/image-source-devices';
import { createImage, IMAGE_OPERATIONS, type NewImage } from '../image-api';
import { CREATE_IMAGE_TITLE, IMAGES_WORD, MY_IMAGES_PATH } from '../image-format';
import { invalidateCreatedImage } from '../image-queries';
import { deviceChanges, sourceDevices, type DeviceEdit } from '../image-settings';
import { useImageWrite } from '../image-write';
import type { InstanceSource } from '../instance-source-api';
import { instanceSourceChoices } from '../instance-source-queries';

const ACTION = 'Create image';
const CREATING = 'Creating image';

export function CreateImagePage({ connection }: ScreenPageProps) {
  useShowsResources(IMAGES_WORD);
  const { engineOrigin } = connection;
  const flash = usePageFlash();
  const client = useQueryClient();
  const write = useImageWrite(engineOrigin, IMAGE_OPERATIONS.createImage, ACTION);
  const [source, setSource] = useState<InstanceSource>();
  const [edits, setEdits] = useState<Readonly<Record<string, DeviceEdit>>>({});
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [skipReboot, setSkipReboot] = useState(false);
  const [imageTags, setImageTags] = useState<TagRow[]>([]);
  const [snapshotTags, setSnapshotTags] = useState<TagRow[]>([]);
  const [tried, setTried] = useState(false);
  const sourceRef = useRef<SelectProps.Ref>(null);
  const nameRef = useRef<InputProps.Ref>(null);
  const imageTagsRef = useRef<TagsFieldRef>(null);
  const snapshotTagsRef = useRef<TagsFieldRef>(null);

  const { pending } = write;
  const devices = source === undefined ? [] : sourceDevices(source);
  const checkedImageTags = checkTagRows(imageTags);
  const checkedSnapshotTags = checkTagRows(snapshotTags);
  const missingSource = tried && source === undefined;
  const missingName = tried && name === '';
  const changed =
    source !== undefined ||
    name !== '' ||
    description !== '' ||
    skipReboot ||
    imageTags.length > 0 ||
    snapshotTags.length > 0;

  const handleSource = (chosen: InstanceSource | undefined) => {
    if (chosen?.id !== source?.id) setEdits({});
    setSource(chosen);
  };

  const handleSubmit = () => {
    setTried(true);
    if (source === undefined) {
      sourceRef.current?.focus();
      return;
    }
    if (name === '') {
      nameRef.current?.focus();
      return;
    }
    if (checkedImageTags.firstInvalid !== undefined) {
      imageTagsRef.current?.focusKey(checkedImageTags.firstInvalid);
      return;
    }
    if (checkedSnapshotTags.firstInvalid !== undefined) {
      snapshotTagsRef.current?.focusKey(checkedSnapshotTags.firstInvalid);
      return;
    }
    const changes = deviceChanges(devices, edits);
    const image = withValues<NewImage>(
      { instanceId: source.id, name },
      {
        description: description || undefined,
        skipReboot: skipReboot || undefined,
        devices: changes.length > 0 ? changes : undefined,
        imageTags: checkedImageTags.tags.length > 0 ? checkedImageTags.tags : undefined,
        snapshotTags: checkedSnapshotTags.tags.length > 0 ? checkedSnapshotTags.tags : undefined,
      },
    );
    write.send(
      (endpoint, signal) => createImage(endpoint, image, signal),
      (id) => {
        flash.handOver(MY_IMAGES_PATH, [{ type: 'success', content: `Created image ${id}.` }]);
        invalidateCreatedImage(client, source.id);
      },
    );
  };

  return (
    <ImageForm
      title={CREATE_IMAGE_TITLE}
      description="This creates an image and a snapshot of each included volume."
      action={ACTION}
      pendingText={CREATING}
      write={write}
      changed={changed}
      onSubmit={handleSubmit}
    >
      <Container header={<Header variant="h2">Image settings</Header>}>
        <SpaceBetween size="l">
          <FormField label="Source instance" errorText={missingSource ? 'Choose an instance.' : undefined}>
            <ChoiceSelect
              source={instanceSourceChoices(engineOrigin)}
              connection={connection}
              things="instances"
              none="No instances found."
              ariaLabel="Source instance"
              placeholder="Choose an instance"
              triggerVariant="option"
              selectRef={sourceRef}
              invalid={missingSource}
              held={pending ? CREATING : undefined}
              value={source}
              onChange={handleSource}
            />
          </FormField>
          <FormField label="Name" errorText={missingName ? 'Enter a name.' : undefined}>
            <Input ref={nameRef} value={name} disabled={pending} onChange={({ detail }) => setName(detail.value)} />
          </FormField>
          <FormField label="Description - optional">
            <Input value={description} disabled={pending} onChange={({ detail }) => setDescription(detail.value)} />
          </FormField>
          <Checkbox
            checked={skipReboot}
            disabled={pending}
            description="By default, the emulator reboots a running instance when creating an image."
            onChange={({ detail }) => setSkipReboot(detail.checked)}
          >
            Skip reboot
          </Checkbox>
        </SpaceBetween>
      </Container>
      <Container
        header={
          <Header variant="h2" description="Every attached disk is included unless you exclude it.">
            Devices
          </Header>
        }
      >
        {devices.length > 0 ? (
          <ImageSourceDevices
            devices={devices}
            edits={edits}
            disabled={pending}
            onChange={(key, edit) => setEdits((current) => ({ ...current, [key]: edit }))}
          />
        ) : (
          <Box color="text-body-secondary">
            {source === undefined ? 'Choose an instance first.' : 'This instance has no attached devices.'}
          </Box>
        )}
      </Container>
      <TagsField
        ref={imageTagsRef}
        header="Image tags - optional"
        addButtonText="Add image tag"
        rows={imageTags}
        onChange={setImageTags}
        errors={tried ? checkedImageTags.errors : undefined}
        disabled={pending}
      />
      <TagsField
        ref={snapshotTagsRef}
        header="Snapshot tags - optional"
        addButtonText="Add snapshot tag"
        rows={snapshotTags}
        onChange={setSnapshotTags}
        errors={tried ? checkedSnapshotTags.errors : undefined}
        disabled={pending}
      />
    </ImageForm>
  );
}
