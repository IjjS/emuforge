import Box from '@cloudscape-design/components/box';
import Checkbox from '@cloudscape-design/components/checkbox';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import FormField from '@cloudscape-design/components/form-field';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { ValueText } from '../../../components/value-text';
import { NONE } from '../format';
import { DELETION_OPTIONS, NO_DEVICE_EDIT, type DeviceEdit, type SourceDevice } from '../image-settings';
import { ImageOptionSelect } from './image-option-select';

interface ImageSourceDevicesProps {
  devices: readonly SourceDevice[];
  edits: Readonly<Record<string, DeviceEdit>>;
  disabled: boolean;
  onChange: (key: string, edit: DeviceEdit) => void;
}

/** The disks attached to the source instance, each with what the image does with it. */
export function ImageSourceDevices({ devices, edits, disabled, onChange }: ImageSourceDevicesProps) {
  return (
    <SpaceBetween size="l">
      {devices.map(({ key, device, volumeId, root, canExclude }) => {
        const edit = edits[key] ?? NO_DEVICE_EDIT;
        const name = device ?? NONE;
        return (
          <div key={key} role="group" aria-label={root ? `${name}, root device` : name}>
            <SpaceBetween size="xs">
              <div>
                <Box variant="h3">
                  <ValueText kind="address" value={name} />
                  {root && ' (root device)'}
                </Box>
                <Box color="text-body-secondary">
                  <ValueText kind="name" value={volumeId} none="No volume ID was returned." />
                </Box>
              </div>
              {device !== undefined && (
                <ColumnLayout columns={2}>
                  {canExclude ? (
                    <Checkbox
                      checked={edit.exclude}
                      disabled={disabled}
                      description="Leave this disk out of the image. No snapshot of it is created."
                      onChange={({ detail }) => onChange(key, { ...edit, exclude: detail.checked })}
                    >
                      Exclude device
                    </Checkbox>
                  ) : (
                    <Box>
                      {root
                        ? 'The root device is always included.'
                        : 'The emulator named no root device, so every disk is included.'}
                    </Box>
                  )}
                  {!edit.exclude && (
                    <FormField label="When a launched instance terminates - optional">
                      <ImageOptionSelect
                        options={DELETION_OPTIONS}
                        value={edit.deletion}
                        disabled={disabled}
                        onChange={(deletion) => onChange(key, { ...edit, deletion })}
                      />
                    </FormField>
                  )}
                </ColumnLayout>
              )}
            </SpaceBetween>
          </div>
        );
      })}
    </SpaceBetween>
  );
}
