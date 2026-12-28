import { RequestError } from '../../../../../../lib/aws/request';

/** The members of a destination whose value is itself a secret, wherever they are nested. */
const SECRET_MEMBERS: ReadonlySet<string> = new Set([
  'HECToken',
  'AccessKey',
  'Password',
  'PrivateKey',
  'KeyPassphrase',
]);

const HIDDEN = '[hidden]';

function secretsIn(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([member, held]) =>
    SECRET_MEMBERS.has(member) && typeof held === 'string' && held !== '' ? [held] : secretsIn(held),
  );
}

/** `error` with every secret of `input` hidden from its code and message, which can quote what was sent. */
export function withoutSecrets(error: unknown, input: object): unknown {
  if (!(error instanceof RequestError)) return error;
  // The longest first, so a secret that holds another one leaves nothing of itself behind.
  const secrets = secretsIn(input).sort((a, b) => b.length - a.length);
  const { failure } = error;
  const texts = ['code' in failure ? failure.code : '', 'message' in failure ? (failure.message ?? '') : ''];
  if (!secrets.some((secret) => texts.some((text) => text.includes(secret)))) return error;

  const hide = (text: string) => secrets.reduce((kept, secret) => kept.replaceAll(secret, HIDDEN), text);
  if (failure.kind === 'other') {
    return new RequestError({
      ...failure,
      code: hide(failure.code),
      ...(failure.message !== undefined && { message: hide(failure.message) }),
    });
  }
  return 'message' in failure ? new RequestError({ ...failure, message: hide(failure.message) }) : error;
}
