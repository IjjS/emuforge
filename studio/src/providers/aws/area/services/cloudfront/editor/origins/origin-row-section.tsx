import ExpandableSection from '@cloudscape-design/components/expandable-section';
import { useState, type ReactNode } from 'react';

export function OriginRowSection({
  headerText,
  headerActions,
  invalid,
  children,
}: {
  headerText: string;
  headerActions: ReactNode;
  invalid: boolean;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(true);

  return (
    <ExpandableSection
      headerText={headerText}
      headerActions={headerActions}
      expanded={expanded || invalid}
      onChange={({ detail }) => setExpanded(detail.expanded)}
    >
      {children}
    </ExpandableSection>
  );
}
