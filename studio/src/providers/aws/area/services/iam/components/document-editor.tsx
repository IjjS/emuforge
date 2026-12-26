import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import { useState, type Ref } from 'react';

import { documentErrorText, indentJson, isOneJsonValue, NOT_JSON_TEXT } from '../document-text';
import { CopyDocument } from './copy-document';
import styles from './document-editor.module.scss';

interface DocumentEditorProps {
  label: string;
  description?: string;
  /** How often the text was submitted. From the first time on, the field's error follows the text. */
  submits: number;
  value: string;
  onChange: (text: string) => void;
  /** A save is in flight: the field cannot be changed. */
  disabled?: boolean;
  /** Rows of the field. */
  rows?: number;
  ref?: Ref<TextareaProps.Ref>;
}

/**
 * A document's field, with its error. "Format JSON" and each submit say where the text goes wrong; from the next edit
 * on the error is its sentence alone, so that a screen reader is not told the whole error again at every key.
 */
export function DocumentEditor({
  label,
  description,
  submits,
  value,
  onChange,
  disabled = false,
  rows = 16,
  ref,
}: DocumentEditorProps) {
  const [formatChecked, setFormatChecked] = useState(false);
  // The text is as it was when "Format JSON" was last pressed.
  const [formatCurrent, setFormatCurrent] = useState(false);
  // The submits made before the last edit; a later one was made with the text as it is.
  const [submitsBeforeEdit, setSubmitsBeforeEdit] = useState(0);
  const located = formatCurrent || submits > submitsBeforeEdit;
  let fieldError;
  if ((submits > 0 || formatChecked) && !isOneJsonValue(value)) {
    fieldError = located ? documentErrorText(value) : NOT_JSON_TEXT;
  }

  const handleFormat = () => {
    const invalid = !isOneJsonValue(value);
    setFormatChecked(invalid);
    setFormatCurrent(true);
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
      <Textarea
        ref={ref}
        value={value}
        onChange={({ detail }) => {
          setFormatCurrent(false);
          setSubmitsBeforeEdit(submits);
          onChange(detail.value);
        }}
        disabled={disabled}
        rows={rows}
        resize="vertical"
        spellcheck={false}
        invalid={fieldError !== undefined}
        styleClassNames={{ textarea: styles.document ?? '' }}
      />
    </FormField>
  );
}
