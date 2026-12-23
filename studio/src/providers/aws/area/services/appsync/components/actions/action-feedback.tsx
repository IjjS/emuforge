import Alert from '@cloudscape-design/components/alert';

import type { RequestFailure } from '../../../../../../../lib/aws/request';
import { DialogRefusal } from '../../../../components/dialog-refusal';
import { actionFailureItem } from '../../../../components/failure-states';

export function ActionFeedback({ failure, occurrence }: { failure: RequestFailure; occurrence?: object }) {
  const item = actionFailureItem(failure, failure.operation, undefined);
  let header = item.header;
  let content = item.content;
  switch (failure.kind) {
    case 'engine-did-not-answer':
      header = 'The EmuForge engine is not answering. Check the engine connection.';
      content = `${failure.operation} failed.`;
      break;
    case 'emulator-did-not-answer':
      header = 'The emulator is not answering. Check the emulator connection.';
      content = `${failure.operation} failed.${failure.message ? ` ${failure.message}` : ''}`;
      break;
    case 'other':
      header = `${failure.operation} failed.`;
      break;
  }
  const alert = (
    <Alert type={item.type} header={header}>
      {content}
    </Alert>
  );

  return occurrence === undefined ? (
    <div role="alert">{alert}</div>
  ) : (
    <DialogRefusal occurrence={occurrence}>{alert}</DialogRefusal>
  );
}
