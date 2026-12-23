import type { Origin } from '@aws-sdk/client-cloudfront';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Toggle from '@cloudscape-design/components/toggle';
import { useId, useState } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { preserveStartingEmpty } from '../settings/settings-draft';
import { FixedField, NumberField, TextField } from './fields';
import { CustomFields, S3BucketField, S3Fields, VpcFields } from './kind-fields';
import { withReferenceRows } from './local-references';
import { OriginRowSection } from './origin-row-section';
import {
  MAX_HEADERS,
  MAX_ORIGINS,
  SHIELD_REGION_RULE,
  attemptLimits,
  chooseOriginKind,
  connectionLimits,
  newOrigin,
  setHeaders,
  updateOrigin,
  withField,
  type OriginErrors,
  type OriginRow,
  type OriginsDraft,
  type OriginsErrors,
} from './origins-draft';

const ORIGIN_KINDS = [
  { value: 'custom', label: 'Custom', description: 'Sends a custom origin configuration with a domain you enter.' },
  { value: 's3', label: 'S3', description: 'Uses the selected bucket to set the origin domain.' },
  { value: 'vpc', label: 'VPC', description: 'Sends the selected VPC origin ID with a domain you enter.' },
] as const;

const ENABLED = [
  { value: 'true', label: 'Enabled', description: 'Sends true for Origin Shield.' },
  { value: 'false', label: 'Disabled', description: 'Sends false for Origin Shield.' },
] as const;

interface OriginsEditorProps {
  draft: OriginsDraft;
  connection: AreaConnection;
  errors?: OriginsErrors;
  onChange: (draft: OriginsDraft) => void;
}

export function OriginsEditor({ draft, connection, errors, onChange }: OriginsEditorProps) {
  const { rows } = draft;
  const labelId = useId();
  const handleRows = (next: OriginRow[]) => onChange(withReferenceRows(draft, next, ({ origin }) => origin.Id));
  const handleMove = (index: number, offset: number) => {
    const moved = [...rows];
    const row = moved[index];
    if (!row) return;
    moved.splice(index, 1);
    moved.splice(index + offset, 0, row);
    handleRows(moved);
  };

  return (
    <Container
      header={
        <Header variant="h2" description="At least one origin is required.">
          Origins
        </Header>
      }
    >
      <SpaceBetween size="l">
        {rows.map((row, index) => (
          <OriginRowSection
            key={row.key}
            headerText={<span id={`${labelId}-${row.key}`}>Origin {index + 1}</span>}
            defaultExpanded
            invalid={errors?.rows[row.key] !== undefined}
            headerActions={
              <SpaceBetween size="xs" direction="horizontal">
                <Button
                  iconName="angle-up"
                  variant="icon"
                  ariaLabel={`Move origin ${index + 1} up`}
                  disabled={index === 0}
                  formAction="none"
                  onClick={() => handleMove(index, -1)}
                />
                <Button
                  iconName="angle-down"
                  variant="icon"
                  ariaLabel={`Move origin ${index + 1} down`}
                  disabled={index === rows.length - 1}
                  formAction="none"
                  onClick={() => handleMove(index, 1)}
                />
                <Button
                  iconName="remove"
                  variant="icon"
                  ariaLabel={`Remove origin ${index + 1}`}
                  formAction="none"
                  onClick={() => handleRows(rows.filter((each) => each.key !== row.key))}
                />
              </SpaceBetween>
            }
          >
            <OriginFields
              row={row}
              originLabelId={`${labelId}-${row.key}`}
              connection={connection}
              errors={errors?.rows[row.key]}
              onChange={(value) => handleRows(rows.map((each) => (each.key === row.key ? value : each)))}
            />
          </OriginRowSection>
        ))}
        <FormField errorText={errors?.list}>
          <Button
            disabled={rows.length >= MAX_ORIGINS}
            formAction="none"
            onClick={() => handleRows([...rows, newOrigin()])}
          >
            Add origin
          </Button>
        </FormField>
      </SpaceBetween>
    </Container>
  );
}

interface OriginFieldsProps {
  row: OriginRow;
  originLabelId: string;
  connection: AreaConnection;
  errors: OriginErrors | undefined;
  onChange: (row: OriginRow) => void;
}

function OriginFields(props: OriginFieldsProps) {
  const { row, originLabelId, errors, onChange } = props;
  const { origin, kind } = row;
  const shield = origin.OriginShield;
  const handleField = <K extends keyof Origin>(field: K, value: Origin[K]) =>
    onChange(updateOrigin(row, withField(origin, field, value)));

  return (
    <SpaceBetween size="m">
      <ColumnLayout columns={2}>
        <TextField
          label="Origin ID"
          value={origin.Id}
          error={errors?.id}
          onChange={(value) => handleField('Id', value || undefined)}
        />
        <FixedField
          label="Origin kind"
          options={ORIGIN_KINDS}
          value={kind}
          optional
          onChange={(value) => onChange(chooseOriginKind(row, value))}
        />
        {kind === 's3' ? (
          <S3BucketField {...props} />
        ) : (
          <TextField
            label="Origin domain"
            value={origin.DomainName}
            error={errors?.domain}
            onChange={(value) => handleField('DomainName', value || undefined)}
          />
        )}
        <TextField
          label="Origin path"
          value={origin.OriginPath}
          onChange={(value) => handleField('OriginPath', preserveStartingEmpty(value, row.starting?.OriginPath))}
        />
      </ColumnLayout>
      {kind === 'custom' && <CustomFields {...props} />}
      {kind === 's3' && <S3Fields {...props} />}
      {kind === 'vpc' && <VpcFields {...props} />}
      <OriginRowSection
        headerText="Connection and Origin Shield"
        invalid={Boolean(
          errors?.attempts ||
          errors?.connectionTimeout ||
          errors?.responseTimeout ||
          errors?.shield ||
          errors?.shieldRegion,
        )}
      >
        <SpaceBetween size="m">
          <ColumnLayout columns={2}>
            <NumberField
              label="Connection attempts"
              value={origin.ConnectionAttempts}
              error={errors?.attempts}
              limits={attemptLimits}
              onChange={(value) => handleField('ConnectionAttempts', value)}
            />
            <NumberField
              label="Connection timeout (seconds)"
              value={origin.ConnectionTimeout}
              error={errors?.connectionTimeout}
              limits={connectionLimits}
              onChange={(value) => handleField('ConnectionTimeout', value)}
            />
            <NumberField
              label="Response completion timeout (seconds)"
              value={origin.ResponseCompletionTimeout}
              error={errors?.responseTimeout}
              onChange={(value) => handleField('ResponseCompletionTimeout', value)}
            />
          </ColumnLayout>
          <FixedField
            label="Origin Shield"
            options={ENABLED}
            optional
            value={
              origin.OriginShield?.Enabled === undefined ? undefined : origin.OriginShield.Enabled ? 'true' : 'false'
            }
            error={errors?.shield}
            onChange={(value) =>
              handleField(
                'OriginShield',
                value === undefined ? undefined : { ...origin.OriginShield, Enabled: value === 'true' },
              )
            }
          />
          {shield && (
            <TextField
              label="Origin Shield Region"
              value={shield.OriginShieldRegion}
              constraint={SHIELD_REGION_RULE}
              error={errors?.shieldRegion}
              onChange={(value) =>
                handleField('OriginShield', withField(shield, 'OriginShieldRegion', value || undefined))
              }
            />
          )}
        </SpaceBetween>
      </OriginRowSection>
      <OriginRowSection headerText="Custom headers" invalid={Boolean(errors?.headers || errors?.headerRows)}>
        <CustomHeaders row={row} originLabelId={originLabelId} errors={errors} onChange={onChange} />
      </OriginRowSection>
    </SpaceBetween>
  );
}

function CustomHeaders({ row, originLabelId, errors, onChange }: Omit<OriginFieldsProps, 'connection'>) {
  const { origin, headerKeys } = row;
  const headers = origin.CustomHeaders?.Items ?? [];
  return (
    <SpaceBetween size="m">
      <Toggle
        checked={origin.CustomHeaders !== undefined}
        onChange={({ detail }) => onChange(setHeaders(row, detail.checked ? [] : undefined, []))}
      >
        Set custom headers
      </Toggle>
      {origin.CustomHeaders && (
        <>
          {headers.map((header, index) => (
            <HeaderFields
              key={headerKeys[index]}
              number={index + 1}
              originLabelId={originLabelId}
              name={header.HeaderName}
              value={header.HeaderValue}
              errors={errors?.headerRows?.[index]}
              onName={(value) =>
                onChange(
                  setHeaders(
                    row,
                    headers.map((each, at) => (at === index ? { ...each, HeaderName: value } : each)),
                    headerKeys,
                  ),
                )
              }
              onValue={(value) =>
                onChange(
                  setHeaders(
                    row,
                    headers.map((each, at) => (at === index ? { ...each, HeaderValue: value } : each)),
                    headerKeys,
                  ),
                )
              }
              onRemove={() =>
                onChange(
                  setHeaders(
                    row,
                    headers.filter((_, at) => at !== index),
                    headerKeys.filter((_, at) => at !== index),
                  ),
                )
              }
            />
          ))}
          <FormField errorText={errors?.headers}>
            <Button
              disabled={headers.length >= MAX_HEADERS}
              formAction="none"
              onClick={() =>
                onChange(
                  setHeaders(
                    row,
                    [...headers, { HeaderName: undefined, HeaderValue: '' }],
                    [...headerKeys, crypto.randomUUID()],
                  ),
                )
              }
            >
              Add header
            </Button>
          </FormField>
        </>
      )}
    </SpaceBetween>
  );
}

function HeaderFields({
  number,
  originLabelId,
  name,
  value,
  errors,
  onName,
  onValue,
  onRemove,
}: {
  number: number;
  originLabelId: string;
  name: string | undefined;
  value: string | undefined;
  errors: { name: string | undefined; value: string | undefined } | undefined;
  onName: (name: string) => void;
  onValue: (value: string) => void;
  onRemove: () => void;
}) {
  const [visible, setVisible] = useState(false);
  const labelId = useId();
  const rowLabels = `${originLabelId} ${labelId}-heading`;

  return (
    <SpaceBetween size="xs">
      <Header
        variant="h3"
        actions={
          <Button
            variant="icon"
            iconName="remove"
            ariaLabel={`Remove header ${number}`}
            ariaDescribedby={originLabelId}
            formAction="none"
            onClick={onRemove}
          />
        }
      >
        <span id={`${labelId}-heading`}>Header {number}</span>
      </Header>
      <ColumnLayout columns={2}>
        <FormField label={<span id={`${labelId}-name`}>Header name</span>} errorText={errors?.name}>
          <Input
            ariaLabelledby={`${labelId}-name ${rowLabels}`}
            value={name ?? ''}
            invalid={Boolean(errors?.name)}
            onChange={({ detail }) => onName(detail.value)}
          />
        </FormField>
        <FormField label={<span id={`${labelId}-value`}>Header value</span>} errorText={errors?.value}>
          <Input
            ariaLabelledby={`${labelId}-value ${rowLabels}`}
            type={visible ? 'text' : 'password'}
            autoComplete={false}
            value={value ?? ''}
            invalid={Boolean(errors?.value)}
            onChange={({ detail }) => onValue(detail.value)}
          />
        </FormField>
      </ColumnLayout>
      <Button
        variant="inline-link"
        formAction="none"
        ariaLabel={`${visible ? 'Hide' : 'Show'} value for header ${number}`}
        ariaDescribedby={originLabelId}
        onClick={() => setVisible(!visible)}
      >
        {visible ? 'Hide value' : 'Show value'}
      </Button>
    </SpaceBetween>
  );
}
