import type { ChoiceOption, ChoiceSource } from '../../../../components/use-paged-choices';
import type { TokenPage } from '../../../../components/use-token-listing';
import { sendRequest, type RequestFailure } from '../../../../../../../lib/aws/request';

/** How many entries one page of these choices asks for, unless the caller names another number. */
export const CHOICE_PAGE_SIZE = 50;

/** The send of one service: one client per engine endpoint, and every call by its operation's name. */
export function senderOf<C>(create: (endpoint: string) => C) {
  const clients = new Map<string, C>();
  return <T>(
    endpoint: string,
    operation: string,
    send: (client: C, abortSignal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
  ): Promise<T> =>
    sendRequest(
      operation,
      (abortSignal) => {
        let client = clients.get(endpoint);
        if (client === undefined) {
          client = create(endpoint);
          clients.set(endpoint, client);
        }
        return send(client, abortSignal);
      },
      signal,
    );
}

export function pageOf<T>(items: T[], next: string | undefined): TokenPage<T> {
  return next === undefined || next === '' ? { items } : { items, next };
}

/** The key of a source, every parent its choices depend on among `parts`. */
export const choiceKey = (...parts: readonly unknown[]) => ['aws', 'firehose', 'choices', ...parts];

/** The settings of every source here: read again on each opening, a typed text narrowing the choices read. */
export const HELD = { filtering: 'local', readAgainOnOpen: true } as const satisfies Partial<ChoiceSource<unknown>>;

export function described(...details: readonly (string | undefined)[]): Pick<ChoiceOption, 'description'> {
  const description = details.filter((detail) => detail !== undefined && detail !== '').join(' · ');
  return description === '' ? {} : { description };
}

/** An option that is shown and cannot be chosen, since the emulator gave no value a stream could take. */
export function unavailable(reason: string): Pick<ChoiceOption, 'disabled' | 'disabledReason'> {
  return { disabled: true, disabledReason: reason };
}

/** A refusal of one entry in the service's words; `undefined` for a failure that is not about the entry. */
export function entryRefusal(failure: RequestFailure): string | undefined {
  if (failure.kind === 'access-denied') return `${failure.operation} was refused: ${failure.message}`;
  if (failure.kind !== 'other' || failure.sessionRefused === true) return undefined;
  return failure.message === undefined ? failure.code : `${failure.code}: ${failure.message}`;
}
