import Box from '@cloudscape-design/components/box';
import type { ReactNode } from 'react';

import { ConfirmDialog } from '../../../components/confirm-dialog';
import { NameText } from '../../../components/name-text';
import { ValueText } from '../../../components/value-text';
import type { AthenaRead } from '../queries';
import type { WorkGroupDetail } from '../shared/work-groups';
import { RUN_QUERY_TITLE } from './draft';
import { flagText, NO_VALUE } from './returned';
import type { QueryRunInput } from './start-query-execution';

const NOT_SET = 'Not set';

// The dialog's body is a paragraph, so everything in it is a span.

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box variant="span" display="block" margin={{ top: 's' }}>
      <Box variant="awsui-key-label" tagOverride="span" display="block">
        {label}
      </Box>
      {children}
    </Box>
  );
}

/** Text that runs, with every space and line it has. */
function Exact({ children }: { children: string }) {
  return (
    <Box
      variant="code"
      display="block"
      nativeAttributes={{ style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }}
    >
      {children}
    </Box>
  );
}

function Reviewed({
  input,
  group: { value: group, failure },
}: Pick<ReviewDialogProps, 'group'> & { input: QueryRunInput }) {
  const { QueryString, WorkGroup, QueryExecutionContext: context, ExecutionParameters: parameters = [] } = input;
  const { OutputLocation, ExpectedBucketOwner, AclConfiguration, EncryptionConfiguration } =
    input.ResultConfiguration ?? {};
  const enforced = group?.Configuration?.EnforceWorkGroupConfiguration;
  const reuse = input.ResultReuseConfiguration?.ResultReuseByAgeConfiguration;
  return (
    <>
      <Box variant="strong">This SQL can change or remove data in the local emulator.</Box>
      <Fact label="SQL">
        <Exact>{QueryString}</Exact>
      </Fact>
      {parameters.map((text, index) => (
        <Fact key={index} label={`Parameter ${String(index + 1)}`}>
          <Exact>{text}</Exact>
        </Fact>
      ))}
      <Fact label="Work group">
        <NameText name={WorkGroup} />
      </Fact>
      <Fact label="Data catalog">
        <NameText name={context?.Catalog} none={NOT_SET} />
      </Fact>
      <Fact label="Database">
        <NameText name={context?.Database} none={NOT_SET} />
      </Fact>
      <Fact label="Output location">
        <ValueText kind="address" value={OutputLocation} none={NOT_SET} />
      </Fact>
      {group === undefined ? (
        <Fact label="Work group settings">
          {failure === undefined
            ? 'Still loading. The output location and enforcement of this work group are not known yet.'
            : 'Could not be loaded. The output location and enforcement of this work group are unknown.'}
        </Fact>
      ) : (
        <>
          <Fact label="Work group output location">
            <ValueText
              kind="address"
              value={group.Configuration?.ResultConfiguration?.OutputLocation}
              none={NO_VALUE}
            />
          </Fact>
          <Fact label="Enforce work group settings">
            {flagText(enforced)}
            {enforced === true && input.ResultConfiguration !== undefined && (
              <Box variant="span" display="block">
                This work group enforces its settings over your output settings.
              </Box>
            )}
          </Fact>
        </>
      )}
      {ExpectedBucketOwner !== undefined && <Fact label="Expected bucket owner">{ExpectedBucketOwner}</Fact>}
      {AclConfiguration !== undefined && (
        <Fact label="Object ownership">
          <ValueText kind="fixed" value={AclConfiguration.S3AclOption} />
        </Fact>
      )}
      {EncryptionConfiguration !== undefined && (
        <Fact label="Encryption mode">
          <ValueText kind="fixed" value={EncryptionConfiguration.EncryptionOption} />
        </Fact>
      )}
      {EncryptionConfiguration?.KmsKey !== undefined && (
        <Fact label="KMS key">
          <ValueText kind="address" value={EncryptionConfiguration.KmsKey} />
        </Fact>
      )}
      {reuse !== undefined && <Fact label="Reuse results">{reuse.Enabled === true ? 'Yes' : 'No'}</Fact>}
      {reuse?.MaxAgeInMinutes !== undefined && (
        <Fact label="Maximum age">{`${String(reuse.MaxAgeInMinutes)} minutes`}</Fact>
      )}
      <Box variant="span" display="block" margin={{ top: 's' }}>
        Work group settings can override your output settings.
      </Box>
    </>
  );
}

interface ReviewDialogProps {
  /** The request as it will be sent. The dialog is closed without one. */
  input: QueryRunInput | undefined;
  /** The read of the group. A query can run without it, so the dialog says when it is not there. */
  group: AthenaRead<WorkGroupDetail>;
  pending: boolean;
  onConfirm: (input: QueryRunInput) => void;
  onDismiss: () => void;
}

/** Shows exactly what a confirmation sends. Closing it sends nothing. */
export function ReviewDialog({ input, group, pending, onConfirm, onDismiss }: ReviewDialogProps) {
  if (input === undefined) return null;
  return (
    <ConfirmDialog
      visible
      header="Run this query?"
      body={<Reviewed input={input} group={group} />}
      word="run"
      action={RUN_QUERY_TITLE}
      pending={pending}
      pendingText="Submitting query…"
      onConfirm={() => onConfirm(input)}
      onDismiss={onDismiss}
    />
  );
}
