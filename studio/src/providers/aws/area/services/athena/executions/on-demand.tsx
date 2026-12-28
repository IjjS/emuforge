import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { ReactNode } from 'react';

interface OnDemandProps {
  title: string;
  /** What "Show {what}" shows. */
  what: string;
  /** Said while it is closed. */
  closed: string;
  open: boolean;
  onToggle: (open: boolean) => void;
  /** Controls beside the toggle while it is open. */
  actions?: ReactNode;
  children: ReactNode;
}

/** A section whose content is shown, and read where it needs a read, only once the developer asks for it. */
export function OnDemand({ title, what, closed, open, onToggle, actions, children }: OnDemandProps) {
  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              {open && actions}
              <Button ariaExpanded={open} onClick={() => onToggle(!open)}>
                {`${open ? 'Hide' : 'Show'} ${what}`}
              </Button>
            </SpaceBetween>
          }
        >
          {title}
        </Header>
      }
    >
      {open ? children : <Box color="text-body-secondary">{closed}</Box>}
    </Container>
  );
}
