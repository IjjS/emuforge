import ExpandableSection from '@cloudscape-design/components/expandable-section';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import type { FieldErrors } from './contract';
import { FieldsContext, useFields, type Focusable } from './fields-context';

export interface FormFieldsProps {
  connection: AreaConnection;
  /** What to show beside the fields. A form usually gives none before the first submit. */
  errors: FieldErrors;
  /** How many submits were refused for `errors`; each one moves the focus to the first failing field. */
  attempt?: number;
  pending?: boolean;
  children: ReactNode;
}

/** What the fields of a form share. */
export function FormFields({ connection, errors, attempt = 0, pending = false, children }: FormFieldsProps) {
  const controls = useRef(new Map<string, Focusable>());
  const bind = useCallback(
    (path: string) => (control: Focusable | null) => {
      if (control === null) controls.current.delete(path);
      else controls.current.set(path, control);
    },
    [],
  );
  const focus = useCallback((path: string) => controls.current.get(path)?.focus(), []);
  const focusFirst = useEffectEvent(() => {
    const first = Object.keys(errors).find((path) => controls.current.has(path));
    if (first !== undefined) focus(first);
  });
  useEffect(() => {
    if (attempt > 0) focusFirst();
  }, [attempt]);

  const fields = useMemo(
    () => ({ connection, errors, pending, bind, focus }),
    [connection, errors, pending, bind, focus],
  );
  return <FieldsContext value={fields}>{children}</FieldsContext>;
}

/** Settings that can be left alone, closed until asked for. An error of one of `paths` opens it. */
export function OptionalSection({
  header,
  description,
  paths,
  defaultExpanded = false,
  children,
}: {
  header: string;
  description?: string;
  paths: readonly string[];
  defaultExpanded?: boolean;
  children: ReactNode;
}) {
  const { errors } = useFields();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const failing = Object.keys(errors).some((key) => paths.some((path) => key === path || key.startsWith(`${path}.`)));
  return (
    <ExpandableSection
      headerText={header}
      {...(description !== undefined && { headerDescription: description })}
      expanded={expanded || failing}
      onChange={({ detail }) => setExpanded(detail.expanded)}
    >
      {children}
    </ExpandableSection>
  );
}
