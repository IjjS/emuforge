import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';

import type { StoredTemplate } from '../template-api';
import { TemplateApplications, TemplateDate, TemplateValue } from './template-value';

function TemplateRows<T>({
  label,
  rows,
  columns,
}: {
  label: string;
  rows: readonly T[] | undefined;
  columns: readonly TableProps.ColumnDefinition<T>[];
}) {
  if (!rows?.length) {
    return (
      <Container header={<Header variant="h2">{label}</Header>}>{rows === undefined ? 'Not set' : 'None'}</Container>
    );
  }
  return (
    <Table
      header={<Header variant="h2">{label}</Header>}
      ariaLabels={{ tableLabel: label }}
      items={rows}
      columnDefinitions={columns}
      wrapLines
    />
  );
}

function TemplatePolicy({ label, value }: { label: string; value: string | undefined }) {
  return (
    <Container header={<Header variant="h2">{label}</Header>}>
      {value ? (
        <Box variant="pre" margin="n">
          <TemplateValue value={value} />
        </Box>
      ) : (
        <TemplateValue value={value} />
      )}
    </Container>
  );
}

export function TemplateDetails({
  registryId,
  template,
}: {
  registryId: string | undefined;
  template: StoredTemplate;
}) {
  const encryption = template.encryptionConfiguration;
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Details</Header>}>
        <KeyValuePairs
          columns={2}
          minColumnWidth={260}
          items={[
            { label: 'Prefix', value: <TemplateValue kind="name" value={template.prefix} /> },
            { label: 'Registry ID', value: <TemplateValue kind="name" value={registryId} copyLabel="Registry ID" /> },
            { label: 'Description', value: <TemplateValue value={template.description} /> },
            { label: 'Applied for', value: <TemplateApplications values={template.appliedFor} /> },
            { label: 'Created at', value: <TemplateDate date={template.createdAt} /> },
            { label: 'Updated at', value: <TemplateDate date={template.updatedAt} /> },
            {
              label: 'Custom role',
              value: <TemplateValue kind="address" value={template.customRoleArn} copyLabel="Custom role" />,
            },
            {
              label: 'Image tag mutability',
              value: <TemplateValue kind="fixed" value={template.imageTagMutability} />,
            },
            {
              label: 'Encryption',
              value: <TemplateValue kind="fixed" value={encryption?.encryptionType} />,
            },
            {
              label: 'KMS key',
              value: <TemplateValue kind="address" value={encryption?.kmsKey} copyLabel="KMS key" />,
            },
          ]}
        />
      </Container>
      <TemplateRows
        label="Exclusion filters"
        rows={template.imageTagMutabilityExclusionFilters}
        columns={[
          {
            id: 'type',
            header: 'Filter type',
            cell: (row) => <TemplateValue kind="fixed" value={row.filterType} />,
          },
          {
            id: 'filter',
            header: 'Filter',
            isRowHeader: true,
            minWidth: '24ch',
            cell: (row) => <TemplateValue kind="name" value={row.filter} />,
          },
        ]}
      />
      <TemplateRows
        label="Resource tags"
        rows={template.resourceTags}
        columns={[
          {
            id: 'key',
            header: 'Key',
            isRowHeader: true,
            minWidth: '24ch',
            cell: (row) => <TemplateValue kind="name" value={row.Key} />,
          },
          { id: 'value', header: 'Value', cell: (row) => <TemplateValue value={row.Value} /> },
        ]}
      />
      <TemplatePolicy label="Repository policy" value={template.repositoryPolicy} />
      <TemplatePolicy label="Lifecycle policy" value={template.lifecyclePolicy} />
    </SpaceBetween>
  );
}
