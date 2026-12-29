import ExpandableSection from '@cloudscape-design/components/expandable-section';
import { useState, type ReactNode } from 'react';

interface OptionalSectionProps {
  title: string;
  /** What is set here, in one line that stays readable while the section is closed. */
  summary: string;
  /** Something here is refused. The section is open for as long as that holds. */
  failing: boolean;
  children: ReactNode;
}

/** Settings a run can go without. */
export function OptionalSection({ title, summary, failing, children }: OptionalSectionProps) {
  const [open, setOpen] = useState(false);
  // Correcting the error leaves the section open, since the focus is still inside.
  if (failing && !open) setOpen(true);
  return (
    <ExpandableSection
      variant="container"
      headerText={title}
      headerDescription={summary}
      headingTagOverride="h2"
      expanded={open}
      onChange={({ detail }) => setOpen(failing || detail.expanded)}
    >
      {children}
    </ExpandableSection>
  );
}
