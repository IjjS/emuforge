import FileUpload, { type FileUploadProps } from '@cloudscape-design/components/file-upload';
import FormField from '@cloudscape-design/components/form-field';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useImperativeHandle, useRef, type Ref } from 'react';

import { PACKAGE_FILES, type PreparedFiles } from './use-prepared-package';

export interface PackageFieldsRef {
  /** Focuses the first field without a usable file. */
  focusInvalid: () => void;
}

/** The two binary files prepared outside Studio. Only their names and sizes are ever shown. */
export function PackageFields({
  prepared,
  disabled,
  ref,
}: {
  prepared: PreparedFiles;
  disabled: boolean;
  ref?: Ref<PackageFieldsRef> | undefined;
}) {
  const importToken = useRef<FileUploadProps.Ref>(null);
  const wrappedMaterial = useRef<FileUploadProps.Ref>(null);
  const { files } = prepared;
  useImperativeHandle(
    ref,
    () => ({
      focusInvalid: () => (files.importToken?.size ? wrappedMaterial : importToken).current?.focus(),
    }),
    [files.importToken],
  );
  const fields = { importToken, wrappedMaterial };

  return (
    // A fieldset makes the file controls unavailable while the import is in flight; it has no look of its own.
    <fieldset disabled={disabled} style={{ border: 0, margin: 0, padding: 0, minInlineSize: 0 }}>
      <SpaceBetween size="m">
        {PACKAGE_FILES.map(({ name, label }) => {
          const file = files[name];
          return (
            <FormField key={name} label={label} constraintText="One binary file." errorText={prepared.errors[name]}>
              <FileUpload
                ref={fields[name]}
                value={file === undefined ? [] : [file]}
                showFileSize
                onChange={({ detail }) => prepared.choose(name, detail.value.at(-1))}
                i18nStrings={{
                  uploadButtonText: () => `Choose ${label.toLowerCase()}`,
                  dropzoneText: () => `Drop the ${label.toLowerCase()} file to choose it`,
                  removeFileAriaLabel: () => `Remove ${label.toLowerCase()}`,
                  limitShowFewer: 'Show fewer files',
                  limitShowMore: 'Show more files',
                  errorIconAriaLabel: 'Error',
                  warningIconAriaLabel: 'Warning',
                }}
              />
            </FormField>
          );
        })}
      </SpaceBetween>
    </fieldset>
  );
}
