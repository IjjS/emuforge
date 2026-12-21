import type {
  CreateEmailIdentityRequest,
  CreateEmailIdentityResponse,
  GetEmailIdentityResponse,
  IdentityInfo,
  SendEmailRequest,
  SendEmailResponse,
} from '@aws-sdk/client-sesv2';
import { expect, type StudioCode } from '../../support/request-check';
import { refusal } from './direct';

const base = 'providers/aws/area/services/ses/';
type Call<Args extends unknown[], Result = unknown> = (
  endpoint: string,
  ...args: [...Args, AbortSignal]
) => Promise<Result>;
type Page<T> = { items: T[]; next?: string };
export const reads = (studio: StudioCode) =>
  studio.load<{
    listEmailIdentities: Call<[string | undefined], Page<IdentityInfo>>;
    getEmailIdentity: Call<[string], { found: false } | { found: true; identity: GetEmailIdentityResponse }>;
    senderKind: (type: string | undefined) => string;
  }>(base + 'api.ts');
export const choices = (studio: StudioCode) =>
  studio.load<{ listConfigurationSets: Call<[string | undefined], Page<string>> }>(base + 'configuration-sets.ts');
export const creation = (studio: StudioCode) =>
  studio.load<{ createEmailIdentity: Call<[CreateEmailIdentityRequest], CreateEmailIdentityResponse> }>(
    base + 'create-api.ts',
  );
export const settings = (studio: StudioCode) =>
  studio.load<{
    putEmailIdentityFeedbackAttributes: Call<[string, boolean]>;
    putEmailIdentityDkimAttributes: Call<[string, boolean]>;
    putEmailIdentityConfigurationSetAttributes: Call<[string, string | undefined]>;
    deleteEmailIdentity: Call<[string]>;
  }>(base + 'settings-api.ts');
export const sending = (studio: StudioCode) =>
  studio.load<{ sendEmail: Call<[SendEmailRequest], SendEmailResponse> }>(base + 'send-api.ts');

export async function refusedLike(direct: Promise<unknown>, invoke: () => Promise<unknown>) {
  const reason = await refusal(direct);
  await expect(invoke()).rejects.toMatchObject({ failure: { kind: 'other', ...reason } });
}
