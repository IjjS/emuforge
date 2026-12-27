import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState, type ReactNode } from 'react';

import { optional } from '../../../../components/choice-select';
import type { FieldProps } from '../common/controls';
import { useFields } from '../common/fields-context';

/** Settings under a heading of their own, which also tells their fields from others of the same name. */
export function FieldGroup({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div role="group" aria-label={title}>
      <SpaceBetween size="m">
        <Header variant="h3" {...optional({ description })}>
          {title}
        </Header>
        {children}
      </SpaceBetween>
    </div>
  );
}

/** A text that is itself a secret: masked until its button shows it, and masked again wherever it is drawn anew. */
export function SecretField({
  path,
  label,
  description,
  constraint,
  thing,
  value,
  onChange,
}: FieldProps & {
  /** What the button shows and hides: "token". */
  thing: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { errors, pending, bind } = useFields();
  const [shown, setShown] = useState(false);
  const error = errors[path];
  return (
    <FormField label={label} {...optional({ description, constraintText: constraint, errorText: error })}>
      <SpaceBetween size="xs">
        <Input
          ref={bind(path)}
          type={shown ? 'text' : 'password'}
          autoComplete="off"
          spellcheck={false}
          value={value}
          readOnly={pending}
          invalid={error !== undefined}
          onChange={({ detail }) => onChange(detail.value)}
        />
        <Button formAction="none" variant="inline-link" onClick={() => setShown(!shown)}>
          {`${shown ? 'Hide' : 'Show'} ${thing}`}
        </Button>
      </SpaceBetween>
    </FormField>
  );
}
