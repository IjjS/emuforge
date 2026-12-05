import { TestEventPatternCommand } from '@aws-sdk/client-eventbridge';

import { RequestError, type RequestFailure } from '../../../../../lib/aws/request';
import { sendEvents } from './clients';

export const TEST_EVENT_PATTERN = 'TestEventPattern';

export type PatternTest =
  | { kind: 'matches' }
  | { kind: 'does-not-match' }
  | { kind: 'refused'; field: 'pattern' | 'event'; failure: RequestFailure };

export async function testEventPattern(
  endpoint: string,
  pattern: string,
  event: string,
  signal: AbortSignal,
): Promise<PatternTest> {
  try {
    const answer = await sendEvents(
      endpoint,
      TEST_EVENT_PATTERN,
      (client, abortSignal) =>
        client.send(new TestEventPatternCommand({ EventPattern: pattern, Event: event }), { abortSignal }),
      signal,
    );
    return answer.Result === true ? { kind: 'matches' } : { kind: 'does-not-match' };
  } catch (error) {
    if (error instanceof RequestError && error.failure.kind === 'other') {
      const { failure } = error;
      if (failure.code === 'InvalidEventPatternException') return { kind: 'refused', field: 'pattern', failure };
      if (failure.code === 'ValidationException') return { kind: 'refused', field: 'event', failure };
    }
    throw error;
  }
}
