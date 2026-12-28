import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import { useImperativeHandle, useRef, type Ref } from 'react';

import { DocumentField } from '../../../components/document-field';
import { LINE_BREAK, normalizeLineBreaks } from '../../../components/name-segment';
import { entered, MAX_DESCRIPTION, MAX_NAME, MAX_SQL, upTo, type QueryText, type QueryTextErrors } from './draft';

export interface QueryTextFieldsRef {
  /** Give the focus to the first field with an error. */
  focusInvalid: () => void;
}

interface QueryTextFieldsProps {
  ref: Ref<QueryTextFieldsRef>;
  /** What the form opened with. */
  start: QueryText;
  text: QueryText;
  /** The errors to show, none before the first refused submission. */
  errors: QueryTextErrors;
  onChange: (text: QueryText) => void;
}

/** The name, the description and the SQL of a named query. */
export function QueryTextFields({ ref, start, text, errors, onChange }: QueryTextFieldsProps) {
  const name = useRef<InputProps.Ref & TextareaProps.Ref>(null);
  const description = useRef<TextareaProps.Ref>(null);
  const sql = useRef<TextareaProps.Ref>(null);
  useImperativeHandle(ref, () => ({
    focusInvalid: () => {
      if (errors.name !== undefined) name.current?.focus();
      else if (errors.description !== undefined) description.current?.focus();
      else if (errors.sql !== undefined) sql.current?.focus();
    },
  }));

  const change = (part: keyof QueryText) => (typed: string) =>
    onChange({ ...text, [part]: entered(start[part], typed) });
  const nameProps = {
    ref: name,
    value: normalizeLineBreaks(text.name),
    autoComplete: false,
    spellcheck: false,
    invalid: errors.name !== undefined,
    onChange: ({ detail }: { detail: InputProps.ChangeDetail }) => change('name')(detail.value),
  };

  return (
    <SpaceBetween size="l">
      <FormField
        label="Name"
        constraintText={`1 to ${upTo(MAX_NAME)}. Spaces are kept, and two queries can have the same name.`}
        errorText={errors.name}
      >
        {/* A single-line field would drop the line breaks of a name made elsewhere. */}
        {LINE_BREAK.test(start.name) ? <Textarea rows={2} {...nameProps} /> : <Input {...nameProps} />}
      </FormField>
      <FormField
        label={
          <>
            Description <i>- optional</i>
          </>
        }
        constraintText={`Up to ${upTo(MAX_DESCRIPTION)}.`}
        errorText={errors.description}
      >
        <Textarea
          ref={description}
          rows={2}
          value={normalizeLineBreaks(text.description)}
          invalid={errors.description !== undefined}
          onChange={({ detail }) => change('description')(detail.value)}
        />
      </FormField>
      <DocumentField
        label="SQL"
        description={`1 to ${upTo(MAX_SQL)}, saved exactly as entered. Saving does not check or run it.`}
        errorText={errors.sql}
        rows={12}
        textareaRef={sql}
        value={normalizeLineBreaks(text.sql)}
        onChange={change('sql')}
      />
    </SpaceBetween>
  );
}
