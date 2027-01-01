import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { ChoiceSelect } from '../../../../components/choice-select';
import { useTokenListing } from '../../../../components/use-token-listing';
import { ValueText } from '../../../../components/value-text';
import { aliasTargetChoices, type AliasTargetChoice } from '../../alias-target-choices';
import { KMS_OPERATIONS, listKeyAliases } from '../../api';
import { createAlias, deleteAlias, LABEL_OPERATIONS, updateAlias } from '../../labels-api';
import { KMS_KEYS } from '../../queries';
import { useFocusAfterDialog } from '../access/use-focus-after-dialog';
import { LabelActionError } from './label-action-error';
import {
  ConfirmLabelRemoval,
  LabelDialog,
  LabelListEmpty,
  LabelPagination,
  LabelReadAnnouncement,
  LabelRowActions,
  UnavailableActions,
} from './label-controls';
import { aliasNameIsValid } from './alias-names';
import { useLabelAction } from './use-label-action';

export const ALIAS_CONSTRAINT = 'Starts with alias/, not alias/aws/. Letters, digits, /, _, - and :.';
export const PENDING_DELETION_NO_ALIAS = 'A key pending deletion cannot take an alias.';
export const TARGET_KEY_DESCRIPTION =
  'Keys with the same usage and kind as the key this alias names now. A key pending deletion is not offered.';
export const DISABLED_TARGET_NOTE =
  'This key is disabled. The alias moves to it, but the key cannot be used until it is enabled.';
export const SAVING_REASSIGNMENT = 'The alias is being reassigned.';
export const NO_TARGET_KEY = 'No other key the alias can move to in the emulator';

type AliasEdit = { kind: 'create' } | { kind: 'reassign' | 'delete'; alias: string };

export function Aliases({
  connection,
  keyId,
  region,
  writesEnabled,
  keyMissing,
  keyState,
}: {
  connection: AreaConnection;
  keyId: string;
  region: string | undefined;
  writesEnabled: boolean;
  keyMissing: boolean;
  keyState: string | undefined;
}) {
  const [edit, setEdit] = useState<AliasEdit>();
  const [name, setName] = useState('');
  const [target, setTarget] = useState<AliasTargetChoice>();
  const [tried, setTried] = useState(false);
  const nameRef = useRef<InputProps.Ref>(null);
  const [generation, setGeneration] = useState(0);
  const client = useQueryClient();
  const endpoint = connection.engineOrigin;
  const listing = useTokenListing({
    key: [...KMS_KEYS.aliases(keyId, region), generation],
    endpoint,
    operation: KMS_OPERATIONS.listAliases,
    read: (origin, marker, signal) => listKeyAliases(origin, keyId, marker, signal, region),
  });
  const pendingDeletion = keyState === 'PendingDeletion';

  const action = useLabelAction(connection, writesEnabled, keyMissing, () => {
    setGeneration((current) => current + 1);
    void client.invalidateQueries({ queryKey: KMS_KEYS.listIn(region) });
    void client.invalidateQueries({ queryKey: KMS_KEYS.detail(keyId, region) });
    if (target !== undefined) {
      void client.invalidateQueries({ queryKey: KMS_KEYS.detail(target.id, region) });
    }
  });
  if (keyMissing && edit !== undefined) setEdit(undefined);
  const section = useRef<HTMLDivElement>(null);
  const heading = useFocusAfterDialog(!keyMissing && edit !== undefined, section);

  const handleOpen = (next: AliasEdit) => {
    setName('');
    setTarget(undefined);
    setTried(false);
    action.clearFailure();
    setEdit(next);
  };
  const handleClose = () => setEdit(undefined);
  const nameError = aliasNameIsValid(name) ? undefined : ALIAS_CONSTRAINT;

  return (
    <SpaceBetween size="s">
      <UnavailableActions operations={action.unavailable} />
      <div ref={section}>
        <Table
          trackBy={(alias) => alias}
          items={listing.items ?? []}
          wrapLines
          loading={listing.loading}
          loadingText="Loading aliases…"
          empty={<LabelListEmpty listing={listing} connection={connection} name="aliases" onRetry={listing.refresh} />}
          header={
            <>
              <LabelReadAnnouncement failure={listing.failure} connection={connection} name="aliases" />
              <Header
                variant="h2"
                actions={
                  <Button
                    disabled={action.disabled(LABEL_OPERATIONS.createAlias) || pendingDeletion}
                    {...(pendingDeletion ? { disabledReason: PENDING_DELETION_NO_ALIAS } : {})}
                    onClick={() => handleOpen({ kind: 'create' })}
                  >
                    Create alias
                  </Button>
                }
              >
                <span ref={heading} tabIndex={-1}>
                  Aliases
                </span>
              </Header>
            </>
          }
          pagination={<LabelPagination listing={listing} label="Alias pages" />}
          columnDefinitions={[
            {
              id: 'name',
              header: 'Alias name',
              minWidth: '24ch',
              isRowHeader: true,
              cell: (alias) => <ValueText kind="address" value={alias} />,
            },
            {
              id: 'actions',
              header: 'Actions',
              minWidth: 240,
              cell: (alias) => (
                <LabelRowActions>
                  <Button
                    ariaLabel={`Reassign alias ${alias}`}
                    wrapText={false}
                    disabled={action.disabled(LABEL_OPERATIONS.updateAlias)}
                    onClick={() => handleOpen({ kind: 'reassign', alias })}
                  >
                    Reassign
                  </Button>
                  <Button
                    ariaLabel={`Delete alias ${alias}`}
                    wrapText={false}
                    disabled={action.disabled(LABEL_OPERATIONS.deleteAlias)}
                    onClick={() => handleOpen({ kind: 'delete', alias })}
                  >
                    Delete
                  </Button>
                </LabelRowActions>
              ),
            },
          ]}
        />
      </div>
      {edit?.kind === 'create' && (
        <LabelDialog
          title="Create alias"
          submit="Create alias"
          disabled={action.disabled(LABEL_OPERATIONS.createAlias) || pendingDeletion}
          disconnected={action.disconnected}
          pending={action.pending}
          onDismiss={handleClose}
          onSubmit={() => {
            if (nameError !== undefined) {
              setTried(true);
              nameRef.current?.focus();
              return;
            }
            void action.run(
              LABEL_OPERATIONS.createAlias,
              (origin, signal) => createAlias(origin, name, keyId, signal, region),
              'Alias created.',
              handleClose,
            );
          }}
        >
          <LabelActionError failure={action.failure} />
          <FormField label="Alias name" constraintText={ALIAS_CONSTRAINT} errorText={tried ? nameError : undefined}>
            <Input
              ref={nameRef}
              value={name}
              invalid={tried && nameError !== undefined}
              disabled={action.pending}
              onChange={({ detail }) => setName(detail.value)}
            />
          </FormField>
        </LabelDialog>
      )}
      {edit?.kind === 'reassign' && (
        <LabelDialog
          title="Reassign alias"
          submit="Reassign alias"
          disabled={target === undefined || action.disabled(LABEL_OPERATIONS.updateAlias)}
          disconnected={action.disconnected}
          pending={action.pending}
          onDismiss={handleClose}
          onSubmit={() => {
            if (target === undefined) return;
            void action.run(
              LABEL_OPERATIONS.updateAlias,
              (origin, signal) => updateAlias(origin, edit.alias, target.id, signal, region),
              'Alias reassigned.',
              handleClose,
            );
          }}
        >
          <LabelActionError failure={action.failure} />
          <Box>
            Move <ValueText kind="address" value={edit.alias} /> to another customer managed key.
          </Box>
          <FormField label="Target key" description={TARGET_KEY_DESCRIPTION}>
            <ChoiceSelect<AliasTargetChoice>
              source={aliasTargetChoices(endpoint, edit.alias, region)}
              connection={connection}
              things="keys"
              placeholder="Choose a key"
              none={NO_TARGET_KEY}
              held={action.pending ? SAVING_REASSIGNMENT : undefined}
              value={target}
              onChange={setTarget}
            />
          </FormField>
          {target?.state === 'Disabled' && <Alert type="warning">{DISABLED_TARGET_NOTE}</Alert>}
        </LabelDialog>
      )}
      {edit?.kind === 'delete' && (
        <ConfirmLabelRemoval
          title="Delete alias"
          body={
            <>
              Delete <ValueText kind="address" value={edit.alias} /> from this key.
            </>
          }
          word="delete"
          disabled={action.disabled(LABEL_OPERATIONS.deleteAlias)}
          disconnected={action.disconnected}
          pending={action.pending}
          onDismiss={handleClose}
          onConfirm={() => {
            void action.run(
              LABEL_OPERATIONS.deleteAlias,
              (origin, signal) => deleteAlias(origin, edit.alias, signal, region),
              'Alias deleted.',
              handleClose,
              false,
            );
          }}
        />
      )}
    </SpaceBetween>
  );
}
