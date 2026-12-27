import { ConfirmDialog } from '../../../components/confirm-dialog';
import { ValueText } from '../../../components/value-text';

// "Delete subscription?" (issue 536, design task 5 step 1), from S3's "Subscriptions": the area's `ConfirmDialog`,
// confirmed by typing `delete`. It names the endpoint and the topic and, for a queue or a function, says its policy
// is left as it is.

export interface DeleteSubscriptionDialogProps {
  visible: boolean;
  /** The endpoint's name, or a whole URL, email address or phone number. */
  endpointName: string;
  /** The topic's name. */
  topicName: string;
  /** The endpoint is a queue or a function, whose policy stays; an endpoint of another protocol has none. */
  hasPolicy?: boolean;
  /** `Unsubscribe` is in flight: neither button acts, and the dialog stays. */
  pending: boolean;
  onConfirm: () => void;
  onDismiss: () => void;
}

export function DeleteSubscriptionDialog({
  visible,
  endpointName,
  topicName,
  hasPolicy = true,
  pending,
  onConfirm,
  onDismiss,
}: DeleteSubscriptionDialogProps) {
  return (
    <ConfirmDialog
      visible={visible}
      header="Delete subscription?"
      body={
        <>
          <ValueText kind="text" value="The subscription of " />
          <ValueText kind="address" value={endpointName} />
          <ValueText kind="text" value=" to " />
          <ValueText kind="name" value={topicName} />
          <ValueText
            kind="text"
            value={
              hasPolicy ? ' is deleted. The policy of the queue or the function is left as it is.' : ' is deleted.'
            }
          />
        </>
      }
      word="delete"
      action="Delete"
      pending={pending}
      onConfirm={onConfirm}
      onDismiss={onDismiss}
    />
  );
}
