import type { GetRegistryScanningConfigurationResponse } from '@aws-sdk/client-ecr';
import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import { usePageFlash } from '../../../components/page-flash';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { PUT_REGISTRY_SCANNING, putScanning, type ScanningReplacement } from '../registry-scanning-api';
import { invalidateScanning, useRegistryScanning } from '../registry-scanning-queries';
import { RegistryScanningEditor } from './registry-scanning-editor';
import { ScanningReadStatus } from './registry-scanning-feedback';

export function RegistryScanningSection({ connection }: { connection: AreaConnection }) {
  return <ScanningSection key={connection.engineOrigin} connection={connection} />;
}

function ScanningSection({ connection }: { connection: AreaConnection }) {
  const endpoint = connection.engineOrigin;
  const { data, failure, refresh } = useRegistryScanning(endpoint);
  const queryClient = useQueryClient();
  const pageSignal = usePageSignal();
  const flash = usePageFlash();
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [saveFailure, setSaveFailure] = useState<{ failure: RequestFailure }>();
  const inFlight = useRef(false);
  const readUnavailable = failure?.kind === 'not-implemented';
  const saveUnavailable = saveFailure?.failure.kind === 'not-implemented';
  const editUnavailableReason =
    readUnavailable || saveUnavailable
      ? 'Not implemented by the emulator'
      : failure
        ? 'Refresh registry scanning before editing.'
        : 'Registry scanning is loading.';

  function handleEdit() {
    if (editing) return;
    setSaveFailure(undefined);
    setEditing(true);
    refresh();
  }

  async function handleSave(input: ScanningReplacement) {
    if (inFlight.current || saveUnavailable || endpoint === undefined) return;

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setSaveFailure(undefined);
    try {
      await putScanning(endpoint, input, signal);
    } catch (error) {
      if (!signal.aborted) {
        setSaveFailure({ failure: failureOf(error, PUT_REGISTRY_SCANNING) });
        inFlight.current = false;
        setPending(false);
      }
      return;
    }

    if (signal.aborted) return;
    flash.show([{ type: 'success', content: 'Registry scanning saved.' }]);
    await invalidateScanning(queryClient, endpoint);
    if (!signal.aborted) {
      inFlight.current = false;
      setPending(false);
      setEditing(false);
      refresh();
    }
  }

  return (
    <>
      <Container
        header={
          <Header
            variant="h2"
            actions={
              <SpaceBetween size="xs" direction="horizontal">
                <Button
                  ariaLabel="Refresh registry scanning"
                  iconName="refresh"
                  disabled={endpoint === undefined || editing || readUnavailable}
                  disabledReason={readUnavailable ? 'Not implemented by the emulator' : undefined}
                  onClick={refresh}
                />
                <Button
                  ariaLabel="Edit registry scanning"
                  disabled={data === undefined || saveUnavailable}
                  disabledReason={editUnavailableReason}
                  onClick={handleEdit}
                >
                  Edit
                </Button>
              </SpaceBetween>
            }
          >
            Registry scanning
          </Header>
        }
      >
        <SpaceBetween size="m">
          {saveUnavailable && !editing && (
            <Alert type="info" header="Not implemented by the emulator">
              The emulator answered 501 Not Implemented for {PUT_REGISTRY_SCANNING}.
            </Alert>
          )}
          {data === undefined ? (
            <ScanningReadStatus connection={connection} failure={failure} onRetry={refresh} />
          ) : (
            <ScanningReadout data={data} />
          )}
        </SpaceBetween>
      </Container>
      {editing && (
        <RegistryScanningEditor
          connection={connection}
          data={data}
          readFailure={failure}
          saveRefusal={saveFailure}
          pending={pending}
          onRetry={refresh}
          onDismiss={() => setEditing(false)}
          onSave={(input) => void handleSave(input)}
        />
      )}
    </>
  );
}

function ScanningReadout({
  data: { registryId, scanningConfiguration },
}: {
  data: GetRegistryScanningConfigurationResponse;
}) {
  const rules = scanningConfiguration?.rules ?? [];
  return (
    <SpaceBetween size="m">
      <KeyValuePairs
        columns={2}
        minColumnWidth={160}
        items={[
          {
            label: 'Registry ID',
            value: <CopyValue label="Registry ID" kind="fixed" value={registryId} none="-" />,
          },
          {
            label: 'Scan type',
            value: <ValueText kind="fixed" value={scanningConfiguration?.scanType} none="-" />,
          },
        ]}
      />
      {scanningConfiguration === undefined ? (
        <Box>No scanning configuration</Box>
      ) : rules.length === 0 ? (
        <Box>No scanning rules</Box>
      ) : (
        rules.map(({ scanFrequency, repositoryFilters }, index) => (
          <section key={index} aria-label={`Rule ${index + 1}`}>
            <SpaceBetween size="xs">
              <Box variant="h3">Rule {index + 1}</Box>
              <KeyValuePairs
                columns={2}
                items={[
                  { label: 'Scan frequency', value: <ValueText kind="fixed" value={scanFrequency} none="-" /> },
                  {
                    label: 'Repository filters',
                    value: repositoryFilters?.length ? (
                      <SpaceBetween size="xxxs">
                        {repositoryFilters.map(({ filter, filterType }, position) => (
                          <div key={position}>
                            <ValueText kind="name" value={filter} none="-" />
                            {filterType && (
                              <>
                                {' '}
                                (<ValueText kind="fixed" value={filterType} />)
                              </>
                            )}
                          </div>
                        ))}
                      </SpaceBetween>
                    ) : (
                      'No repository filters'
                    ),
                  },
                ]}
              />
            </SpaceBetween>
          </section>
        ))
      )}
    </SpaceBetween>
  );
}
