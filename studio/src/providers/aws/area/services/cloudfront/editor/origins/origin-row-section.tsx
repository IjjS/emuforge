import ExpandableSection from '@cloudscape-design/components/expandable-section';
import { useState, type ReactNode } from 'react';

export function OriginRowSection({
  headerText,
  headerActions,
  invalid,
  defaultExpanded = false,
  children,
}: {
  headerText: ReactNode;
  headerActions?: ReactNode;
  invalid: boolean;
  defaultExpanded?: boolean;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  // Keep a validation reveal open after the error clears so the focused field stays available.
  if (invalid && !expanded) setExpanded(true);

  return (
    <ExpandableSection
      headerText={headerText}
      headerActions={headerActions}
      expanded={expanded}
      onChange={({ detail }) => {
        if (!invalid) setExpanded(detail.expanded);
      }}
    >
      {children}
    </ExpandableSection>
  );
}
