import FormField from '@cloudscape-design/components/form-field';
import Link from '@cloudscape-design/components/link';
import type { SelectProps } from '@cloudscape-design/components/select';
import { useImperativeHandle, useRef, type Ref } from 'react';

import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { lambdaFunctionChoices, type LambdaFunctionChoice } from '../../../components/lambda-function-choices';
import { CREATE_FUNCTION_PATH, CREATE_QUEUE_PATH } from '../../../components/resource-paths';
import { noQueuesText, queueChoices, type QueueItem } from '../../../components/queue-topic-choices';
import type { DeliveryProtocol, SubscriptionProtocol } from '../api';
import type { EndpointChoice, EndpointErrors } from '../endpoint-choices';
import { queueFieldDescription } from '../format';
import { AddressField, ApplicationFields, StreamFields, type EndpointFieldRef } from './protocol-fields';

// S4's choice of the endpoint (issue 536, design task 2 step 2; issue 681, T3): the queues or the functions the
// emulator holds, chosen from the area's own sources (`queue-topic-choices.ts`, `lambda-function-choices.ts`), read
// again on each opening. The queues are narrowed by the topic's type: a standard topic delivers to standard queues
// only, a FIFO topic to both kinds. Until the topic's type is known the field reads nothing. The fields of the other
// protocols are `protocol-fields.tsx`'s (issue 546, R2).

/** The way to the create form, in a new tab so the form keeps its choices, under the field whether or not the list is empty. */
function CreateLink({ path, children }: { path: string; children: string }) {
  return (
    <>
      Not in the list?{' '}
      <Link href={path} external target="_blank" externalIconAriaLabel="Opens in a new tab">
        {children}
      </Link>
    </>
  );
}

/** The field's label for `protocol`: "Queue" or "Function". */
const LABELS: Record<DeliveryProtocol, string> = { sqs: 'Queue', lambda: 'Function' };

export interface EndpointSelectProps {
  /** The engine's address; nothing is read before it is known. */
  engineOrigin: string | undefined;
  connection: AreaConnection;
  protocol: SubscriptionProtocol;
  /** Whether the topic is FIFO; `undefined` while its type is not yet read, which holds the choices. */
  topicFifo: boolean | undefined;
  value: EndpointChoice | undefined;
  onChange: (choice: EndpointChoice) => void;
  /** The fields' messages after a failed check. */
  errors?: EndpointErrors | undefined;
  /** Moves focus to the first field that is not filled. */
  ref?: Ref<EndpointFieldRef> | undefined;
}

function QueueField({ engineOrigin, connection, topicFifo, value, onChange, errors, ref }: EndpointSelectProps) {
  const selectRef = useRef<SelectProps.Ref>(null);
  useImperativeHandle(ref, () => ({ focus: () => selectRef.current?.focus() }), []);
  const errorText = errors?.endpoint;
  const kind = topicFifo === true ? 'any' : 'standard';
  const source = { ...queueChoices(engineOrigin, { kind }), ready: topicFifo !== undefined };
  const description = topicFifo === undefined ? undefined : queueFieldDescription(topicFifo);
  return (
    <FormField
      label={LABELS.sqs}
      errorText={errorText}
      description={description}
      constraintText={<CreateLink path={CREATE_QUEUE_PATH}>Create queue</CreateLink>}
    >
      <ChoiceSelect<QueueItem>
        source={source}
        connection={connection}
        things="queues"
        none={noQueuesText(kind)}
        placeholder="Choose a queue"
        invalid={errorText !== undefined}
        selectRef={selectRef}
        triggerVariant="option"
        value={value?.protocol === 'sqs' ? value : undefined}
        onChange={(queue) => {
          if (queue !== undefined) {
            onChange({ protocol: 'sqs', ...queue });
          }
        }}
      />
    </FormField>
  );
}

function FunctionField({ engineOrigin, connection, topicFifo, value, onChange, errors, ref }: EndpointSelectProps) {
  const selectRef = useRef<SelectProps.Ref>(null);
  useImperativeHandle(ref, () => ({ focus: () => selectRef.current?.focus() }), []);
  const errorText = errors?.endpoint;
  const source = { ...lambdaFunctionChoices(engineOrigin), ready: topicFifo !== undefined };
  return (
    <FormField
      label={LABELS.lambda}
      errorText={errorText}
      constraintText={<CreateLink path={CREATE_FUNCTION_PATH}>Create function</CreateLink>}
    >
      <ChoiceSelect<LambdaFunctionChoice>
        source={source}
        connection={connection}
        things="functions"
        none="No functions in the emulator"
        placeholder="Choose a function"
        invalid={errorText !== undefined}
        selectRef={selectRef}
        triggerVariant="option"
        value={value?.protocol === 'lambda' ? value : undefined}
        onChange={(fn) => {
          if (fn !== undefined) {
            onChange({ protocol: 'lambda', ...fn });
          }
        }}
      />
    </FormField>
  );
}

/**
 * The fields of S4's endpoint for the protocol chosen. Each protocol has its own, mounted while that protocol is chosen,
 * so a change of protocol starts its choices from the first page.
 */
export function EndpointSelect(props: EndpointSelectProps) {
  const { protocol, engineOrigin, connection, value, onChange, errors, ref } = props;
  switch (protocol) {
    case 'sqs':
      return <QueueField key="sqs" {...props} />;
    case 'lambda':
      return <FunctionField key="lambda" {...props} />;
    case 'application':
      return (
        <ApplicationFields
          key="application"
          engineOrigin={engineOrigin}
          connection={connection}
          value={value?.protocol === 'application' ? value : undefined}
          onChange={onChange}
          errors={errors}
          ref={ref}
        />
      );
    case 'firehose':
      return (
        <StreamFields
          key="firehose"
          engineOrigin={engineOrigin}
          connection={connection}
          value={value?.protocol === 'firehose' ? value : undefined}
          onChange={onChange}
          errors={errors}
          ref={ref}
        />
      );
    default:
      return (
        <AddressField
          key={protocol}
          protocol={protocol}
          value={value?.protocol === protocol ? value.address : ''}
          onChange={onChange}
          errors={errors}
          ref={ref}
        />
      );
  }
}
