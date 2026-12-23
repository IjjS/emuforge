import './role-detail.css';

import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import {
  borderWidthCard,
  colorBorderDividerDefault,
  spaceScaledM,
  spaceScaledXs,
} from '@cloudscape-design/design-tokens';
import { Fragment, useEffect, useState, type CSSProperties } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { ValueText } from '../../../components/value-text';
import type { Role } from '../api';
import { decodeDocument } from '../document-text';
import { isServiceLinked, NO_VALUE, trustedEntityGroups } from '../format';
import { EditTrustPolicyDialog } from './edit-trust-policy-dialog';
import { PolicyDocument } from './policy-document';

// The tab "Trust relationships" of a role's page shows one row per principal and the trust document
// from the page's one read.
// "Edit trust policy" (task 4) opens its dialog with the document as shown; unavailable for a service-linked role,
// whose trust policy the emulator does not let be changed.

/** Why "Edit trust policy" is unavailable for a service-linked role (requirement, "EmuForge's own text"). */
export const SERVICE_LINKED_REASON =
  "The emulator does not let a service-linked role's policies or trust policy be changed.";

const TRUST_LIST_STYLE = {
  '--aws-iam-principal-gap': spaceScaledXs,
  '--aws-iam-statement-gap': spaceScaledM,
  '--aws-iam-statement-divider-color': colorBorderDividerDefault,
  '--aws-iam-statement-divider-width': borderWidthCard,
} as CSSProperties;

export interface TrustTabProps {
  role: Role;
  connection: AreaConnection;
  /**
   * Told whether "Edit trust policy" is open, so the page keeps the tab, and the typed text, through a failed read
   * of the role behind the dialog (issue 535, fix-s6).
   */
  onDialogOpen?: (open: boolean) => void;
  roleMissing?: boolean;
}

export function TrustTab({ role, connection, roleMissing = false, onDialogOpen }: TrustTabProps) {
  const text = decodeDocument(role.trustPolicy);
  const statements = trustedEntityGroups(role.trustPolicy);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    onDialogOpen?.(editing);
    // Unmounted with the dialog open (the tab left), the page no longer keeps it.
    return () => {
      onDialogOpen?.(false);
    };
  }, [editing, onDialogOpen]);
  const serviceLinked = isServiceLinked(role.path);
  return (
    <SpaceBetween size="l">
      <Container
        header={
          <Header variant="h2" description="Who may assume this role.">
            Trusted entities
          </Header>
        }
      >
        {statements.length === 0 ? (
          <Box variant="p">{NO_VALUE}</Box>
        ) : (
          <ul className="aws-iam-trusted-entities" role="list" aria-label="Trusted entities" style={TRUST_LIST_STYLE}>
            {statements.map(({ principals, hasCondition }, statementIndex) => (
              <Fragment key={statementIndex}>
                {principals.map(({ prefix, value }, principalIndex) => {
                  const last = statementIndex === statements.length - 1 && principalIndex === principals.length - 1;
                  return (
                    <li
                      className="aws-iam-trusted-principal"
                      key={principalIndex}
                      data-statement-start={statementIndex > 0 && principalIndex === 0 ? '' : undefined}
                      data-has-condition={hasCondition ? '' : undefined}
                    >
                      <span className="aws-area-value">
                        <ValueText kind="text" value={prefix} />
                        <ValueText kind={value.startsWith('arn:') ? 'address' : 'text'} value={value} />
                        {serviceLinked && last && <ValueText kind="text" value=" (Service-linked role)" />}
                      </span>
                      {hasCondition && <Badge>Has condition</Badge>}
                    </li>
                  );
                })}
              </Fragment>
            ))}
          </ul>
        )}
      </Container>
      <Container
        header={
          <Header
            variant="h2"
            actions={
              <Button
                onClick={() => {
                  setEditing(true);
                }}
                {...(serviceLinked && { disabled: true, disabledReason: SERVICE_LINKED_REASON })}
              >
                Edit trust policy
              </Button>
            }
          >
            Trust policy
          </Header>
        }
      >
        {text === '' ? (
          <Box variant="p">
            <ValueText kind="fixed" value={NO_VALUE} />
          </Box>
        ) : (
          <PolicyDocument source={{ kind: 'text', text }} connection={connection} />
        )}
      </Container>
      {editing && (
        <EditTrustPolicyDialog
          role={role.name}
          document={text}
          roleMissing={roleMissing}
          engineOrigin={connection.engineOrigin}
          onClose={() => {
            setEditing(false);
          }}
        />
      )}
    </SpaceBetween>
  );
}
