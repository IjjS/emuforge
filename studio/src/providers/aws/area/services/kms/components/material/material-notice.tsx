import Alert from '@cloudscape-design/components/alert';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { ValueText } from '../../../../components/value-text';
import type { KeyMaterial } from '../../material-api';
import type { SelectedImport } from './material-change';
import type { ReplicaReading } from './use-replica-material';

/** An accepted import whose material a complete readback did not show, and what a later reading confirmed of it. */
export interface HeldImport {
  selected: SelectedImport;
  confirmed: string | undefined;
}

const UNVERIFIED: Readonly<Record<SelectedImport['action'], string>> = {
  stage: 'Could not verify the selected material as pending on this replica.',
  sync: 'Could not verify that this replica uses the current material of its primary.',
};

/** What is said of a held import. */
// eslint-disable-next-line react-refresh/only-export-components -- the notice and what is said of it are one text
export function materialAnnouncement(held: HeldImport | undefined): string {
  return held === undefined ? '' : (held.confirmed ?? UNVERIFIED[held.selected.action]);
}

function listText(materials: readonly KeyMaterial[]): string {
  if (materials.length === 0) return 'no material records';
  return materials
    .map(({ KeyMaterialId, KeyMaterialState }) => `${KeyMaterialId ?? 'no ID'} ${KeyMaterialState ?? 'no state'}`)
    .join(', ');
}

/**
 * An import into a replica that was accepted and not shown by the material of both keys. It belongs above the key's
 * panels and stays until a later reading confirms it, another import is accepted or it is closed.
 */
export function MaterialNotice({
  held,
  answer,
  reading,
  onRefresh,
  onDismiss,
}: {
  held: HeldImport;
  /** The latest reading of both keys, `undefined` while there is none. */
  answer: ReplicaReading | undefined;
  reading: boolean;
  onRefresh: () => void;
  onDismiss: () => void;
}) {
  const { target } = held.selected;
  const confirmed = held.confirmed !== undefined;
  return (
    <div role="group" aria-label="Requested material">
      <Alert
        type={confirmed ? 'success' : 'warning'}
        header={materialAnnouncement(held)}
        dismissible
        dismissAriaLabel="Close the material notice"
        onDismiss={onDismiss}
        action={
          !confirmed && (
            <Button loading={reading} loadingText="Reading both Regions again" onClick={onRefresh}>
              Refresh
            </Button>
          )
        }
      >
        {!confirmed && (
          <SpaceBetween size="xxs">
            <div>
              The import was accepted for <ValueText kind="name" value={target.materialId} /> from {target.region}.
            </div>
            {answer?.outcome === 'complete' && (
              <>
                <div>
                  This replica lists <ValueText kind="text" value={listText(answer.replica.materials)} />.
                </div>
                {answer.primary !== undefined && (
                  <div>
                    Its primary lists <ValueText kind="text" value={listText(answer.primary.materials)} />.
                  </div>
                )}
              </>
            )}
          </SpaceBetween>
        )}
      </Alert>
    </div>
  );
}
