import FormField from '@cloudscape-design/components/form-field';
import Link from '@cloudscape-design/components/link';
import type { SelectProps } from '@cloudscape-design/components/select';
import type { ReactNode, Ref } from 'react';

import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { lambdaFunctionChoices, type LambdaFunctionChoice } from '../../../components/lambda-function-choices';
import { CREATE_FUNCTION_PATH, CREATE_QUEUE_PATH } from '../../../components/resource-paths';
import { useFollow } from '../../../components/use-follow';
import { noQueuesText, queueChoices, type QueueItem } from '../../../components/queue-topic-choices';
import type { DeliveryProtocol } from '../api';
import { queueFieldDescription } from '../format';

// S4's choice of the endpoint (issue 536, design task 2 step 2; issue 681, T3): the queues or the functions the
// emulator holds, chosen from the area's own sources (`queue-topic-choices.ts`, `lambda-function-choices.ts`), read
// again on each opening. The queues are narrowed by the topic's type: a standard topic delivers to standard queues
// only, a FIFO topic to both kinds. Until the topic's type is known the field reads nothing.

/** The endpoint chosen: a queue as the area's list gave it (its ARN and URL), a function by its ARN. */
export type EndpointChoice = ({ protocol: 'sqs' } & QueueItem) | ({ protocol: 'lambda' } & LambdaFunctionChoice);

/** The way to the create form, under the field, so an empty list still leads to making what it would hold. */
function CreateLink({ path, children }: { path: string; children: string }) {
  const follow = useFollow();
  return (
    <>
      None to choose?{' '}
      <Link href={path} onFollow={follow}>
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
  protocol: DeliveryProtocol;
  /** Whether the topic is FIFO; `undefined` while its type is not yet read, which holds the choices. */
  topicFifo: boolean | undefined;
  value: EndpointChoice | undefined;
  onChange: (choice: EndpointChoice) => void;
  /** The field's message after a failed check. */
  errorText?: ReactNode;
  /** The select, so the form can move focus to it. */
  selectRef?: Ref<SelectProps.Ref>;
}

function QueueField({
  engineOrigin,
  connection,
  topicFifo,
  value,
  onChange,
  errorText,
  selectRef,
}: EndpointSelectProps) {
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

function FunctionField({
  engineOrigin,
  connection,
  topicFifo,
  value,
  onChange,
  errorText,
  selectRef,
}: EndpointSelectProps) {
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
 * The field "Queue" or "Function" of S4. Each protocol has its own listing, mounted while that protocol is chosen, so a
 * change of protocol starts its choices from the first page.
 */
export function EndpointSelect(props: EndpointSelectProps) {
  return props.protocol === 'sqs' ? <QueueField key="sqs" {...props} /> : <FunctionField key="lambda" {...props} />;
}
