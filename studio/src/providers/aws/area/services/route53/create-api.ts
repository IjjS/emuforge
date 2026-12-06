import { CreateHostedZoneCommand } from '@aws-sdk/client-route-53';

import {
  RequestError,
  UNREADABLE_ANSWER,
  sendRequest,
  untilAborted,
  type RequestFailure,
} from '../../../../../lib/aws/request';
import { route53Client } from './client';
import { hostedZoneId } from './paths';
import { createZoneRequest, type ZoneInput } from './zone-form';

export const CREATE_HOSTED_ZONE = 'CreateHostedZone';

type CreateZoneResult =
  { kind: 'created'; id: string; name: string } | { kind: 'name-refused' | 'vpc-refused'; failure: RequestFailure };

export async function createHostedZone(
  endpoint: string,
  input: ZoneInput,
  signal: AbortSignal,
): Promise<CreateZoneResult> {
  signal.throwIfAborted();
  const client = route53Client(endpoint);
  const region = await untilAborted(client.config.region(), signal);
  const command = new CreateHostedZoneCommand(createZoneRequest(input, region));

  try {
    const answer = await sendRequest(
      CREATE_HOSTED_ZONE,
      (abortSignal) => client.send(command, { abortSignal }),
      signal,
    );
    const zone = answer.HostedZone;
    const id = hostedZoneId(zone?.Id);
    if (id === '' || !zone?.Name) {
      throw new RequestError({
        kind: 'other',
        operation: CREATE_HOSTED_ZONE,
        code: UNREADABLE_ANSWER,
        message: 'No complete hosted zone returned.',
      });
    }
    return { kind: 'created', id, name: zone.Name };
  } catch (error) {
    if (error instanceof RequestError && error.failure.kind === 'other' && error.failure.sessionRefused !== true) {
      const { failure } = error;
      if (failure.code === 'InvalidDomainName') return { kind: 'name-refused', failure };
      if (failure.code === 'InvalidVPCId') return { kind: 'vpc-refused', failure };
    }
    throw error;
  }
}
