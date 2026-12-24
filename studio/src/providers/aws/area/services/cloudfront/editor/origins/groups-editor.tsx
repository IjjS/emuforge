import type { OriginGroup, OriginGroupSelectionCriteria } from '@aws-sdk/client-cloudfront';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { NOT_IN_LIST } from '../../../../components/choice-select';
import { identityOption } from '../../../../components/name-identity';
import { FixedField, FixedMultiField, TextField } from './fields';
import {
  FAILOVER_CODES,
  REPLACE_GROUP_MEMBER,
  chooseFailoverCodes,
  chooseGroupMember,
  groupMemberStatus,
  memberAt,
  newOriginGroup,
  originOptions,
  type OriginGroupRow,
  type OriginGroupsDraft,
  type OriginGroupsErrors,
} from './groups-draft';
import { withReferenceRows } from './local-references';
import { OriginRowSection } from './origin-row-section';
import { withField, type OriginsDraft } from './origins-draft';

const SELECTION = [
  { value: 'default', label: 'default', description: 'Sends default as the origin selection criterion.' },
  {
    value: 'media-quality-based',
    label: 'media-quality-based',
    description: 'Sends media-quality-based as the origin selection criterion.',
  },
] satisfies { value: OriginGroupSelectionCriteria; label: string; description: string }[];

interface OriginGroupsEditorProps {
  draft: OriginGroupsDraft;
  origins: OriginsDraft;
  errors?: OriginGroupsErrors;
  onChange: (draft: OriginGroupsDraft) => void;
}

export function OriginGroupsEditor({ draft, origins, errors, onChange }: OriginGroupsEditorProps) {
  const { rows } = draft;
  const options = originOptions(origins).map(identityOption);
  const current = new Set(options.map(({ value }) => value));
  const handleRows = (next: OriginGroupRow[]) => onChange(withReferenceRows(draft, next, ({ group }) => group.Id));

  return (
    <Container header={<Header variant="h2">Origin groups - optional</Header>}>
      <SpaceBetween size="l">
        {rows.map((row, index) => {
          const { group, key } = row;
          const error = errors?.[key];
          const members = ['Primary origin', 'Secondary origin'].map((label, at) => {
            const status = groupMemberStatus(row, at, current, origins.unavailableIds);
            const issue = status === 'removed' || status === 'renamed' ? REPLACE_GROUP_MEMBER : error?.members[at];
            return { label, status, issue } as const;
          });
          const handleGroup = (value: OriginGroup) => {
            handleRows(rows.map((each) => (each.key === key ? { ...each, group: value } : each)));
          };
          return (
            <OriginRowSection
              key={key}
              headerText={`Origin group ${index + 1}`}
              defaultExpanded
              invalid={error !== undefined || members.some(({ issue }) => issue !== undefined)}
              headerActions={
                <Button
                  iconName="remove"
                  variant="icon"
                  formAction="none"
                  ariaLabel={`Remove origin group ${index + 1}`}
                  onClick={() => handleRows(rows.filter((each) => each.key !== key))}
                />
              }
            >
              <SpaceBetween size="m">
                <TextField
                  label="Origin group ID"
                  value={group.Id}
                  error={error?.id}
                  onChange={(value) => handleGroup(withField(group, 'Id', value || undefined))}
                />
                <ColumnLayout columns={2}>
                  {members.map(({ label, status, issue }, at) => (
                    <MemberField
                      key={label}
                      row={row}
                      index={at}
                      label={label}
                      options={options}
                      status={status}
                      error={issue}
                      onChange={(value) => handleGroup(chooseGroupMember(group, at, value))}
                    />
                  ))}
                </ColumnLayout>
                <FixedMultiField
                  label="Failover status codes"
                  options={FAILOVER_CODES.map((code) => ({
                    value: String(code),
                    label: String(code),
                    description: `Includes HTTP ${code} as a failover status code.`,
                  }))}
                  values={(group.FailoverCriteria?.StatusCodes?.Items ?? []).map(String)}
                  error={error?.codes}
                  onChange={(values) => handleGroup(chooseFailoverCodes(group, values.map(Number)))}
                />
                <FixedField
                  label="Selection criterion"
                  options={SELECTION}
                  value={group.SelectionCriteria}
                  optional
                  onChange={(value) => handleGroup(withField(group, 'SelectionCriteria', value))}
                />
              </SpaceBetween>
            </OriginRowSection>
          );
        })}
        <Button formAction="none" onClick={() => handleRows([...rows, newOriginGroup()])}>
          Add origin group
        </Button>
      </SpaceBetween>
    </Container>
  );
}

type MemberOptions = ReturnType<typeof originOptions>;

function MemberField({
  row,
  index,
  label,
  options,
  status,
  error,
  onChange,
}: {
  row: OriginGroupRow;
  index: number;
  label: string;
  options: MemberOptions;
  status: ReturnType<typeof groupMemberStatus>;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const id = memberAt(row.group, index);
  const locked = options.length === 0;
  const constraint = locked ? 'Choose an origin ID first.' : undefined;
  const description = status === 'removed' ? 'No longer an origin of this distribution' : NOT_IN_LIST;
  // Keep the draft ID so the cleared choice can return with its original option.
  const selected =
    id === undefined || status === 'renamed'
      ? null
      : (options.find(({ value }) => value === id) ?? identityOption({ value: id, label: id, description }));

  return (
    <FormField label={label} errorText={error} constraintText={constraint}>
      <Select
        options={options}
        selectedOption={selected}
        triggerVariant="option"
        placeholder={constraint ?? `Choose ${label.toLowerCase()}`}
        disabled={locked}
        invalid={Boolean(error)}
        onChange={({ detail }) => {
          if (detail.selectedOption.value !== undefined) onChange(detail.selectedOption.value);
        }}
      />
    </FormField>
  );
}
