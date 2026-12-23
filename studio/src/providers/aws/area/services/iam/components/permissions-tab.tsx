import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import RadioButton from '@cloudscape-design/components/radio-button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import TableBody from '@cloudscape-design/components/table-body';
import TableBodyCell from '@cloudscape-design/components/table-body-cell';
import TableHead from '@cloudscape-design/components/table-head';
import TableHeaderCell from '@cloudscape-design/components/table-header-cell';
import TableRoot from '@cloudscape-design/components/table-root';
import TableRow from '@cloudscape-design/components/table-row';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { Role, RolePolicies } from '../api';
import { isServiceLinked, policyPath, policyTypeText, type PolicyRef } from '../format';
import { useInlinePolicyDocument, useManagedPolicyDocument } from '../queries';
import { AttachPoliciesDialog } from './attach-policies-dialog';
import { DeleteInlinePolicyDialog } from './delete-inline-policy-dialog';
import { DetachPolicyDialog } from './detach-policy-dialog';
import { readFailureState } from './failures';
import { InlinePolicyDialog } from './inline-policy-dialog';
import { NAME_COLUMN_MIN_WIDTH } from './page-parts';
import { PolicyDocument } from './policy-document';
import { BoundarySection } from './role-sections';
import { ReadFailure } from './states';

// The tab "Permissions" of a role's page (issue 535, task 1): "Permissions policies" and "Permissions boundary".
// Each policy has its own Show document action. A managed policy's name leads to its
// own page by its ARN; an inline policy's is text. The changes of task 3 act from the table's header: "Attach
// policies" and "Add inline policy", and, for the chosen row, "Detach" (a managed policy), "Edit inline policy" and
// "Delete inline policy". For a service-linked role the five are unavailable with the reason; the emulator refuses them.
// Every change, done or refused, reads the role again (the hooks invalidate it), so the page follows the emulator.

/** What a failed policy list names (R10.1). */
const POLICIES_THING = 'policies';

/** Below the width needed for the desktop columns, give opened documents the entire card width. */
const COMPACT_BELOW = 560;

/** The reason on each change a service-linked role cannot have (requirement, "EmuForge's own text"). */
const SERVICE_LINKED_REASON = "The emulator does not let a service-linked role's policies or trust policy be changed.";
const INLINE_NOT_DETACHED = 'An inline policy is deleted, not detached.';
const MANAGED_ELSEWHERE = 'A managed policy is changed on its own page.';
const SELECT_POLICY = 'Select a policy first.';

/** The dialog open on the tab, with what it acts on. */
type Dialog =
  | { kind: 'attach' }
  | { kind: 'add' }
  | { kind: 'detach'; policy: { name: string; arn: string } }
  | { kind: 'edit'; name: string }
  | { kind: 'delete'; name: string };

/** A button's state: available, or unavailable with its reason. */
function availability(reason: string | false): Pick<ButtonProps, 'disabled' | 'disabledReason'> {
  return reason === false ? { disabled: false } : { disabled: true, disabledReason: reason };
}

/** A policy's key among the role's: managed ones by their ARN, inline ones by their name. */
function policyKey(policy: PolicyRef): string {
  return `${policy.kind}:${policy.kind === 'managed' ? policy.arn : policy.name}`;
}

/** A managed policy's name, the link to its own page. */
function ManagedName({ name, arn }: { name: string; arn: string }) {
  const handleFollow = useFollow();
  return (
    <Link href={policyPath(arn)} onFollow={handleFollow}>
      <ValueText kind="name" value={name} />
    </Link>
  );
}

interface DocumentProps {
  role: string;
  connection: AreaConnection;
}

/** An inline policy's document, read while it is shown (`GetRolePolicy`). */
function InlineDocument({ role, name, connection }: DocumentProps & { name: string }) {
  const query = useInlinePolicyDocument({ endpoint: connection.engineOrigin, role, policy: name, enabled: true });
  return <PolicyDocument source={{ kind: 'query', query }} connection={connection} />;
}

/** A managed policy's default document, read while it is shown (`GetPolicy`, `GetPolicyVersion`). */
function ManagedDocument({ arn, connection }: DocumentProps & { arn: string }) {
  const query = useManagedPolicyDocument({ endpoint: connection.engineOrigin, arn, enabled: true });
  return <PolicyDocument source={{ kind: 'query', query }} arn={arn} connection={connection} />;
}

function RolePolicyDocument({ policy, role, connection }: DocumentProps & { policy: PolicyRef }) {
  return policy.kind === 'inline' ? (
    <InlineDocument role={role} name={policy.name} connection={connection} />
  ) : (
    <ManagedDocument role={role} arn={policy.arn} connection={connection} />
  );
}

interface DocumentToggleProps {
  policy: PolicyRef;
  open: boolean;
  onToggle: (policy: PolicyRef) => void;
  documentId: string;
}

function DocumentToggle({ policy, open, onToggle, documentId }: DocumentToggleProps) {
  const action = open ? 'Hide document' : 'Show document';
  return (
    <Button
      variant="inline-link"
      ariaExpanded={open}
      {...(open && { ariaControls: documentId })}
      ariaLabel={`${action} of ${policy.name}`}
      onClick={() => {
        onToggle(policy);
      }}
    >
      {action}
    </Button>
  );
}

function PolicyName({ policy }: { policy: PolicyRef }) {
  return policy.kind === 'managed' ? (
    <ManagedName name={policy.name} arn={policy.arn} />
  ) : (
    <ValueText kind="name" value={policy.name} />
  );
}

function PolicyType({ policy }: { policy: PolicyRef }) {
  return <ValueText kind="fixed" value={policyTypeText(policy)} />;
}

interface CompactPolicyTableProps {
  items: readonly PolicyRef[];
  chosenKey: string | undefined;
  onChoose: (key: string) => void;
  renderToggle: (policy: PolicyRef) => ReactNode;
  header: ReactNode;
  empty: ReactNode;
}

/** Use the composable table's compact cell padding to leave space for every value at narrow widths. */
function CompactPolicyTable({ items, chosenKey, onChoose, renderToggle, header, empty }: CompactPolicyTableProps) {
  const selectionName = useId();
  return (
    <Container header={header} disableContentPaddings>
      <TableRoot ariaLabel="Permissions policies">
        <TableHead>
          <TableRow>
            <TableHeaderCell ariaLabel="Policy selection" disablePaddings />
            {['Policy name', 'Type', 'Document'].map((label) => (
              <TableHeaderCell key={label} disablePaddings>
                <Box padding={{ vertical: 'xs', horizontal: 'xxs' }}>{label}</Box>
              </TableHeaderCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {items.map((policy) => {
            const key = policyKey(policy);
            return (
              <TableRow key={key} selected={key === chosenKey}>
                <TableBodyCell disablePaddings>
                  <Box padding={{ vertical: 'xs', horizontal: 'xxs' }}>
                    <RadioButton
                      ariaLabel={policy.name}
                      name={selectionName}
                      value={key}
                      checked={key === chosenKey}
                      onSelect={() => {
                        onChoose(key);
                      }}
                    />
                  </Box>
                </TableBodyCell>
                <TableBodyCell isRowHeader disablePaddings>
                  <Box padding={{ vertical: 'xs', horizontal: 'xxs' }}>
                    <PolicyName policy={policy} />
                  </Box>
                </TableBodyCell>
                <TableBodyCell disablePaddings>
                  <Box padding={{ vertical: 'xs', horizontal: 'xxs' }}>
                    <PolicyType policy={policy} />
                  </Box>
                </TableBodyCell>
                <TableBodyCell disablePaddings>
                  <Box padding={{ vertical: 'xs', horizontal: 'xxs' }}>{renderToggle(policy)}</Box>
                </TableBodyCell>
              </TableRow>
            );
          })}
          {items.length === 0 && (
            <TableRow>
              <TableBodyCell colSpan={4}>{empty}</TableBodyCell>
            </TableRow>
          )}
        </TableBody>
      </TableRoot>
    </Container>
  );
}

export interface PermissionsTabProps {
  role: Role;
  policies: RolePolicies;
  connection: AreaConnection;
  /** "Retry" of a failed list: reads the role again. */
  onRetry: () => void;
  /**
   * Tell the page which type of dialog it needs to keep through role rereads.
   */
  onDialogOpen?: (kind: 'document' | 'other' | undefined) => void;
  roleMissing?: boolean;
}

/**
 * "Permissions policies": the attached policies, then the inline ones, with their documents on demand; a failed list
 * shows its state in the table's place, the table's heading and columns kept (R10.1). Then "Permissions boundary".
 */
export function PermissionsTab({
  role,
  policies,
  connection,
  onRetry,
  onDialogOpen,
  roleMissing = false,
}: PermissionsTabProps) {
  const tableRef = useRef<HTMLDivElement>(null);
  const documentPrefix = useId();
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const element = tableRef.current;
    if (element === null || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(([entry]) => {
      if (entry !== undefined && entry.contentRect.width > 0) {
        setCompact(entry.contentRect.width < COMPACT_BELOW);
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The keys of the rows whose document is shown, in no order.
  const [shown, setShown] = useState<ReadonlySet<string>>(() => new Set());
  const handleToggle = useCallback((policy: PolicyRef) => {
    const key = policyKey(policy);
    setShown((current) => {
      const next = new Set(current);
      if (!next.delete(key)) {
        next.add(key);
      }
      return next;
    });
  }, []);

  const items = policies.kind === 'read' ? policies.items : [];
  const linked = isServiceLinked(role.path);
  const [chosenKey, setChosenKey] = useState<string>();
  // The chosen row, while the role's read still lists it.
  const chosen = items.find((policy) => policyKey(policy) === chosenKey);
  const [dialog, setDialog] = useState<Dialog>();
  const openKind = dialog?.kind === 'add' || dialog?.kind === 'edit' ? 'document' : dialog && 'other';
  useEffect(() => {
    onDialogOpen?.(openKind);
    return () => {
      onDialogOpen?.(undefined);
    };
  }, [openKind, onDialogOpen]);
  // The control that opened the dialog, which has focus again once it closes.
  const openerRef = useRef<HTMLElement | null>(null);
  const open = (next: Dialog) => {
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDialog(next);
  };
  const headingRef = useRef<HTMLSpanElement>(null);
  const focusHeading = useRef(false);
  const handleClose = useCallback((removed = false) => {
    focusHeading.current = removed;
    setDialog(undefined);
    if (!removed) {
      openerRef.current?.focus();
    }
  }, []);

  useLayoutEffect(() => {
    if (dialog === undefined && focusHeading.current) {
      focusHeading.current = false;
      headingRef.current?.focus();
    }
  }, [dialog]);

  const attachedArns = new Set(items.flatMap((policy) => (policy.kind === 'managed' ? [policy.arn] : [])));
  const inlineNames = items.flatMap((policy) => (policy.kind === 'inline' ? [policy.name] : []));

  // Each action's reason when unavailable; `false` when available.
  const forRole = linked ? SERVICE_LINKED_REASON : false;
  const detachReason = linked
    ? SERVICE_LINKED_REASON
    : chosen === undefined
      ? SELECT_POLICY
      : chosen.kind === 'inline'
        ? INLINE_NOT_DETACHED
        : false;
  const inlineReason = linked
    ? SERVICE_LINKED_REASON
    : chosen === undefined
      ? SELECT_POLICY
      : chosen.kind === 'managed'
        ? MANAGED_ELSEWHERE
        : false;

  const actions = (
    <SpaceBetween direction="horizontal" size="xs">
      <Button
        {...availability(detachReason)}
        onClick={() => {
          if (chosen?.kind === 'managed') {
            open({ kind: 'detach', policy: { name: chosen.name, arn: chosen.arn } });
          }
        }}
      >
        Detach
      </Button>
      <Button
        {...availability(inlineReason)}
        onClick={() => {
          if (chosen?.kind === 'inline') {
            open({ kind: 'edit', name: chosen.name });
          }
        }}
      >
        Edit inline policy
      </Button>
      <Button
        {...availability(inlineReason)}
        onClick={() => {
          if (chosen?.kind === 'inline') {
            open({ kind: 'delete', name: chosen.name });
          }
        }}
      >
        Delete inline policy
      </Button>
      <Button
        {...availability(forRole)}
        onClick={() => {
          open({ kind: 'add' });
        }}
      >
        Add inline policy
      </Button>
      <Button
        variant="primary"
        {...availability(forRole)}
        onClick={() => {
          open({ kind: 'attach' });
        }}
      >
        Attach policies
      </Button>
    </SpaceBetween>
  );

  const documentId = (policy: PolicyRef) => `${documentPrefix}-${encodeURIComponent(policyKey(policy))}`;
  const renderToggle = (policy: PolicyRef) => (
    <DocumentToggle
      policy={policy}
      open={shown.has(policyKey(policy))}
      onToggle={handleToggle}
      documentId={documentId(policy)}
    />
  );
  const columns: TableProps.ColumnDefinition<PolicyRef>[] = [
    {
      id: 'document',
      header: 'Document',
      cell: (policy) => (
        <SpaceBetween size="xs">
          {renderToggle(policy)}
          {shown.has(policyKey(policy)) && (
            <div id={documentId(policy)} className="aws-iam-permissions-document">
              <RolePolicyDocument policy={policy} role={role.name} connection={connection} />
            </div>
          )}
        </SpaceBetween>
      ),
    },
    {
      id: 'name',
      header: 'Policy name',
      isRowHeader: true,
      minWidth: NAME_COLUMN_MIN_WIDTH,
      cell: (policy) => <PolicyName policy={policy} />,
    },
    { id: 'type', header: 'Type', cell: (policy) => <PolicyType policy={policy} /> },
  ];
  const openDocuments = compact ? items.filter((policy) => shown.has(policyKey(policy))) : [];
  const header = (
    <Header variant="h2" actions={actions}>
      <span ref={headingRef} tabIndex={-1}>
        Permissions policies
      </span>
    </Header>
  );
  const empty =
    policies.kind === 'failed' ? (
      <ReadFailure state={readFailureState(policies.failure, connection, POLICIES_THING)} onRetry={onRetry} />
    ) : (
      <Box textAlign="center" color="inherit">
        <SpaceBetween size="xxs">
          <Box variant="strong" color="inherit">
            No policies
          </Box>
          <Box variant="p" color="inherit">
            This role has no permissions policy in the emulator.
          </Box>
        </SpaceBetween>
      </Box>
    );

  return (
    <SpaceBetween size="l">
      <SpaceBetween size="xs">
        <div ref={tableRef}>
          {compact ? (
            <CompactPolicyTable
              items={items}
              chosenKey={chosenKey}
              onChoose={setChosenKey}
              renderToggle={renderToggle}
              header={header}
              empty={empty}
            />
          ) : (
            <Table<PolicyRef>
              variant="container"
              items={items}
              trackBy={policyKey}
              columnDefinitions={columns}
              selectionType="single"
              selectedItems={chosen === undefined ? [] : [chosen]}
              onSelectionChange={({ detail }) => {
                const [first] = detail.selectedItems;
                setChosenKey(first === undefined ? undefined : policyKey(first));
              }}
              ariaLabels={{
                tableLabel: 'Permissions policies',
                selectionGroupLabel: 'Policy selection',
                itemSelectionLabel: (_, policy) => policy.name,
              }}
              wrapLines
              header={header}
              empty={empty}
            />
          )}
        </div>
        {openDocuments.map((policy) => (
          <div key={policyKey(policy)} id={documentId(policy)}>
            <Container
              header={
                <Header variant="h3">
                  <ValueText kind="name" value={policy.name} />
                </Header>
              }
            >
              <RolePolicyDocument policy={policy} role={role.name} connection={connection} />
            </Container>
          </div>
        ))}
        {policies.kind === 'read' && policies.truncated && (
          <Box variant="p" color="text-body-secondary">
            More policies exist than are shown.
          </Box>
        )}
      </SpaceBetween>
      <BoundarySection role={role} />
      {dialog?.kind === 'attach' && (
        <AttachPoliciesDialog role={role.name} attached={attachedArns} connection={connection} onClose={handleClose} />
      )}
      {dialog?.kind === 'add' && (
        <InlinePolicyDialog
          role={role.name}
          mode={{ kind: 'add', held: inlineNames }}
          roleMissing={roleMissing}
          connection={connection}
          onClose={handleClose}
        />
      )}
      {dialog?.kind === 'edit' && (
        <InlinePolicyDialog
          role={role.name}
          mode={{ kind: 'edit', name: dialog.name }}
          roleMissing={roleMissing}
          connection={connection}
          onClose={handleClose}
        />
      )}
      {dialog?.kind === 'detach' && (
        <DetachPolicyDialog
          role={role.name}
          policy={dialog.policy}
          engineOrigin={connection.engineOrigin}
          onClose={handleClose}
        />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteInlinePolicyDialog
          role={role.name}
          name={dialog.name}
          engineOrigin={connection.engineOrigin}
          onClose={handleClose}
        />
      )}
    </SpaceBetween>
  );
}
