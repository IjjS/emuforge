import ExpandableSection from '@cloudscape-design/components/expandable-section';
import { useState, type ReactNode } from 'react';

interface OptionalGroupProps {
  title: string;
  /** Whether a setting inside was changed, which every invalid one was. The group is open for as long as this holds. */
  held: boolean;
  children: ReactNode;
}

/** Sections a new cluster can go without, closed until the developer opens them. */
export function OptionalGroup({ title, held, children }: OptionalGroupProps) {
  const [open, setOpen] = useState(held);
  // Taking the last change back leaves the group open, since focus can still be inside.
  if (held && !open) setOpen(true);

  return (
    <ExpandableSection
      headerText={title}
      headingTagOverride="h2"
      expanded={open}
      onChange={({ detail }) => setOpen(held || detail.expanded)}
    >
      {children}
    </ExpandableSection>
  );
}
