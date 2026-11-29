import FileUpload, { type FileUploadProps } from '@cloudscape-design/components/file-upload';
import FormField from '@cloudscape-design/components/form-field';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import type { ReactNode, Ref } from 'react';

import type { SecretDraft } from './secret-draft';

export function SecretValueFields({
  value,
  disabled,
  onChange,
  generate,
  error,
  textRef,
  fileRef,
}: {
  value: SecretDraft;
  disabled: boolean;
  onChange: (value: SecretDraft) => void;
  generate?: ReactNode;
  /** The message of the value, shown beside it. */
  error?: string | undefined;
  textRef?: Ref<TextareaProps.Ref>;
  fileRef?: Ref<FileUploadProps.Ref>;
}) {
  return (
    <SpaceBetween size="m">
      <FormField label="Value type">
        <RadioGroup
          value={value.format}
          readOnly={disabled}
          items={[
            { value: 'string', label: 'String' },
            { value: 'binary', label: 'Binary file' },
          ]}
          onChange={({ detail }) => onChange({ ...value, format: detail.value === 'binary' ? 'binary' : 'string' })}
        />
      </FormField>
      {value.format === 'string' ? (
        <FormField
          label="Secret value"
          description={
            generate !== undefined && value.text !== ''
              ? 'Generating a password replaces the value entered here.'
              : undefined
          }
          secondaryControl={generate}
          errorText={error}
        >
          <Textarea
            ref={textRef}
            value={value.text}
            disabled={disabled}
            autoComplete={false}
            spellcheck={false}
            onChange={({ detail }) => onChange({ ...value, text: detail.value })}
          />
        </FormField>
      ) : (
        <FormField label="Secret file" description="The file is stored as binary data." errorText={error}>
          <FileUpload
            ref={fileRef}
            value={value.file ? [value.file] : []}
            onChange={({ detail }) => {
              if (!disabled) onChange({ ...value, file: detail.value[0] });
            }}
            i18nStrings={{
              uploadButtonText: () => 'Choose file',
              dropzoneText: () => 'Drop file to upload',
              removeFileAriaLabel: (_, name) => `Remove ${name}`,
            }}
            showFileSize
          />
        </FormField>
      )}
    </SpaceBetween>
  );
}
