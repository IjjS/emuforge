import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import { applyTheme } from '@cloudscape-design/components/theming';
import { fontFamilyMonospace } from '@cloudscape-design/design-tokens';
import { useEffect, useState, type Ref } from 'react';

import { documentErrorText, indentJson } from '../document-text';
import { CopyDocument } from './copy-document';

const textareaThemeClass = 'iam-document-textarea';

interface DocumentEditorProps {
  label: string;
  description?: string;
  /** Shown below the field; none while the text is accepted or not yet checked. */
  errorText?: string | undefined;
  value: string;
  onChange: (text: string) => void;
  /** A save is in flight: the field cannot be changed. */
  disabled?: boolean;
  /** Rows of the field. */
  rows?: number;
  ref?: Ref<TextareaProps.Ref>;
}

/** A document's field. */
export function DocumentEditor({
  label,
  description,
  errorText,
  value,
  onChange,
  disabled = false,
  rows = 16,
  ref,
}: DocumentEditorProps) {
  const [formatChecked, setFormatChecked] = useState(false);
  const fieldError = errorText ?? (formatChecked ? documentErrorText(value) : undefined);

  useEffect(() => {
    const { reset } = applyTheme({
      selector: `.${textareaThemeClass}`,
      theme: { tokens: { fontFamilyBase: fontFamilyMonospace } },
    });
    return reset;
  }, []);

  const handleFormat = () => {
    const invalid = documentErrorText(value) !== undefined;
    setFormatChecked(invalid);
    if (!invalid) {
      onChange(indentJson(value));
    }
  };

  return (
    <FormField
      label={label}
      description={description}
      errorText={fieldError}
      stretch
      secondaryControl={
        <SpaceBetween direction="horizontal" size="xs">
          <Button formAction="none" disabled={disabled} onClick={handleFormat}>
            Format JSON
          </Button>
          <CopyDocument text={value} disabled={disabled} />
        </SpaceBetween>
      }
    >
      <div className={textareaThemeClass}>
        <Textarea
          ref={ref}
          value={value}
          onChange={({ detail }) => {
            onChange(detail.value);
          }}
          disabled={disabled}
          rows={rows}
          resize="vertical"
          spellcheck={false}
          invalid={fieldError !== undefined}
        />
      </div>
    </FormField>
  );
}
