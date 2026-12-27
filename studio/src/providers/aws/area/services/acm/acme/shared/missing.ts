import { reportedServiceCode, RequestError } from '../../../../../../../lib/aws/request';

/** The emulator holds no such ACME resource. A read of a child says the same of a missing endpoint. */
export function isAcmeResourceMissing(error: unknown): boolean {
  return error instanceof RequestError && reportedServiceCode(error.failure) === 'ResourceNotFoundException';
}
