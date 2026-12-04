import { useState } from 'react';

import { shardCountRange, targetShardCount } from '../stream-changes';
import { UPDATE_OPERATIONS, updateShardCount } from '../update-api';
import { ChangeNumberField, StreamChangeDialog, type StreamChangeProps } from './retention-dialog';

export function ShardCountDialog({ open, name, ...dialog }: StreamChangeProps & { open: number }) {
  const [value, setValue] = useState(String(open));
  const next = targetShardCount(value, open);
  const { min, max } = shardCountRange(open);

  return (
    <StreamChangeDialog
      {...dialog}
      title="Change shard count"
      operation={UPDATE_OPERATIONS.updateShardCount}
      canSave={next !== undefined && next !== open}
      save={async (endpoint, signal) => {
        if (next === undefined) return undefined;
        await updateShardCount(endpoint, name, next, signal);
        return `The shard count of ${name} is changing to ${next}.`;
      }}
      fields={(pending, submit) => (
        <ChangeNumberField
          label="Shard count"
          rule={`${min} to ${max}. The stream has ${open} open; the emulator takes from half to double that.`}
          value={value}
          invalid={next === undefined}
          pending={pending}
          onChange={setValue}
          onSubmit={submit}
        />
      )}
    />
  );
}
