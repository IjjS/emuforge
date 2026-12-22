import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, useState } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import { usePageFlash } from '../../../components/page-flash';
import { ValueText } from '../../../components/value-text';
import { DELETE_SIGNING, GET_SIGNING, PUT_SIGNING, type SigningRead } from '../registry-signing-api';
import {
  signingChangeFailure,
  useChangeSigning,
  useSigningConfiguration,
  type SigningChange,
} from '../registry-signing-queries';
import { RegistrySigningEditor } from './registry-signing-editor';
import { SigningActionFailure, SigningReadFailure } from './registry-signing-feedback';

type Dialog = { kind: 'delete' } | { kind: 'create' | 'edit'; start?: SigningRead };

function SigningLoading() {
  return <StatusIndicator type="loading">Loading signing configuration…</StatusIndicator>;
}

function SigningValues({ registryId, rules }: Extract<SigningRead, { kind: 'present' }>) {
  return (
    <SpaceBetween size="m">
      {registryId !== undefined && (
        <div>
          <Box variant="awsui-key-label">Registry ID</Box>
          <CopyValue label="Registry ID" kind="name" value={registryId} />
        </div>
      )}
      {rules.length === 0 && <Box color="text-body-secondary">No signing rules</Box>}
      {rules.map(({ signingProfileArn, repositoryFilters }, index) => (
        <SpaceBetween key={index} size="xs">
          <Box variant="h3">Rule {index + 1}</Box>
          <div>
            <Box variant="awsui-key-label">Signing profile ARN</Box>
            <CopyValue label="Signing profile ARN" value={signingProfileArn} none="-" />
          </div>
          {repositoryFilters === undefined || repositoryFilters.length === 0 ? (
            <Box color="text-body-secondary">No repository filters</Box>
          ) : (
            <div>
              <Box variant="awsui-key-label">Repository filters</Box>
              <ul>
                {repositoryFilters.map(({ filter, filterType }, filterIndex) => (
                  <li key={filterIndex}>
                    <ValueText kind="text" value={filter ?? '-'} />
                    {filterType !== undefined && (
                      <>
                        {' '}
                        (<ValueText kind="fixed" value={filterType} />)
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </SpaceBetween>
      ))}
    </SpaceBetween>
  );
}

export function RegistrySigningSection({ connection }: { connection: AreaConnection }) {
  return <SigningConfiguration key={connection.engineOrigin} connection={connection} />;
}

function SigningConfiguration({ connection }: { connection: AreaConnection }) {
  const endpoint = connection.engineOrigin;
  const flash = usePageFlash();
  const read = useSigningConfiguration(endpoint);
  const [dialog, setDialog] = useState<Dialog>();
  const [unavailable, setUnavailable] = useState<Partial<Record<SigningChange['kind'], boolean>>>({});
  const submitting = useRef(false);
  const mutation = useChangeSigning(endpoint, async (change, signal, missingReason) => {
    if (signal.aborted) return;
    if (missingReason !== undefined) {
      flash.show([{ type: 'error', header: 'Signing configuration was not found.', content: missingReason }]);
    } else {
      flash.show([
        {
          type: 'success',
          content: change.kind === 'save' ? 'Signing configuration saved.' : 'Signing configuration deleted.',
        },
      ]);
    }
    await read.invalidate();
    if (signal.aborted) return;
    read.refresh();
    setDialog(undefined);
  });

  if (dialog !== undefined && dialog.kind !== 'delete' && dialog.start === undefined && read.current !== undefined) {
    setDialog(
      (dialog.kind === 'create') === (read.current.kind === 'absent') ? { ...dialog, start: read.current } : undefined,
    );
  }

  const failure =
    mutation.isError && mutation.variables !== undefined
      ? signingChangeFailure(mutation.error, mutation.variables)
      : undefined;
  const pending = mutation.isPending;
  const readUnavailable = read.failure?.kind === 'not-implemented';
  const readPending = read.failure === undefined && read.current === undefined;
  const writeBlocked = readPending ? 'Wait for the signing configuration to load.' : undefined;
  const saveUnavailable =
    unavailable.save === true || (mutation.variables?.kind === 'save' && failure?.kind === 'not-implemented');
  const deleteUnavailable =
    unavailable.delete === true || (mutation.variables?.kind === 'delete' && failure?.kind === 'not-implemented');
  const saveReason = saveUnavailable ? `${PUT_SIGNING} is not implemented by the emulator.` : writeBlocked;
  const deleteReason = deleteUnavailable ? `${DELETE_SIGNING} is not implemented by the emulator.` : writeBlocked;

  function handleChange(change: SigningChange) {
    if (submitting.current) return;
    submitting.current = true;
    mutation.mutate(change, {
      onSettled: () => {
        submitting.current = false;
      },
    });
  }

  function handleDismiss() {
    if (submitting.current) return;
    const action = mutation.variables?.kind;
    if (action !== undefined && failure?.kind === 'not-implemented') {
      setUnavailable((current) => ({ ...current, [action]: true }));
    }
    mutation.reset();
    setDialog(undefined);
  }

  function handleOpen(kind: 'create' | 'edit' | 'delete') {
    mutation.reset();
    setDialog({ kind });
    if (kind !== 'delete') read.refresh();
  }

  const feedback =
    failure !== undefined && mutation.variables !== undefined ? (
      <DialogRefusal occurrence={mutation.variables}>
        <SigningActionFailure failure={failure} action={mutation.variables.kind} endpoint={endpoint} />
      </DialogRefusal>
    ) : undefined;

  return (
    <>
      <Container
        header={
          <Header
            variant="h2"
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  iconName="refresh"
                  ariaLabel="Refresh signing configuration"
                  disabled={readUnavailable}
                  disabledReason={readUnavailable ? `${GET_SIGNING} is not implemented by the emulator.` : undefined}
                  onClick={read.refresh}
                />
                {read.last?.kind === 'absent' && (
                  <Button
                    disabled={saveReason !== undefined}
                    disabledReason={saveReason}
                    onClick={() => handleOpen('create')}
                  >
                    Create signing configuration
                  </Button>
                )}
                {read.last?.kind === 'present' && (
                  <Button
                    ariaLabel="Edit signing configuration"
                    disabled={saveReason !== undefined}
                    disabledReason={saveReason}
                    onClick={() => handleOpen('edit')}
                  >
                    Edit
                  </Button>
                )}
                {read.last?.kind === 'present' && (
                  <Button
                    ariaLabel="Delete signing configuration"
                    disabled={deleteReason !== undefined}
                    disabledReason={deleteReason}
                    onClick={() => handleOpen('delete')}
                  >
                    Delete
                  </Button>
                )}
              </SpaceBetween>
            }
          >
            Signing configuration
          </Header>
        }
      >
        {readPending && <SigningLoading />}
        {read.failure !== undefined && (
          <SigningReadFailure connection={connection} failure={read.failure} onRetry={read.refresh} />
        )}
        {read.current?.kind === 'absent' && <Box color="text-body-secondary">No signing configuration</Box>}
        {read.current?.kind === 'present' && <SigningValues {...read.current} />}
      </Container>
      {dialog?.kind === 'delete' && (
        <ConfirmNameDialog
          visible
          header="Delete signing configuration?"
          body="Delete the signing configuration and all of its rules. This cannot be undone."
          label="To confirm, type delete."
          name="delete"
          action="Delete"
          pending={pending}
          {...(deleteUnavailable ? { unavailable: feedback } : { feedback })}
          onConfirm={() => handleChange({ kind: 'delete' })}
          onDismiss={handleDismiss}
        />
      )}
      {dialog !== undefined &&
        dialog.kind !== 'delete' &&
        (dialog.start === undefined ? (
          <AreaModal
            visible
            size="large"
            header={dialog.kind === 'create' ? 'Create signing configuration' : 'Edit signing configuration'}
            closeAriaLabel="Close dialog"
            onDismiss={handleDismiss}
            footer={
              <Box float="right">
                <Button variant="link" onClick={handleDismiss}>
                  Cancel
                </Button>
              </Box>
            }
          >
            {read.failure === undefined ? (
              <SigningLoading />
            ) : (
              <SigningReadFailure connection={connection} failure={read.failure} onRetry={read.refresh} />
            )}
          </AreaModal>
        ) : (
          <RegistrySigningEditor
            connection={connection}
            mode={dialog.kind}
            rules={dialog.start.kind === 'present' ? dialog.start.rules : []}
            pending={pending}
            unavailable={saveUnavailable}
            feedback={feedback}
            onSave={(rules) => handleChange({ kind: 'save', rules })}
            onDismiss={handleDismiss}
          />
        ))}
    </>
  );
}
