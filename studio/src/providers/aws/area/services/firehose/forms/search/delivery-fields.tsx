import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { ReactNode } from 'react';

import { partOf, type GroupProps } from '../common/contract';
import { OptionalSection } from '../common/form-fields';
import { LoggingFields, RetryFields } from '../common/group-fields';
import { ProcessingFields } from '../common/processing-fields';
import type { DeliveryDraft } from './delivery';

/** Fields under a heading of their own, inside the destination's section of the page. */
export function FieldSection({
  header,
  description,
  children,
}: {
  header: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <SpaceBetween size="m">
      <Header variant="h3" {...(description !== undefined && { description })}>
        {header}
      </Header>
      {children}
    </SpaceBetween>
  );
}

/** Processing, retry and logging. `buffering` stands before the retry for a family that has buffers of its own. */
export function DeliveryOptionFields({
  path,
  start,
  draft,
  onChange,
  buffering,
}: GroupProps<DeliveryDraft> & { buffering?: ReactNode }) {
  const processing = `${path}.ProcessingConfiguration`;
  const retry = `${path}.RetryOptions`;
  const logging = `${path}.CloudWatchLoggingOptions`;
  return (
    <>
      <OptionalSection
        header="Record processing - optional"
        paths={[processing]}
        defaultExpanded={start.ProcessingConfiguration.Processors.length > 0}
      >
        <ProcessingFields
          path={processing}
          start={start.ProcessingConfiguration}
          draft={draft.ProcessingConfiguration}
          onChange={partOf(onChange, 'ProcessingConfiguration')}
        />
      </OptionalSection>
      <OptionalSection
        header={buffering === undefined ? 'Retry and logging - optional' : 'Buffering, retry and logging - optional'}
        paths={[`${path}.BufferingHints`, retry, logging]}
        // An edit shows what the stream holds.
        defaultExpanded={start.RoleARN !== undefined}
      >
        <div role="group" aria-label="Delivery to the destination">
          <SpaceBetween size="m">
            {buffering}
            <RetryFields
              path={retry}
              start={start.RetryOptions}
              draft={draft.RetryOptions}
              onChange={partOf(onChange, 'RetryOptions')}
            />
            <LoggingFields
              path={logging}
              start={start.CloudWatchLoggingOptions}
              draft={draft.CloudWatchLoggingOptions}
              onChange={partOf(onChange, 'CloudWatchLoggingOptions')}
            />
          </SpaceBetween>
        </div>
      </OptionalSection>
    </>
  );
}
