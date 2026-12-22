import { TestDNSAnswerCommand, type RRType, type TestDNSAnswerResponse } from '@aws-sdk/client-route-53';

import { sendRequest, type RequestFailure } from '../../../../../lib/aws/request';
import { route53Client } from './client';

export const TEST_DNS_ANSWER = 'TestDNSAnswer';

export type DnsAnswer = TestDNSAnswerResponse;

export function isMissingDnsAnswerZone(failure: RequestFailure): boolean {
  return (
    failure.operation === TEST_DNS_ANSWER &&
    failure.kind === 'other' &&
    failure.sessionRefused !== true &&
    failure.code === 'NoSuchHostedZone'
  );
}

export async function testDnsAnswer(
  endpoint: string,
  zoneId: string,
  name: string,
  type: RRType,
  signal: AbortSignal,
): Promise<DnsAnswer> {
  const command = new TestDNSAnswerCommand({ HostedZoneId: zoneId, RecordName: name, RecordType: type });
  const { RecordName, RecordType, ResponseCode, RecordData, Nameserver, Protocol } = await sendRequest(
    TEST_DNS_ANSWER,
    (abortSignal) => route53Client(endpoint).send(command, { abortSignal }),
    signal,
  );
  return { RecordName, RecordType, ResponseCode, RecordData, Nameserver, Protocol };
}
