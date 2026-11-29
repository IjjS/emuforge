import Box from '@cloudscape-design/components/box';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';
import type { ReactNode } from 'react';

import { CopyValue } from '../../../components/copy-value';
import { creationDateText } from '../../../components/format-date';
import { NameText } from '../../../components/name-text';
import { ValueText } from '../../../components/value-text';
import {
  ABSENT,
  caseSensitivityText,
  daysText,
  deletionProtectionText,
  listText,
  mfaText,
  numberText,
  requirementText,
  signInText,
  tierText,
  yesNoText,
} from '../format';
import type { UserPool } from '../pool-api';

// What S3 shows of a pool (issue 134, requirement S3): its identity, how its users sign in, the password policy, the
// protection, the MFA and the tier, what the emulator holds of who creates users and what is verified, and the tags.
// A value the pool lacks is "-".

function Pair({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <div>{children}</div>
    </div>
  );
}

const fixed = (value: string) => <ValueText kind="fixed" value={value} none={ABSENT} />;

export function PoolDetails({ pool }: { pool: UserPool }) {
  const tags = Object.entries(pool.tags).map(([key, value]) => ({ key, value }));
  const policy = pool.passwordPolicy;
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Pair label="Name">
            <NameText name={pool.name} none={ABSENT} />
          </Pair>
          <Pair label="User pool ID">
            <CopyValue label="User pool ID" kind="name" value={pool.id} none={ABSENT} />
          </Pair>
          <Pair label="ARN">
            <CopyValue label="ARN" kind="address" value={pool.arn} none={ABSENT} />
          </Pair>
          <Pair label="Created">{fixed(creationDateText(pool.created))}</Pair>
          <Pair label="Last changed">{fixed(creationDateText(pool.lastModified))}</Pair>
          <Pair label="Estimated users">{fixed(numberText(pool.estimatedUsers))}</Pair>
          <Pair label="Users sign in with">{fixed(signInText(pool.usernameAttributes))}</Pair>
          {pool.aliasAttributes.length > 0 && <Pair label="Aliases">{fixed(listText(pool.aliasAttributes))}</Pair>}
          <Pair label="Usernames">{fixed(caseSensitivityText(pool.caseSensitive))}</Pair>
          <Pair label="Deletion protection">{fixed(deletionProtectionText(pool.deletionProtection))}</Pair>
          <Pair label="Multi-factor authentication">{fixed(mfaText(pool.mfa))}</Pair>
          <Pair label="Tier">{fixed(tierText(pool.tier))}</Pair>
          <Pair label="Only administrators create users">{fixed(yesNoText(pool.adminCreateUserOnly))}</Pair>
          <Pair label="Verified automatically">
            <ValueText kind="text" value={listText(pool.autoVerifiedAttributes)} />
          </Pair>
        </ColumnLayout>
      </Container>
      <Container header={<Header variant="h2">Password policy</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Pair label="Minimum length">{fixed(numberText(policy.minimumLength))}</Pair>
          <Pair label="Upper case letters">{fixed(requirementText(policy.requireUppercase))}</Pair>
          <Pair label="Lower case letters">{fixed(requirementText(policy.requireLowercase))}</Pair>
          <Pair label="Numbers">{fixed(requirementText(policy.requireNumbers))}</Pair>
          <Pair label="Symbols">{fixed(requirementText(policy.requireSymbols))}</Pair>
          <Pair label="Temporary password valid for">{fixed(daysText(policy.temporaryPasswordValidityDays))}</Pair>
        </ColumnLayout>
      </Container>
      <Table
        variant="container"
        header={<Header variant="h2">Tags</Header>}
        items={tags}
        trackBy="key"
        columnDefinitions={[
          {
            id: 'key',
            header: 'Key',
            isRowHeader: true,
            cell: ({ key }) => <ValueText kind="name" value={key} none={ABSENT} />,
          },
          { id: 'value', header: 'Value', cell: ({ value }) => <ValueText kind="text" value={value} none={ABSENT} /> },
        ]}
        wrapLines
        empty={
          <Box textAlign="center" color="inherit">
            <Box variant="strong" color="inherit">
              No tags
            </Box>
          </Box>
        }
      />
    </SpaceBetween>
  );
}
