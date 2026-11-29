/**
 * A starting resource policy for a secret, built from its ARN: it lets the account that owns the secret read the
 * value. `undefined` when the ARN does not carry an account.
 */
export function examplePolicy(arn: string | undefined): string | undefined {
  const account = arn?.split(':')[4];
  if (arn === undefined || account === undefined || account === '') return undefined;
  return JSON.stringify(
    {
      Version: '2012-10-17',
      Statement: [
        {
          Sid: 'AccountCanRead',
          Effect: 'Allow',
          Principal: { AWS: `arn:aws:iam::${account}:root` },
          Action: 'secretsmanager:GetSecretValue',
          Resource: arn,
        },
      ],
    },
    undefined,
    2,
  );
}
