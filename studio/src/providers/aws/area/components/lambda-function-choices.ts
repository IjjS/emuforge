import { LambdaClient, ListFunctionsCommand } from '@aws-sdk/client-lambda';

import { createAwsClient } from '../../../../lib/aws/client-factory';
import { sendRequest } from '../../../../lib/aws/request';
import type { ChoiceSource } from './use-paged-choices';
import type { TokenPage } from './use-token-listing';

// Lambda's functions as the choices of a form's field (issue 679, design "What is shared"): a function that a form
// names by its ARN, S3's notification destination and Secrets Manager's rotation function. One page of
// `ListFunctions` at a time by the API's own marker; the list has no filter. A part of the area no service owns has
// no `api.ts` to hand its client from, so it hands Lambda's client class to the factory itself, one client per engine
// endpoint. It names no service's folder.

/** The operation of the choices, as a failure names it. */
export const LIST_FUNCTIONS = 'ListFunctions';

/** A function as a field offers it: its unqualified ARN, which a form sends, and what the list shows of it. */
export interface LambdaFunctionChoice {
  arn: string;
  name: string;
  runtime?: string;
  description?: string;
}

const clients = new Map<string, LambdaClient>();

function lambdaClient(endpoint: string): LambdaClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(LambdaClient, { endpoint });
    clients.set(endpoint, client);
  }
  return client;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** One page of `ListFunctions`, its `Marker` passed on when it gave one. */
async function listFunctionPage(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<LambdaFunctionChoice>> {
  const output = await sendRequest(
    LIST_FUNCTIONS,
    (abortSignal) =>
      lambdaClient(endpoint).send(new ListFunctionsCommand(marker === undefined ? {} : { Marker: marker }), {
        abortSignal,
      }),
    signal,
  );
  const items = (output.Functions ?? []).flatMap((fn): LambdaFunctionChoice[] => {
    const arn = text(fn.FunctionArn);
    const name = text(fn.FunctionName);
    if (arn === undefined || name === undefined) {
      return [];
    }
    const choice: LambdaFunctionChoice = { arn, name };
    const runtime = text(fn.Runtime);
    if (runtime !== undefined) {
      choice.runtime = runtime;
    }
    const description = text(fn.Description);
    if (description !== undefined) {
      choice.description = description;
    }
    return [choice];
  });
  const next = text(output.NextMarker);
  return next === undefined ? { items } : { items, next };
}

/**
 * The functions of the account as a field's source: the value its unqualified ARN, the label its name, the
 * description "{runtime} · {description}" with a part the emulator did not give left out. Read again from the emulator
 * each time the field is opened again, so a function made in another tab is offered.
 */
export function lambdaFunctionChoices(endpoint: string | undefined): ChoiceSource<LambdaFunctionChoice> {
  return {
    key: ['aws', 'area', 'lambda-function-choices'],
    endpoint,
    operation: LIST_FUNCTIONS,
    readAgainOnOpen: true,
    read: (at, _text, token, signal) => listFunctionPage(at, token, signal),
    optionOf: (fn) => {
      const description = [fn.runtime, fn.description].filter((part) => part !== undefined).join(' · ');
      return {
        value: fn.arn,
        label: fn.name,
        ...(description === '' ? {} : { description }),
      };
    },
  };
}
