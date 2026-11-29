import {
  CreateUserPoolCommand,
  type CreateUserPoolCommandInput,
  type UsernameAttributeType,
} from '@aws-sdk/client-cognito-identity-provider';

import { RequestError } from '../../../../../lib/aws/request';
import { sendCognito } from './clients';
import { sentTags, type PoolForm, type SignIn } from './pool-form';

// `CreateUserPool` (issue 134, requirement "The forms", S2).

export const CREATE_USER_POOL = 'CreateUserPool';

const USERNAME_ATTRIBUTES: Record<SignIn, UsernameAttributeType[] | undefined> = {
  username: undefined,
  email: ['email'],
  phone: ['phone_number'],
  both: ['email', 'phone_number'],
};

/** What `CreateUserPool` is sent for `form`: only what the form says (a checked `form`, its numbers whole). */
export function createPoolInput(form: PoolForm): CreateUserPoolCommandInput {
  const usernameAttributes = USERNAME_ATTRIBUTES[form.signIn];
  const tags = sentTags(form.tags);
  return {
    PoolName: form.name,
    ...(usernameAttributes === undefined ? {} : { UsernameAttributes: usernameAttributes }),
    ...(form.caseSensitive ? {} : { UsernameConfiguration: { CaseSensitive: false } }),
    Policies: {
      PasswordPolicy: {
        MinimumLength: Number(form.minimumLength),
        RequireUppercase: form.requireUppercase,
        RequireLowercase: form.requireLowercase,
        RequireNumbers: form.requireNumbers,
        RequireSymbols: form.requireSymbols,
        TemporaryPasswordValidityDays: Number(form.temporaryPasswordDays),
      },
    },
    DeletionProtection: form.deletionProtection ? 'ACTIVE' : 'INACTIVE',
    UserPoolTier: form.tier,
    ...(tags.length === 0 ? {} : { UserPoolTags: Object.fromEntries(tags.map(({ key, value }) => [key, value])) }),
  };
}

/** Makes the pool `form` describes; gives its id. A refusal rejects with its `RequestError`. */
export async function createUserPool(endpoint: string, form: PoolForm, signal: AbortSignal): Promise<string> {
  const command = new CreateUserPoolCommand(createPoolInput(form));
  const answer = await sendCognito(
    endpoint,
    CREATE_USER_POOL,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  const id = answer.UserPool?.Id;
  if (id === undefined || id === '') {
    // `NoUserPoolId` is Studio's own code, not one the emulator sends: it marks an answer that holds no pool id.
    throw new RequestError({
      kind: 'other',
      operation: CREATE_USER_POOL,
      code: 'NoUserPoolId',
      message: 'The emulator answered without the new user pool’s ID.',
    });
  }
  return id;
}
