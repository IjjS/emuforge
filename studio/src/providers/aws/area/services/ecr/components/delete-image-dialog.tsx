import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem } from '../../../components/failure-states';
import type { FlashItem } from '../../../components/page-flash';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { imageTagsText } from '../image-format';
import { DELETE_IMAGE, deleteImage } from '../images-api';

interface DeleteImageDialogProps {
  endpoint: string;
  name: string;
  digest: string;
  tags: readonly string[];
  onDeleted: (digest: string) => void;
  onDismiss: () => void;
  onUnavailable: () => void;
}

export function DeleteImageDialog({
  endpoint,
  name,
  digest,
  tags,
  onDeleted,
  onDismiss,
  onUnavailable,
}: DeleteImageDialogProps) {
  const pageSignal = usePageSignal();
  const inFlight = useRef(false);
  const [typed, setTyped] = useState('');
  const [pending, setPending] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [feedback, setFeedback] = useState<FlashItem>();
  const canConfirm = typed === 'delete' && !pending && !unavailable;

  function handleDismiss() {
    if (!inFlight.current) onDismiss();
  }

  async function handleConfirm() {
    if (!canConfirm || inFlight.current) return;
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setFeedback(undefined);

    try {
      const result = await deleteImage(endpoint, name, digest, signal);
      if (signal.aborted) return;
      if (result.kind === 'deleted') {
        onDeleted(digest);
      } else if (result.code === undefined) {
        setFeedback({
          type: 'error',
          header: `${DELETE_IMAGE} failed`,
          content: <>The emulator did not report the image as deleted. {result.reason}</>,
        });
      } else {
        setFeedback(
          actionFailureItem(
            {
              kind: 'other',
              operation: DELETE_IMAGE,
              code: result.code,
              ...(result.reason === undefined ? {} : { message: result.reason }),
            },
            DELETE_IMAGE,
            endpoint,
          ),
        );
      }
    } catch (error) {
      if (signal.aborted) return;
      const failure = failureOf(error, DELETE_IMAGE);
      const item = actionFailureItem(failure, DELETE_IMAGE, endpoint);
      setFeedback(
        failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer'
          ? {
              ...item,
              content: (
                <>
                  {DELETE_IMAGE} failed. {item.content}
                </>
              ),
            }
          : item,
      );
      if (failure.kind === 'not-implemented') {
        setUnavailable(true);
        onUnavailable();
      }
    } finally {
      if (!signal.aborted) {
        inFlight.current = false;
        setPending(false);
      }
    }
  }

  return (
    <AreaModal
      visible
      header="Delete image?"
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button variant="primary" disabled={!canConfirm} loading={pending} onClick={() => void handleConfirm()}>
              Delete
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box variant="p">
          The image is removed from your local emulator with every tag that names it. This cannot be undone.
        </Box>
        <KeyValuePairs
          items={[
            { label: 'Digest', value: <ValueText kind="name" value={digest} /> },
            {
              label: 'Tags',
              value: (
                <SpaceBetween size="xxxs">
                  {imageTagsText(tags).map((tag, index) => (
                    <ValueText kind="name" value={tag} key={index} />
                  ))}
                </SpaceBetween>
              ),
            },
          ]}
        />
        {feedback && (
          <DialogRefusal occurrence={feedback}>
            <Alert type={feedback.type} header={feedback.header}>
              {feedback.content}
            </Alert>
          </DialogRefusal>
        )}
        <FormField label="To confirm, type delete.">
          <Input
            value={typed}
            readOnly={pending}
            autoComplete={false}
            spellcheck={false}
            onChange={({ detail }) => setTyped(detail.value)}
            onKeyDown={({ detail }) => {
              if (detail.key === 'Enter' && !detail.isComposing) void handleConfirm();
            }}
          />
        </FormField>
      </SpaceBetween>
    </AreaModal>
  );
}
