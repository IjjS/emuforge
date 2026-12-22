import Alert from '@cloudscape-design/components/alert';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { refusalMessage, reportedNotImplementedMessage, type RequestFailure } from '../../../../../lib/aws/request';
import { Code, CodeAndMessage, ReadFailure } from '../../components/failure-states';
import { DialogRefusal } from '../../components/dialog-refusal';
import type { FlashItem } from '../../components/page-flash';
import { useFollow } from '../../components/use-follow';
import { TEMPLATES_PATH } from './template-paths';

export function TemplateListLink() {
  const handleFollow = useFollow();
  return (
    <Link href={TEMPLATES_PATH} onFollow={handleFollow}>
      Back to repository creation templates
    </Link>
  );
}

function templateFailure(failure: RequestFailure, fallback: string) {
  switch (failure.kind) {
    case 'not-implemented': {
      const message = reportedNotImplementedMessage(failure);
      return {
        type: 'info' as const,
        title: 'Not implemented by the emulator',
        detail: (
          <>
            The emulator answered 501 Not Implemented for <Code>{failure.operation}</Code>.
            {message === undefined ? '' : ` ${message}`}
          </>
        ),
      };
    }
    case 'access-denied':
      return {
        type: 'error' as const,
        title: 'Access denied',
        detail: (
          <>
            <Code>{failure.operation}</Code> was refused. {refusalMessage(failure)}
          </>
        ),
      };
    case 'engine-did-not-answer':
      return {
        type: 'error' as const,
        title: 'The engine is not answering',
        detail: (
          <>
            <Code>{failure.operation}</Code> could not be completed. Check the engine connection.
          </>
        ),
      };
    case 'emulator-did-not-answer':
      return {
        type: 'error' as const,
        title: 'The emulator is not answering',
        detail: (
          <>
            <Code>{failure.operation}</Code> could not be completed. {refusalMessage(failure)} Check the emulator in
            Connection status.
          </>
        ),
      };
    case 'other':
      return {
        type: 'error' as const,
        title: fallback,
        detail: (
          <>
            <Code>{failure.operation}</Code> returned{' '}
            <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />
          </>
        ),
      };
  }
}

interface TemplateReadFailureProps {
  failure: RequestFailure;
  resource: string;
  onRetry: () => void;
}

export function TemplateReadFailure({ failure, resource, onRetry }: TemplateReadFailureProps) {
  const { type, title, detail } = templateFailure(failure, `The ${resource} could not be read`);
  return (
    <ReadFailure
      state={{ type, first: title, firstText: title, detail, recovery: failure.kind === 'emulator-did-not-answer' }}
      onRetry={onRetry}
    />
  );
}

interface TemplateActionFailureProps {
  failure: RequestFailure;
  action: string;
  missing?: boolean;
}

function ConnectionStatusLink() {
  const handleFollow = useFollow();
  return (
    <Link href="/" onFollow={handleFollow}>
      Connection status
    </Link>
  );
}

// eslint-disable-next-line react-refresh/only-export-components -- the same failure appears in a modal or in the area flash
export function templateActionFailureItem({ failure, action, missing }: TemplateActionFailureProps): FlashItem {
  const { type, title, detail } = templateFailure(failure, `${action} failed`);
  return {
    type,
    header: title,
    content: (
      <SpaceBetween size="xxs">
        <div>{detail}</div>
        {failure.kind === 'emulator-did-not-answer' && <ConnectionStatusLink />}
        {missing && <TemplateListLink />}
      </SpaceBetween>
    ),
  };
}

export function TemplateActionFailure({ occurrence, ...props }: TemplateActionFailureProps & { occurrence?: object }) {
  const item = templateActionFailureItem(props);
  const alert = (
    <Alert type={item.type} header={item.header}>
      {item.content}
    </Alert>
  );
  return occurrence === undefined ? (
    <div role="alert">{alert}</div>
  ) : (
    <DialogRefusal occurrence={occurrence}>{alert}</DialogRefusal>
  );
}
