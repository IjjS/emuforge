import type { KeyMetadata } from '@aws-sdk/client-kms';

import { importsKeySpec } from '../../import-api';
import { isReplica } from '../../material-api';

/** Whether the key is a replica without material, which takes only the bytes its primary has. */
export function needsPrimaryMaterial(metadata: KeyMetadata): boolean {
  return metadata.KeyState === 'PendingImport' && isReplica(metadata) && importsKeySpec(metadata);
}
