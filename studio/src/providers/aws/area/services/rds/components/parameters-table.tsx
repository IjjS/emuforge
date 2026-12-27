import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import type { ReactNode } from 'react';

import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import type { TokenListing } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { NONE } from '../format';
import type { GroupParameter } from '../parameter-group-api';
import { isEditable } from '../parameter-group-editor';

const EFFECT = 'These settings describe the parameter group. They do not show what is running in the database.';

/** The value as returned; no value and the empty string each say which they are. */
function ParameterValue({ value }: { value: string | undefined }) {
  if (value !== undefined && value !== '') return <ValueText kind="name" value={value} />;
  return (
    <Box variant="span" color="text-body-secondary">
      {value === undefined ? 'No value returned' : 'Empty string'}
    </Box>
  );
}

/** The description, and below it the engine versions and modes the API ties the parameter to when it gives any. */
function Description({ parameter }: { parameter: GroupParameter }) {
  const { description, minimumEngineVersion, engineModes } = parameter;
  return (
    <>
      <ValueText kind="text" value={description} none={NONE} />
      {minimumEngineVersion !== undefined && (
        <Box variant="small" display="block">
          Minimum engine version: {minimumEngineVersion}
        </Box>
      )}
      {engineModes !== undefined && (
        <Box variant="small" display="block">
          Supported engine modes: {engineModes.join(', ')}
        </Box>
      )}
    </>
  );
}

const fixed = (value: string | undefined) => <ValueText kind="fixed" value={value} none={NONE} />;

function modifiableText({ modifiable }: GroupParameter): string | undefined {
  if (modifiable === undefined) return undefined;
  return modifiable ? 'Yes' : 'No';
}

const columns: TableProps.ColumnDefinition<GroupParameter>[] = [
  {
    id: 'name',
    header: 'Parameter name',
    isRowHeader: true,
    minWidth: '28ch',
    cell: ({ name }) => <NameText name={name} />,
  },
  { id: 'value', header: 'Value', minWidth: '24ch', cell: ({ value }) => <ParameterValue value={value} /> },
  { id: 'method', header: 'Apply method', minWidth: '19ch', cell: ({ applyMethod }) => fixed(applyMethod) },
  { id: 'source', header: 'Source', minWidth: '18ch', cell: ({ source }) => fixed(source) },
  {
    id: 'allowed',
    header: 'Allowed values',
    minWidth: '26ch',
    cell: ({ allowedValues }) => <ValueText kind="text" value={allowedValues} none={NONE} />,
  },
  { id: 'data-type', header: 'Data type', minWidth: '13ch', cell: ({ dataType }) => fixed(dataType) },
  { id: 'apply-type', header: 'Apply type', minWidth: '13ch', cell: ({ applyType }) => fixed(applyType) },
  { id: 'modifiable', header: 'Modifiable', minWidth: '13ch', cell: (parameter) => fixed(modifiableText(parameter)) },
  {
    id: 'description',
    header: 'Description',
    minWidth: '40ch',
    cell: (parameter) => <Description parameter={parameter} />,
  },
];

export interface ParametersTableProps {
  listing: TokenListing<GroupParameter>;
  /** Shows a page of the listing; another page drops the selection. */
  onPage: (page: number) => void;
  /** The failed read of the shown page, in the place of its rows. */
  failure: ReactNode;
  selectedName: string | undefined;
  onSelect: (name: string | undefined) => void;
  /** Why no parameter can be edited at all. */
  unavailable: string | undefined;
  onEdit: (parameter: GroupParameter) => void;
}

/** The parameters of a group, a page at a time, with "Edit parameter" for the selected one. */
export function ParametersTable({
  listing,
  onPage,
  failure,
  selectedName,
  onSelect,
  unavailable,
  onEdit,
}: ParametersTableProps) {
  const { items, failure: readFailure, loading, currentPage, pagesCount, openEnd, pastEnd } = listing;
  const rows = items ?? [];
  const selected = rows.find(({ name }) => name === selectedName);
  let editReason = unavailable;
  if (editReason === undefined && selected === undefined) editReason = 'Select one parameter.';
  if (editReason === undefined && selected !== undefined && !isEditable(selected)) {
    editReason = 'The emulator reports this parameter as not modifiable.';
  }

  return (
    <Table<GroupParameter>
      variant="container"
      items={rows}
      trackBy="name"
      selectionType="single"
      selectedItems={selected === undefined ? [] : [selected]}
      onSelectionChange={({ detail }) => onSelect(detail.selectedItems[0]?.name)}
      ariaLabels={{
        tableLabel: 'Parameters',
        selectionGroupLabel: 'Parameter selection',
        itemSelectionLabel: (_, { name }) => nameIdentity(name),
      }}
      columnDefinitions={columns}
      stickyColumns={{ first: 1 }}
      wrapLines
      loading={loading}
      loadingText="Loading parameters"
      empty={
        failure ?? (
          <Box textAlign="center" variant="strong" color="inherit">
            {pastEnd ? 'No parameters on this page.' : 'No parameters returned for this group.'}
          </Box>
        )
      }
      header={
        <Header
          variant="h2"
          counter={items === undefined ? undefined : `(${String(items.length)}${openEnd ? '+' : ''})`}
          description={
            <SpaceBetween size="xxs">
              <span>{EFFECT}</span>
              {selected !== undefined && (
                <span>
                  Selected: <NameText name={selected.name} />
                </span>
              )}
            </SpaceBetween>
          }
          actions={
            <Button
              ariaHaspopup="dialog"
              disabled={editReason !== undefined}
              {...(editReason === undefined ? {} : { disabledReason: editReason })}
              onClick={() => {
                if (selected !== undefined && editReason === undefined) onEdit(selected);
              }}
            >
              Edit parameter
            </Button>
          }
        >
          Parameters
        </Header>
      }
      pagination={
        <Pagination
          currentPageIndex={currentPage}
          pagesCount={pagesCount}
          openEnd={openEnd}
          disabled={loading || readFailure?.kind === 'not-implemented'}
          ariaLabels={{
            nextPageLabel: 'Next',
            previousPageLabel: 'Previous',
            pageLabel: (page) => `Page ${String(page)}`,
          }}
          onChange={({ detail }) => onPage(detail.currentPageIndex)}
        />
      }
    />
  );
}
