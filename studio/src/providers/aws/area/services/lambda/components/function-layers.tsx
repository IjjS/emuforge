import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { useState } from 'react';

import {
  RequestError,
  UNREADABLE_ANSWER,
  refusalMessage,
  reportedNotImplementedMessage,
  reportedServiceCode,
  type RequestFailure,
} from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState } from '../../../components/failure-states';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import { ValueText } from '../../../components/value-text';
import { NOT_READY } from '../configuration-form';
import {
  LIST_LAYER_VERSIONS,
  LIST_LAYERS,
  listLayerDetails,
  listLayerVersionDetails,
  type LayerDetail,
  type LayerVersionDetail,
} from '../layer-api';
import type { useFunctionLayersReading } from '../queries';

const ADD = 'Add layer version';
const REMOVE = 'Remove layer version';
const LOADING = 'Loading attached layers…';
const UNSUPPORTED = 'Not implemented by the emulator';

type LayerChange = { kind: 'add'; arn: string } | { kind: 'remove'; index: number };

type PickerOperation = 'listing' | 'versions';
type UnsupportedPickerRead = Extract<RequestFailure, { kind: 'not-implemented' }>;
export type LayerPickerRefusals = Partial<Record<PickerOperation, UnsupportedPickerRead>>;

export interface FunctionLayerChanges {
  scope: string;
  reading: ReturnType<typeof useFunctionLayersReading>;
  pending: boolean;
  unsupported: boolean;
  pickerRefusals: LayerPickerRefusals;
  rememberPickerRefusal: (operation: PickerOperation, failure: UnsupportedPickerRead) => void;
  submit: (kind: LayerChange['kind'], layers: readonly string[]) => Promise<void>;
}

export function LayerFailureDetail({ failure, connection }: { failure: RequestFailure; connection: AreaConnection }) {
  if (failure.kind === 'not-implemented') {
    const message = reportedNotImplementedMessage(failure);
    return (
      <>
        The emulator answered 501 Not Implemented for {failure.operation}.{message ? ` ${message}` : ''}
      </>
    );
  }
  const statusOrCode =
    failure.kind === 'other' ? (failure.code.match(/^HTTP \d{3}\b/)?.[0] ?? failure.code) : undefined;
  const code = reportedServiceCode(failure) ?? statusOrCode;
  if (code === undefined) {
    const state = readFailureState(failure, connection, 'layers');
    return (
      <SpaceBetween size="xxs">
        {state.first}
        {state.detail}
      </SpaceBetween>
    );
  }
  const message = refusalMessage(failure);
  return <ValueText kind="text" value={`${failure.operation} returned ${code}.${message ? ` ${message}` : ''}`} />;
}

function LayerReadFailure({
  failure,
  connection,
  resource,
  retry,
}: {
  failure: RequestFailure;
  connection: AreaConnection;
  resource: string;
  retry: () => void;
}) {
  const unsupported = failure.kind === 'not-implemented';
  return (
    <Alert
      type={unsupported ? 'info' : 'error'}
      header={unsupported ? UNSUPPORTED : `Could not load ${resource}.`}
      action={
        <Button disabled={unsupported} onClick={retry}>
          Retry
        </Button>
      }
    >
      <LayerFailureDetail failure={failure} connection={connection} />
    </Alert>
  );
}

function AddLayerDialog({
  connection,
  scope,
  pickerRefusals,
  rememberPickerRefusal,
  attached,
  disabled,
  pending,
  onClose,
  onAdd,
}: {
  connection: AreaConnection;
  scope: string;
  pickerRefusals: FunctionLayerChanges['pickerRefusals'];
  rememberPickerRefusal: FunctionLayerChanges['rememberPickerRefusal'];
  attached: readonly string[];
  disabled: boolean;
  pending: boolean;
  onClose: () => void;
  onAdd: (arn: string) => Promise<void>;
}) {
  const [layer, setLayer] = useState<LayerDetail>();
  const [version, setVersion] = useState<LayerVersionDetail>();
  const attachedLayers = attached.map((arn) => arn.slice(0, arn.lastIndexOf(':')));
  const endpoint = connection.engineOrigin;

  function rememberedRead<T>(
    target: PickerOperation,
    operation: string,
    read: ChoiceSource<T>['read'],
  ): ChoiceSource<T>['read'] {
    return async (at, text, token, signal) => {
      const refusal = pickerRefusals[target];
      if (refusal) throw new RequestError(refusal);
      try {
        return await read(at, text, token, signal);
      } catch (error) {
        if (error instanceof RequestError) {
          const { failure } = error;
          if (!signal.aborted && failure.kind === 'not-implemented') rememberPickerRefusal(target, failure);
          if (failure.kind === 'other') {
            const reason = refusalMessage(failure);
            throw new RequestError({
              ...failure,
              message: `${operation} failed.${reason ? ` ${reason}` : ''}`,
            });
          }
        }
        throw error;
      }
    };
  }

  const layers: ChoiceSource<LayerDetail> = {
    key: ['lambda', 'layer-choices', scope, ...attachedLayers],
    endpoint,
    operation: LIST_LAYERS,
    readAgainOnOpen: true,
    filtering: 'local',
    read: rememberedRead('listing', LIST_LAYERS, async (at, _text, token, signal) => {
      let marker = token;
      const seen = new Set<string>();
      do {
        if (marker !== undefined) {
          if (seen.has(marker)) {
            throw new RequestError({
              kind: 'other',
              operation: LIST_LAYERS,
              code: UNREADABLE_ANSWER,
              message: 'A page marker repeated.',
            });
          }
          seen.add(marker);
        }
        const page = await listLayerDetails(at, marker, signal);
        const items = page.items.filter(({ arn }) => arn === undefined || !attachedLayers.includes(arn));
        if (!page.nextMarker) return { items };
        if (items.length > 0) return { items, next: page.nextMarker };
        marker = page.nextMarker;
      } while (marker);
      return { items: [] };
    }),
    optionOf: ({ name, arn, latestVersion, description }) => {
      const details = [latestVersion === undefined ? undefined : `Latest version ${latestVersion}`, description]
        .filter(Boolean)
        .join(' · ');
      return { value: arn ?? name, label: name, ...(details ? { description: details } : {}) };
    },
  };
  const versions: ChoiceSource<LayerVersionDetail> = {
    key: ['lambda', 'layer-version-choices', scope, layer?.arn ?? layer?.name],
    endpoint,
    operation: LIST_LAYER_VERSIONS,
    readAgainOnOpen: true,
    read: rememberedRead('versions', LIST_LAYER_VERSIONS, async (at, _text, token, signal) => {
      if (layer === undefined) return { items: [] };
      const { items, nextMarker } = await listLayerVersionDetails(at, layer.name, token, signal);
      return nextMarker ? { items, next: nextMarker } : { items };
    }),
    optionOf: ({ arn, version, description, runtimes, architectures }) => {
      const details = [description, runtimes?.join(', '), architectures?.join(', ')].filter(Boolean).join(' · ');
      return { value: arn, label: String(version), ...(details ? { description: details } : {}) };
    },
  };
  const versionArn = version?.arn;
  const canAdd = !disabled && !pending && versionArn !== undefined;

  return (
    <AreaModal
      visible
      header={ADD}
      closeAriaLabel="Close"
      onDismiss={() => {
        if (!pending) onClose();
      }}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button disabled={pending} onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!canAdd}
              loading={pending}
              onClick={() => {
                if (canAdd) void onAdd(versionArn).then(onClose);
              }}
            >
              {ADD}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <fieldset disabled={pending} style={{ border: 0, padding: 0, margin: 0, minInlineSize: 0 }}>
          <SpaceBetween size="m">
            <FormField label="Layer">
              <ChoiceSelect
                connection={connection}
                source={layers}
                things="layers"
                none="No layers in the emulator that this function does not have"
                placeholder="Choose a layer"
                value={layer}
                onChange={(choice) => {
                  if ((choice?.arn ?? choice?.name) !== (layer?.arn ?? layer?.name)) setVersion(undefined);
                  setLayer(choice);
                }}
              />
            </FormField>
            <FormField label="Version">
              <ChoiceSelect
                key={layer?.arn ?? layer?.name}
                connection={connection}
                source={versions}
                things="layer versions"
                lockedBy={layer === undefined ? 'Layer' : undefined}
                placeholder="Choose a version"
                value={version}
                onChange={setVersion}
              />
            </FormField>
          </SpaceBetween>
        </fieldset>
      </SpaceBetween>
    </AreaModal>
  );
}

export function FunctionLayers({
  connection,
  ready,
  changes,
}: {
  connection: AreaConnection;
  ready: boolean;
  changes?: FunctionLayerChanges | undefined;
}) {
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<{ arn: string; index: number }>();
  const { layers, loading, failure, refresh } = changes?.reading ?? {};
  const pending = changes?.pending === true;
  const disabled = !ready || layers === undefined || changes?.unsupported === true;
  const disabledReason = changes?.unsupported ? UNSUPPORTED : !ready ? NOT_READY : undefined;
  const items = layers?.map((arn, index) => ({ arn, index })) ?? [];
  const removalMatches = removing !== undefined && layers?.[removing.index] === removing.arn;

  async function submit(change: LayerChange) {
    if (changes === undefined || layers === undefined || disabled || pending) return;
    const next = change.kind === 'add' ? [...layers, change.arn] : layers.filter((_, index) => index !== change.index);
    await changes.submit(change.kind, next);
  }

  return (
    <>
      <Table
        header={
          <Header
            variant="h2"
            actions={
              <Button disabled={disabled || pending} disabledReason={disabledReason} onClick={() => setAdding(true)}>
                {ADD}
              </Button>
            }
          >
            Layers
          </Header>
        }
        variant="container"
        ariaLabels={{ tableLabel: 'Layers' }}
        items={items}
        loading={loading === true}
        loadingText={LOADING}
        trackBy={({ index }) => String(index)}
        columnDefinitions={[
          {
            id: 'arn',
            header: 'Version ARN',
            isRowHeader: true,
            cell: ({ arn }) => <ValueText kind="address" value={arn} />,
          },
          {
            id: 'remove',
            header: 'Actions',
            minWidth: '9rem',
            cell: ({ arn, index }) => (
              <Button
                ariaLabel={`${REMOVE} ${arn}`}
                wrapText={false}
                disabled={disabled || pending}
                disabledReason={disabledReason}
                onClick={() => setRemoving({ arn, index })}
              >
                Remove
              </Button>
            ),
          },
        ]}
        empty={
          failure && refresh ? (
            <LayerReadFailure failure={failure} connection={connection} resource="attached layers" retry={refresh} />
          ) : layers === undefined ? (
            <Box textAlign="center">
              <StatusIndicator type="loading">{LOADING}</StatusIndicator>
            </Box>
          ) : (
            <Box textAlign="center" variant="strong">
              No layers attached
            </Box>
          )
        }
      />
      {adding && changes && layers && (
        <AddLayerDialog
          connection={connection}
          scope={changes.scope}
          attached={layers}
          pickerRefusals={changes.pickerRefusals}
          rememberPickerRefusal={changes.rememberPickerRefusal}
          disabled={disabled}
          pending={pending}
          onClose={() => setAdding(false)}
          onAdd={(arn) => submit({ kind: 'add', arn })}
        />
      )}
      {removing && (
        <AreaModal
          visible
          header={REMOVE}
          closeAriaLabel="Close"
          onDismiss={() => {
            if (!pending) setRemoving(undefined);
          }}
          footer={
            <Box float="right">
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={pending} onClick={() => setRemoving(undefined)}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  disabled={disabled || pending || !removalMatches}
                  loading={pending}
                  onClick={() => {
                    if (removalMatches)
                      void submit({ kind: 'remove', index: removing.index }).then(() => setRemoving(undefined));
                  }}
                >
                  {REMOVE}
                </Button>
              </SpaceBetween>
            </Box>
          }
        >
          <SpaceBetween size="xs">
            <Box variant="p">Remove this version from the function?</Box>
            <ValueText kind="address" value={removing.arn} />
          </SpaceBetween>
        </AreaModal>
      )}
    </>
  );
}
