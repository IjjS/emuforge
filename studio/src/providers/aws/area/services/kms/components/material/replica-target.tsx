import type { KeyMetadata } from '@aws-sdk/client-kms';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import type { ReactNode } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { useFollow } from '../../../../components/use-follow';
import { ValueText } from '../../../../components/value-text';
import type { MaterialTarget } from '../../import-api';
import { keyPath } from '../../paths';
import { readFailureState } from '../../queries';
import { useRotationRetryFocus } from '../rotation/use-rotation-retry-focus';
import { importGuidance, MATERIAL_DIFFERS, materialDiffers, NO_TARGET, type ReplicaAction } from './replica-actions';
import type { ReplicaMaterialRead } from './use-replica-material';

/** The version of the primary that an import is about, with where it was read. */
export function TargetValues({
  target,
  current,
  differs,
  region,
}: {
  target: MaterialTarget;
  /** The replica's own current material. */
  current: string | undefined;
  /** Whether a read of both keys found that the replica uses other material than its primary. */
  differs: boolean;
  /** The primary's Region, as a link where one can be followed. */
  region?: ReactNode;
}) {
  return (
    <KeyValuePairs
      ariaLabel="Selected material"
      columns={2}
      minColumnWidth={220}
      items={[
        { label: 'Primary Region', value: region ?? <ValueText kind="fixed" value={target.region} /> },
        { label: 'State in the primary', value: <ValueText kind="fixed" value={target.state} /> },
        { label: 'Selected material ID', value: <ValueText kind="name" value={target.materialId} /> },
        {
          label: 'Current material ID of this replica',
          value: (
            <>
              <ValueText kind="name" value={current} none="–" />
              {differs && (
                <div>
                  <StatusIndicator type="warning">{MATERIAL_DIFFERS}</StatusIndicator>
                </div>
              )}
            </>
          ),
        },
      ]}
    />
  );
}

/** `text` with each Region it names as a fixed value, which never breaks inside. */
function WithRegions({ text, regions }: { text: string; regions: readonly string[] }) {
  const pieces = regions.reduce<string[]>(
    (all, region) =>
      all.flatMap((piece) =>
        regions.includes(piece)
          ? [piece]
          : piece.split(region).flatMap((part, index) => (index === 0 ? [part] : [region, part])),
      ),
    [text],
  );
  return pieces.map((piece, index) =>
    // The pieces of one text never move, so their place is their identity.
    regions.includes(piece) ? <ValueText key={index} kind="fixed" value={piece} /> : piece,
  );
}

/** What an import for `target` does to the replica in `home`, as a paragraph. */
export function ActionGuidance({
  action,
  target,
  home,
}: {
  action: ReplicaAction | 'wait';
  target: MaterialTarget;
  home: string;
}) {
  return (
    <Box variant="p">
      <WithRegions text={importGuidance(action, target, home)} regions={[target.region, home]} />
    </Box>
  );
}

/** What the primary selects for an Enabled symmetric replica, with the one import that follows from it. */
export function ReplicaTarget({
  connection,
  keyId,
  home,
  metadata,
  read,
  action,
}: {
  connection: AreaConnection;
  keyId: string;
  home: string;
  metadata: KeyMetadata;
  read: ReplicaMaterialRead;
  action: ReactNode;
}) {
  const handleFollow = useFollow();
  const { heading, retryRegion } = useRotationRetryFocus();
  const { decision, reads, reading } = read;
  const failed = reads.map(({ operation, region, failure }) => {
    const state = failure === undefined ? undefined : readFailureState(failure, connection, `key in ${region}`);
    const place = `${operation} in ${region}`;
    return {
      place,
      region,
      type: state?.type ?? 'warning',
      first: state?.first ?? 'the key was not found',
      firstText: state?.firstText ?? 'the key was not found',
      detail: state?.detail,
    };
  });
  const said =
    decision === undefined
      ? failed.map(({ place, firstText }) => `${place}: ${firstText}.`).join(' ')
      : decision.action === 'none'
        ? `${NO_TARGET} ${decision.reason}`
        : [
            ...(materialDiffers(decision.action, decision.target) ? [`${MATERIAL_DIFFERS}.`] : []),
            importGuidance(decision.action, decision.target, home),
          ].join(' ');
  const retry = (
    <Button variant="inline-link" ariaLabel="Read both Regions again" onClick={read.retry}>
      Retry
    </Button>
  );

  return (
    <Container
      header={
        <Header variant="h2" description="The primary decides which material this replica takes." actions={action}>
          <span ref={heading} tabIndex={-1}>
            Material from the primary
          </span>
        </Header>
      }
    >
      <div className="aws-area-announcer" role="status" aria-label="Primary material read status" aria-atomic="true">
        {said}
      </div>
      {reading && <StatusIndicator type="loading">Reading both Regions…</StatusIndicator>}
      {!reading && decision === undefined && failed.length === 0 && (
        <StatusIndicator type="pending">The primary has not been read.</StatusIndicator>
      )}
      {failed.length > 0 && (
        <div ref={retryRegion}>
          {failed.map(({ place, region, type, first, detail }) => (
            <div key={place}>
              <StatusIndicator type={type}>
                <WithRegions text={place} regions={[region]} />: {first}
              </StatusIndicator>
              {detail !== undefined && <Box variant="small">{detail}</Box>}
            </div>
          ))}
          {retry}
        </div>
      )}
      {decision?.action === 'none' && (
        <div ref={retryRegion}>
          <StatusIndicator type="warning">{NO_TARGET}</StatusIndicator>
          <Box variant="p">{decision.reason}</Box>
          {retry}
        </div>
      )}
      {decision !== undefined && decision.action !== 'none' && (
        <SpaceBetween size="m">
          <TargetValues
            target={decision.target}
            current={metadata.CurrentKeyMaterialId}
            differs={materialDiffers(decision.action, decision.target)}
            region={
              <Link href={keyPath(keyId, decision.target.region)} onFollow={handleFollow}>
                <ValueText kind="fixed" value={decision.target.region} />
              </Link>
            }
          />
          <ActionGuidance action={decision.action} target={decision.target} home={home} />
        </SpaceBetween>
      )}
    </Container>
  );
}
