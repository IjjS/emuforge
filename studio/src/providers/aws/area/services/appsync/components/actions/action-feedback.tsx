import Alert from '@cloudscape-design/components/alert';

import type { RequestFailure } from '../../../../../../../lib/aws/request';
import { actionFailureItem } from '../../../../components/failure-states';

export function ActionFeedback({ failure }: { failure: RequestFailure }) {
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
  return (
    <div role="alert">
      <Alert type={item.type} header={header}>
        {content}
      </Alert>
    </div>
  );
}
