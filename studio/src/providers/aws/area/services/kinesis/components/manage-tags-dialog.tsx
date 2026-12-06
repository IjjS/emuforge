import Box from '@cloudscape-design/components/box';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';

import { reportedServiceCode, refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import { TagEditor, type TagEditorRef } from '../../../components/tag-editor';
import {
  MAX_TAGS,
  TAG_LIMIT_MESSAGE,
  tagsToRecord,
  validateTags,
  type Tag,
  type TagErrors,
} from '../../../components/tags';
import { failureOf } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { streamTagChanges } from '../stream-changes';
import { hasEmptyTagKey } from '../stream-format';
import type { StreamTagsState } from '../stream-queries';
import { StreamChangeDialog, type StreamChangeProps } from './retention-dialog';

interface ManageTagsDialogProps extends Omit<StreamChangeProps, 'name'> {
  initialTags: readonly Tag[];
  state: StreamTagsState;
  removeTags: (endpoint: string, keys: string[], signal: AbortSignal) => Promise<void>;
  putTags: (endpoint: string, tags: Record<string, string>, signal: AbortSignal) => Promise<void>;
  operations: { remove: string; put: string };
  savedMessage: string;
  onPartialSave: (message: string) => void;
}

function unchanged(before: Record<string, string>, tag: Tag) {
  return Object.hasOwn(before, tag.key) && before[tag.key] === tag.value;
}

function validateChanges(before: Record<string, string>, rows: readonly Tag[], lockedCount: number) {
  const validated = validateTags(rows);
  const counts = new Map<string, number>();
  for (const { key } of rows) counts.set(key, (counts.get(key) ?? 0) + 1);
  const kept = new Set<string>();
  return {
    rows: rows.map((row, index): TagErrors => {
      if (unchanged(before, row) && !kept.has(row.key)) {
        kept.add(row.key);
        return {};
      }
      const issues = validated.rows[index] ?? {};
      if (issues.key === undefined && (counts.get(row.key) ?? 0) > 1) {
        return { ...issues, key: 'Enter a unique tag key.' };
      }
      return issues;
    }),
    limit: rows.length + lockedCount > MAX_TAGS ? TAG_LIMIT_MESSAGE : undefined,
  };
}

function partialMessage(failure: RequestFailure) {
  let reason: string;
  if (failure.kind === 'not-implemented') {
    reason = 'Not implemented by the emulator';
  } else if (failure.kind === 'engine-did-not-answer') {
    reason = 'The EmuForge engine did not answer';
  } else {
    const code = failure.kind === 'other' ? failure.code : reportedServiceCode(failure);
    reason = [code, refusalMessage(failure)].filter(Boolean).join(': ');
  }
  return `The removals were saved. The added and changed tags were not: ${failure.operation}: ${reason}`;
}

export function ManageTagsDialog({
  initialTags,
  state,
  removeTags,
  putTags,
  operations,
  savedMessage,
  onPartialSave,
  ...dialog
}: ManageTagsDialogProps) {
  const [rows, setRows] = useState(() => initialTags.filter((tag) => !hasEmptyTagKey(tag)));
  const [baseline, setBaseline] = useState(initialTags);
  const latest = state.kind === 'ready' ? state.tags : undefined;
  const [previousRead, setPreviousRead] = useState(latest);
  const [showValidation, setShowValidation] = useState(false);
  const [partialFailure, setPartialFailure] = useState<string>();
  const editor = useRef<TagEditorRef>(null);

  if (latest !== previousRead) {
    setPreviousRead(latest);
    if (latest !== undefined) setBaseline(latest);
  }

  const locked = baseline.filter(hasEmptyTagKey);
  const before = tagsToRecord(baseline.filter((tag) => !hasEmptyTagKey(tag)));
  const { remove, put } = streamTagChanges(baseline, rows);
  const adding = Object.keys(put).length > 0;
  const changed =
    rows.length !== baseline.length - locked.length || remove.length > 0 || rows.some((row) => !unchanged(before, row));
  const errors = showValidation ? validateChanges(before, rows, locked.length) : undefined;

  return (
    <StreamChangeDialog
      {...dialog}
      title="Manage tags"
      operation={remove.length > 0 ? operations.remove : operations.put}
      canSave={changed && (partialFailure === undefined || state.kind !== 'loading')}
      partialFailure={partialFailure}
      save={async (endpoint, signal) => {
        const validation = validateChanges(before, rows, locked.length);
        const firstError = validation.rows.findIndex((row) => row.key !== undefined || row.value !== undefined);
        if (firstError >= 0 || validation.limit !== undefined) {
          setShowValidation(true);
          const error = validation.rows[firstError];
          if (error !== undefined) editor.current?.focus(firstError, error.key !== undefined ? 'key' : 'value');
          return undefined;
        }

        setPartialFailure(undefined);
        if (remove.length > 0) await removeTags(endpoint, remove, signal);
        if (adding) {
          try {
            await putTags(endpoint, put, signal);
          } catch (error) {
            if (!signal.aborted && remove.length > 0) {
              const message = partialMessage(failureOf(error, operations.put));
              setBaseline(baseline.filter(({ key }) => !remove.includes(key)));
              setPartialFailure(message);
              onPartialSave(message);
            }
            throw error;
          }
        }
        return savedMessage;
      }}
      fields={(pending) => (
        <SpaceBetween size="s">
          {locked.map(({ value }) => (
            <Box key="">
              This tag has an empty key, which the emulator cannot be asked to remove.{' '}
              <ValueText kind="text" value={value} />
            </Box>
          ))}
          <TagEditor ref={editor} tags={rows} errors={errors} disabled={pending} onChange={setRows} />
        </SpaceBetween>
      )}
    />
  );
}
